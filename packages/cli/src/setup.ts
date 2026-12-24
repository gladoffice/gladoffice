// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice setup` and `setup --remove` (docs/spec/agent-connector.md#setup): the browsers'
 * native host, the harnesses' MCP entries, the skill and the command shim, in one step,
 * built from the same pieces as `mcp install` and `skill install`. Every item is decided
 * on its own, so one failure never stops the others, and every decision follows the
 * packaging precedence desktop app > standalone > npm.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { isSea } from 'node:sea'
import {
  isGladOfficeLauncher,
  jsoncTwin,
  mcpAgentIds,
  mcpConfigFile,
  mcpSnippet,
  readMcpEntry,
  removeMcpEntry,
  writeMcpEntry,
} from './agent-mcp'
import {
  agentIds,
  agentTarget,
  detectAgents,
  installSkill,
  readInstallState,
  sameAsBundled,
  skillFiles,
  type BundledSkill,
  type SkillLedger,
} from './agent-skills'
import { launcherPath, mcpLaunchFor, npxPackage, type McpLaunch } from './launch'
import {
  hostLauncherPath,
  hostLauncherScript,
  hostManifest,
  hostTargets,
  registered,
  windowsRegistry,
  type HostOptions,
  type Registry,
} from './native-host'
import type { Warning } from './result'

export type SetupStatus =
  | 'registered'
  | 'updated'
  | 'unchanged'
  | 'kept'
  | 'occupied'
  | 'manual'
  | 'absent'
  | 'removed'
  | 'failed'

export interface SetupItem {
  id: string
  label: string
  status: SetupStatus
  /** the file this item is about (manifest, MCP config, SKILL.md, shim) */
  path?: string
  /** the program an entry left in place starts */
  program?: string
  /** what to paste by hand when the file could not be edited */
  snippet?: string
  /** why the item failed */
  message?: string
  /** a skills item: the skill's name (gladoffice, gladoffice-design) */
  skill?: string
}

export interface SetupReport {
  browsers: SetupItem[]
  agents: SetupItem[]
  skills: SetupItem[]
  command: SetupItem
}

type Packaging = 'desktop' | 'standalone' | 'npm'

const RANK: Record<Packaging, number> = { npm: 1, standalone: 2, desktop: 3 }

/** basename for either path flavour: Windows entries are read on any host */
function fileName(p: string): string {
  return p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1).toLowerCase()
}

const segments = (p: string) => p.toLowerCase().split(/[\\/]+/)

/**
 * Which packaging a program (with its arguments) is: the desktop sidecar
 * `gladoffice-connector`, the standalone connector (a `gladoffice` executable in a
 * `gladoffice-connector` folder), any other GladOffice launcher is the npm package;
 * null for a program that is not GladOffice's.
 */
export function packagingOf(command: string | null, args: string[] = []): Packaging | null {
  if (command) {
    const name = fileName(command)
    if (name === 'gladoffice-connector' || name === 'gladoffice-connector.exe') return 'desktop'
    if (
      (name === 'gladoffice' || name === 'gladoffice.exe') &&
      segments(command).slice(0, -1).includes('gladoffice-connector')
    )
      return 'standalone'
  }
  return isGladOfficeLauncher(command, args) ? 'npm' : null
}

/** The program an entry starts: the launcher behind `node`, else the command. */
function programOf(command: string | null, args: string[] = []): string | null {
  if (command && /^node(\.exe)?$/.test(fileName(command)) && args[0]) return args[0]
  return command
}

/** A bare command (`npx`, `cmd`) is found on the PATH; only an absolute path can be gone. */
function programExists(program: string | null): boolean {
  if (!program) return false
  if (!path.isAbsolute(program) && !path.win32.isAbsolute(program)) return true
  return existsSync(program)
}

/** This connector: its packaging, its MCP launch and the program its host manifests name. */
interface Connector {
  packaging: Packaging
  launch: McpLaunch
  /** the manifest `path`: the executable, or the npm package's launcher script */
  hostPath: string
  /** npm only: the launcher script the manifests name */
  hostScript?: string
  /** the program itself (the sidecar, the standalone executable, the npm launcher) */
  program: string
  /** this run would rather the shim exist (`commandShim` below) */
  wantsShim: boolean
}

function runningFromNpx(launcher: string): boolean {
  return launcher.includes(`${path.sep}_npx${path.sep}`) || launcher.includes('/_npx/')
}

function thisConnector(o: HostOptions): Connector {
  if (isSea()) {
    const exe = process.execPath
    const packaging = packagingOf(exe) === 'desktop' ? 'desktop' : 'standalone'
    return {
      packaging,
      launch: { command: exe, args: ['mcp'] },
      hostPath: exe,
      program: exe,
      wantsShim: packaging === 'desktop',
    }
  }
  const cli = launcherPath()
  return {
    packaging: 'npm',
    launch: mcpLaunchFor(cli, o.platform),
    hostPath: hostLauncherPath(o),
    hostScript: hostLauncherScript(o.platform, process.execPath, cli),
    program: cli,
    wantsShim: runningFromNpx(cli),
  }
}

interface SetupOptions extends HostOptions {
  force: boolean
  remove: boolean
  bundledSkills: BundledSkill[]
  ledger: SkillLedger
  registry?: Registry
  connector?: Connector
}

/** Runs one item; a throw becomes `failed` with its message. */
function attempt(
  base: Omit<SetupItem, 'status'>,
  fn: () => Omit<SetupItem, 'id' | 'label'>,
): SetupItem {
  try {
    return { ...base, ...fn() }
  } catch (error) {
    return { ...base, status: 'failed', message: (error as Error).message }
  }
}

/** Kept when a higher packaging's program still exists, unless forced. */
function higherKept(
  existing: Packaging | null,
  program: string | null,
  ours: Packaging,
  force: boolean,
): boolean {
  return !force && !!existing && RANK[existing] > RANK[ours] && programExists(program)
}

function agents(o: SetupOptions, c: Connector): SetupItem[] {
  const detected = new Set(detectAgents(o.env, o.home).map((a) => a.id))
  return mcpAgentIds().map((id) => {
    const file = mcpConfigFile(id, { env: o.env, home: o.home })!
    const label = agentTarget(id, o.env, o.home)!.label
    return attempt({ id, label, path: file }, () => {
      const state = readMcpEntry(id, file, c.launch)
      const program = programOf(state.command, state.args) ?? undefined
      const existing = packagingOf(state.command, state.args)
      // the file to edit by hand: a .jsonc where there is no .json
      const byHand = { status: 'manual', path: existsSync(file) ? file : jsoncTwin(file) } as const
      if (o.remove) {
        switch (state.status) {
          case 'absent':
            return { status: 'absent' }
          case 'manual':
            return byHand
          case 'occupied':
            return { status: 'occupied', program }
          case 'stale':
            if (existing !== c.packaging) return { status: 'kept', program }
        }
        return { status: removeMcpEntry(id, file) ? 'removed' : 'absent' }
      }
      if (!detected.has(id)) return { status: 'absent' }
      switch (state.status) {
        case 'registered':
          return { status: 'unchanged' }
        case 'manual':
          return { ...byHand, snippet: mcpSnippet(id, c.launch) }
        case 'occupied':
          if (!o.force) return { status: 'occupied', program }
          break
        case 'stale':
          if (higherKept(existing, program ?? null, c.packaging, o.force))
            return { status: 'kept', program }
      }
      writeMcpEntry(id, file, c.launch)
      return { status: state.status === 'absent' ? 'registered' : 'updated' }
    })
  })
}

const readText = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

/** The program an existing manifest names; null when it is unreadable. */
function manifestPath(text: string): string | null {
  try {
    const p = (JSON.parse(text) as { path?: unknown }).path
    return typeof p === 'string' ? p : null
  } catch {
    return null
  }
}

/** The packaging a manifest's program is: every manifest of our host name is GladOffice's. */
function hostPackaging(program: string | null, c: Connector): Packaging {
  if (program && program === c.hostPath) return c.packaging
  return (program && packagingOf(program)) || 'npm'
}

function browsers(o: SetupOptions, c: Connector): SetupItem[] {
  const registry = o.registry ?? windowsRegistry
  const io = { ...o, registry }
  const targets = hostTargets(o)
  if (o.remove) {
    // on Windows the Chrome family shares one manifest: decide for all before removing any
    const decided = targets.map((t) =>
      attempt({ id: t.browser, label: t.label, path: t.manifest }, () => {
        const before = readText(t.manifest)
        if (before === undefined) return { status: 'absent' }
        const program = manifestPath(before)
        if (hostPackaging(program, c) !== c.packaging)
          return { status: 'kept', program: program ?? undefined }
        return { status: 'removed' }
      }),
    )
    decided.forEach((item, i) => {
      const t = targets[i]!
      if (item.status !== 'removed') return
      try {
        if (t.registryKey && registry.get(t.registryKey) === t.manifest)
          registry.remove(t.registryKey)
        rmSync(t.manifest, { force: true })
      } catch (error) {
        Object.assign(item, { status: 'failed', message: (error as Error).message })
      }
    })
    if (
      c.hostScript &&
      !targets.some((t) => manifestPath(readText(t.manifest) ?? '') === c.hostPath)
    )
      rmSync(c.hostPath, { force: true })
    return decided
  }
  const items = targets.map((t) =>
    attempt({ id: t.browser, label: t.label, path: t.manifest }, () => {
      if (!existsSync(t.dataDir)) return { status: 'absent' }
      const text = `${JSON.stringify(hostManifest(t.family, c.hostPath), null, 2)}\n`
      const before = readText(t.manifest)
      if (before !== undefined) {
        if (before === text && registered(t, io)) return { status: 'unchanged' }
        const program = manifestPath(before)
        if (higherKept(hostPackaging(program, c), program, c.packaging, o.force))
          return { status: 'kept', program: program ?? undefined }
      }
      if (before !== text) {
        mkdirSync(path.dirname(t.manifest), { recursive: true })
        writeFileSync(t.manifest, text)
      }
      if (t.registryKey && registry.get(t.registryKey) !== t.manifest)
        registry.set(t.registryKey, t.manifest)
      return { status: before === undefined ? 'registered' : 'updated' }
    }),
  )
  const named = items.some((i) => ['registered', 'updated', 'unchanged'].includes(i.status))
  // the launcher follows this install's Node and package path; rewritten only when it changed
  if (c.hostScript && named && readText(c.hostPath) !== c.hostScript) {
    mkdirSync(path.dirname(c.hostPath), { recursive: true })
    writeFileSync(c.hostPath, c.hostScript, { mode: 0o755 })
    if (o.platform !== 'win32') chmodSync(c.hostPath, 0o755)
  }
  return items
}

function skills(o: SetupOptions): { items: SetupItem[]; dirty: boolean } {
  const detected = new Set(detectAgents(o.env, o.home).map((a) => a.id))
  let dirty = false
  const items = agentIds().flatMap((id) => {
    const target = agentTarget(id, o.env, o.home)!
    return o.bundledSkills.map((skill) => {
      const state = readInstallState(target.skillsDir, skill, o.ledger)
      // the gladoffice skill's item keeps the agent's name alone, as before the design skill
      const label = skill.name === 'gladoffice' ? target.label : `${target.label} (${skill.name})`
      return attempt({ id, label, path: state.path, skill: skill.name }, () => {
        if (o.remove) {
          if (state.status === 'missing') return { status: 'absent' }
          if (state.status === 'occupied') return { status: 'occupied' }
          if (state.status !== 'installed' && state.status !== 'outdated') return { status: 'kept' }
          for (const file of skillFiles(target.skillsDir, skill)) rmSync(file, { force: true })
          try {
            rmdirSync(path.dirname(state.path))
          } catch {
            // other files beside the skill stay, and so does their folder
          }
          delete o.ledger[state.path]
          dirty = true
          return { status: 'removed' }
        }
        if (!detected.has(id)) return { status: 'absent' }
        switch (state.status) {
          case 'installed':
            return { status: 'unchanged' }
          case 'occupied':
            return { status: 'occupied' }
          case 'foreign':
            if (sameAsBundled(target.skillsDir, skill)) return { status: 'unchanged' }
            if (!state.older && !o.force) return { status: 'kept' }
            break
          case 'newer':
          case 'modified':
            if (!o.force) return { status: 'kept' }
        }
        installSkill(target.skillsDir, skill, o.ledger, 'cli')
        dirty = true
        return { status: state.status === 'missing' ? 'registered' : 'updated' }
      })
    })
  })
  return { items, dirty }
}

const SHIM_MARK = 'GladOffice command (gladoffice setup)'
const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`

interface CommandShim {
  path: string
  text: string
}

/**
 * The `gladoffice` command a packaging puts on the PATH when nothing else does
 * (docs/spec/agent-connector.md#setup, Command): the desktop app's runs its sidecar; the
 * npm package's, for a run from the npx cache (the Alpha install command), runs
 * `npx -y gladoffice@<major>` (npxPackage). The standalone connector's installer puts it on the PATH itself.
 */
export function commandShim(
  packaging: Packaging,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string,
  program = '',
  version?: string,
): CommandShim | null {
  if (packaging === 'standalone') return null
  const npx = `npx -y ${npxPackage(version)}`
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.win32.join(home, 'AppData', 'Local')
    const run = packaging === 'desktop' ? `"${program}"` : npx
    return {
      path: path.win32.join(local, 'GladOffice', 'bin', 'gladoffice.cmd'),
      text: `@echo off\r\nrem ${SHIM_MARK}\r\n${run} %*\r\n`,
    }
  }
  const run = packaging === 'desktop' ? shellQuote(program) : npx
  return {
    path: path.posix.join(home, '.local', 'bin', 'gladoffice'),
    text: `#!/bin/sh\n# ${SHIM_MARK}\nexec ${run} "$@"\n`,
  }
}

const pathDirs = (env: NodeJS.ProcessEnv) =>
  (env.PATH ?? env.Path ?? '').split(process.platform === 'win32' ? ';' : ':').filter(Boolean)

/** Another `gladoffice` on the PATH than this shim. */
function otherOnPath(env: NodeJS.ProcessEnv, shim: string): string | null {
  const names = process.platform === 'win32' ? ['gladoffice.cmd', 'gladoffice.exe'] : ['gladoffice']
  for (const dir of pathDirs(env)) {
    for (const name of names) {
      const file = path.join(dir, name)
      if (file === shim) continue
      try {
        if (statSync(file).isFile()) return file
      } catch {}
    }
  }
  return null
}

/** Writes, keeps or removes the shim. `asked`: this run's packaging wants one. */
export function setupCommandItem(o: {
  shim: CommandShim | null
  asked: boolean
  env: NodeJS.ProcessEnv
  remove: boolean
}): SetupItem {
  const base = { id: 'command', label: 'gladoffice command' }
  const shim = o.shim
  if (!shim) return { ...base, status: 'absent' }
  return attempt({ ...base, path: shim.path }, () => {
    const before = readText(shim.path)
    if (o.remove) {
      if (before === undefined) return { status: 'absent' }
      if (before !== shim.text) return { status: 'kept', program: shim.path }
      rmSync(shim.path, { force: true })
      return { status: 'removed' }
    }
    if (!o.asked) return { status: 'absent' }
    if (before === shim.text) return { status: 'unchanged' }
    if (before !== undefined && !before.includes(SHIM_MARK))
      return { status: 'kept', program: shim.path }
    const other = before === undefined ? otherOnPath(o.env, shim.path) : null
    if (other) return { status: 'kept', program: other }
    mkdirSync(path.dirname(shim.path), { recursive: true })
    writeFileSync(shim.path, shim.text, { mode: 0o755 })
    if (process.platform !== 'win32') chmodSync(shim.path, 0o755)
    return { status: before === undefined ? 'registered' : 'updated' }
  })
}

/** Runs setup (or its removal) and returns the report; the caller writes the ledger when `dirty`. */
export function runSetup(o: SetupOptions): {
  report: SetupReport
  dirty: boolean
  warnings: Warning[]
} {
  const c = o.connector ?? thisConnector(o)
  const warnings: Warning[] = []
  const browserItems = browsers(o, c)
  const agentItems = agents(o, c)
  const skill = skills(o)
  const shim = commandShim(c.packaging, o.platform, o.env, o.home, c.program)
  const command = setupCommandItem({ shim, asked: c.wantsShim, env: o.env, remove: o.remove })
  if (!o.remove && command.status === 'registered' && shim) {
    const dir = path.dirname(shim.path)
    if (!pathDirs(o.env).includes(dir))
      warnings.push({
        code: 'command_not_on_path',
        message: `the gladoffice command was written to ${shim.path}, but ${dir} is not on the PATH`,
        suggestion: `add ${dir} to the PATH`,
      })
  }
  if (
    !o.remove &&
    c.packaging === 'npm' &&
    runningFromNpx(c.program) &&
    browserItems.some((b) => b.status === 'registered' || b.status === 'updated')
  )
    warnings.push({
      code: 'temporary_install',
      message: 'the browser bridge host points into the npx cache, which can be cleared',
      suggestion: 'run the setup command again if the extension stops finding the connector',
    })
  return {
    report: { browsers: browserItems, agents: agentItems, skills: skill.items, command },
    dirty: skill.dirty,
    warnings,
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const SETUP_WARNING_CODES = ['command_not_on_path', 'temporary_install'] as const
