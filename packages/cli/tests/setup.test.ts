// SPDX-License-Identifier: Apache-2.0
// `gladoffice setup` and `setup --remove` (docs/spec/agent-connector.md#setup), in a temporary
// home with fake agents and browsers. Nothing here touches the real home: HOME,
// GLADOFFICE_HOME and the config folder all point into the temporary one.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isGladOfficeLauncher } from '../src/agent-mcp'
import { hostLauncherPath, hostTargets } from '../src/native-host'
import { commandShim, packagingOf, setupCommandItem, type SetupItem } from '../src/setup'
import { run, tempDir } from './helpers'

const LAUNCHER = resolve(__dirname, '..', 'bin', 'gladoffice')
const STATUSES = [
  'registered',
  'updated',
  'unchanged',
  'kept',
  'occupied',
  'manual',
  'absent',
  'removed',
  'failed',
]
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf-8'))

interface Machine {
  home: string
  env: NodeJS.ProcessEnv
  /** the native host manifest for a browser */
  manifest: (browser: string) => string
}

/** A temporary home with these agent dotfolders and these browsers' data folders. */
function machine(agents: string[], browsers: string[] = []): Machine {
  const home = tempDir()
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    GLADOFFICE_HOME: home,
    GLADOFFICE_CONFIG_DIR: join(home, 'gladoffice-config'),
    GLADOFFICE_AUDIT_LOG: 'off',
    PATH: join(home, 'path-bin'),
  }
  for (const dot of agents) mkdirSync(join(home, dot), { recursive: true })
  const targets = hostTargets({ platform: process.platform, env, home })
  for (const b of browsers)
    mkdirSync(targets.find((t) => t.browser === b)!.dataDir, { recursive: true })
  return {
    home,
    env,
    manifest: (b) => targets.find((t) => t.browser === b)!.manifest,
  }
}

/** A fake desktop app sidecar on disk. */
function desktopSidecar(home: string): string {
  const path = join(home, 'Apps', 'GladOffice.app', 'Contents', 'MacOS', 'gladoffice-connector')
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, '#!/bin/sh\n')
  chmodSync(path, 0o755)
  return path
}

const item = (list: SetupItem[], id: string, skill?: string) =>
  list.find((i) => i.id === id && (!skill || i.skill === skill))!
const REPO = resolve(__dirname, '../../..')

/** Every file under the home with its bytes and mtime, to prove a run wrote nothing. */
function snapshot(dir: string, out = new Map<string, string>()): Map<string, string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const s = statSync(path)
    if (s.isDirectory()) snapshot(path, out)
    else out.set(path, `${s.mtimeMs} ${readFileSync(path, 'utf-8')}`)
  }
  return out
}

const posix = process.platform !== 'win32'

describe.runIf(posix)('gladoffice setup', () => {
  it('setup registers the native host, the MCP server and the skill for everything found', async () => {
    const m = machine(['.cursor', '.codex', '.claude'], ['chrome', 'firefox'])
    const r = await run(['setup', '--json'], { env: m.env })
    expect(r.code, r.stdout).toBe(0)
    const d = r.json().detail
    for (const id of ['cursor', 'codex', 'claude-code']) {
      expect(item(d.agents, id).status).toBe('registered')
      expect(item(d.skills, id).status).toBe('registered')
      expect(existsSync(item(d.skills, id).path!)).toBe(true)
    }
    expect(item(d.agents, 'gemini').status).toBe('absent')
    expect(item(d.skills, 'gemini').status).toBe('absent')
    expect(readJson(join(m.home, '.cursor', 'mcp.json')).mcpServers.gladoffice).toEqual({
      type: 'stdio',
      command: LAUNCHER,
      args: ['mcp'],
    })
    expect(readFileSync(join(m.home, '.codex', 'config.toml'), 'utf-8')).toContain(
      '[mcp_servers.gladoffice]',
    )
    const launcher = hostLauncherPath({ platform: process.platform, env: m.env, home: m.home })
    expect(item(d.browsers, 'chrome').status).toBe('registered')
    expect(item(d.browsers, 'firefox').status).toBe('registered')
    expect(item(d.browsers, 'edge').status).toBe('absent')
    expect(readJson(m.manifest('chrome')).path).toBe(launcher)
    expect(readFileSync(launcher, 'utf-8')).toContain('bridge-host')
    // a checkout or a global install is on the path already: no shim asked for
    expect(d.command.status).toBe('absent')
    const text = await run(['setup'], { env: machine(['.cursor']).env })
    expect(text.stdout).toMatch(/Cursor registered/)
    expect(text.stdout).toMatch(/restart/i)
  })

  it('setup installs and removes both skills', async () => {
    const m = machine(['.claude', '.codex'])
    const r = await run(['setup', '--json'], { env: m.env })
    expect(r.code, r.stdout).toBe(0)
    for (const id of ['claude-code', 'codex']) {
      for (const skill of ['gladoffice', 'gladoffice-design'])
        expect(item(r.json().detail.skills, id, skill).status).toBe('registered')
    }
    const design = join(m.home, '.claude', 'skills', 'gladoffice-design')
    expect(readFileSync(join(design, 'guide.md'), 'utf-8')).toBe(
      readFileSync(join(REPO, 'skills/gladoffice-design/guide.md'), 'utf-8'),
    )
    // the gladoffice skill is SKILL.md and its reference files: every one is copied
    const bundled = readdirSync(join(REPO, 'skills/gladoffice'))
    expect(bundled.length).toBeGreaterThan(1)
    for (const file of bundled)
      expect(
        readFileSync(join(m.home, '.codex', 'skills', 'gladoffice', file), 'utf-8'),
        file,
      ).toBe(readFileSync(join(REPO, 'skills/gladoffice', file), 'utf-8'))
    expect(item(r.json().detail.skills, 'gemini', 'gladoffice-design').status).toBe('absent')
    expect((await run(['setup'], { env: m.env })).stdout).toMatch(
      /Claude Code \(gladoffice-design\)/,
    )

    const removed = await run(['setup', '--remove', '--json'], { env: m.env })
    expect(removed.code, removed.stdout).toBe(0)
    expect(item(removed.json().detail.skills, 'claude-code', 'gladoffice-design').status).toBe(
      'removed',
    )
    expect(existsSync(design)).toBe(false)
    expect(existsSync(join(m.home, '.codex', 'skills', 'gladoffice'))).toBe(false)
  })

  it('setup run twice reports unchanged and writes nothing', async () => {
    const m = machine(['.cursor', '.codex', '.gemini'], ['chrome', 'brave'])
    expect((await run(['setup', '--json'], { env: m.env })).code).toBe(0)
    const before = snapshot(m.home)
    const again = await run(['setup', '--json'], { env: m.env })
    expect(again.code, again.stdout).toBe(0)
    const d = again.json().detail
    for (const list of [d.agents, d.skills, d.browsers] as SetupItem[][]) {
      for (const i of list)
        expect(['unchanged', 'absent'], `${i.id}: ${i.status}`).toContain(i.status)
    }
    expect(snapshot(m.home)).toEqual(before)
  })

  it('setup updates entries an older GladOffice install wrote', async () => {
    const m = machine(['.cursor', '.gemini'], ['chrome'])
    const old = '/old/lib/node_modules/gladoffice/bin/gladoffice'
    writeFileSync(
      join(m.home, '.cursor', 'mcp.json'),
      JSON.stringify({
        mcpServers: { gladoffice: { type: 'stdio', command: old, args: ['mcp'] } },
      }),
    )
    mkdirSync(dirname(m.manifest('chrome')), { recursive: true })
    writeFileSync(
      m.manifest('chrome'),
      JSON.stringify({ name: 'com.gladoffice.bridge', path: '/old/bridge-host', type: 'stdio' }),
    )
    const skill = join(m.home, '.gemini', 'skills', 'gladoffice', 'SKILL.md')
    mkdirSync(dirname(skill), { recursive: true })
    writeFileSync(skill, '---\nname: gladoffice\nmetadata:\n  version: 0.0.1\n---\nold\n')
    const r = await run(['setup', '--json'], { env: m.env })
    expect(r.code, r.stdout).toBe(0)
    const d = r.json().detail
    expect(item(d.agents, 'cursor').status).toBe('updated')
    expect(readJson(join(m.home, '.cursor', 'mcp.json')).mcpServers.gladoffice.command).toBe(
      LAUNCHER,
    )
    expect(item(d.browsers, 'chrome').status).toBe('updated')
    expect(item(d.skills, 'gemini').status).toBe('updated')
    expect(readFileSync(skill, 'utf-8')).not.toContain('version: 0.0.1')
  })

  it('setup keeps an entry of a higher packaging whose program exists', async () => {
    const m = machine(['.cursor'], ['chrome'])
    const sidecar = desktopSidecar(m.home)
    const config = join(m.home, '.cursor', 'mcp.json')
    writeFileSync(
      config,
      JSON.stringify({ mcpServers: { gladoffice: { command: sidecar, args: ['mcp'] } } }),
    )
    mkdirSync(dirname(m.manifest('chrome')), { recursive: true })
    writeFileSync(
      m.manifest('chrome'),
      JSON.stringify({ name: 'com.gladoffice.bridge', path: sidecar, type: 'stdio' }),
    )
    const before = [readFileSync(config, 'utf-8'), readFileSync(m.manifest('chrome'), 'utf-8')]
    const r = await run(['setup', '--json'], { env: m.env })
    expect(r.code, r.stdout).toBe(0)
    const d = r.json().detail
    expect(item(d.agents, 'cursor')).toMatchObject({ status: 'kept', program: sidecar })
    expect(item(d.browsers, 'chrome')).toMatchObject({ status: 'kept', program: sidecar })
    expect([readFileSync(config, 'utf-8'), readFileSync(m.manifest('chrome'), 'utf-8')]).toEqual(
      before,
    )
    const forced = await run(['setup', '--force', '--json'], { env: m.env })
    expect(item(forced.json().detail.agents, 'cursor').status).toBe('updated')
    expect(readJson(config).mcpServers.gladoffice.command).toBe(LAUNCHER)
  })

  it('setup replaces an entry whose program no longer exists', async () => {
    const m = machine(['.cursor'], ['chrome'])
    const gone = join(m.home, 'Uninstalled.app', 'Contents', 'MacOS', 'gladoffice-connector')
    writeFileSync(
      join(m.home, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { gladoffice: { command: gone, args: ['mcp'] } } }),
    )
    mkdirSync(dirname(m.manifest('chrome')), { recursive: true })
    writeFileSync(
      m.manifest('chrome'),
      JSON.stringify({ name: 'com.gladoffice.bridge', path: gone, type: 'stdio' }),
    )
    const r = await run(['setup', '--json'], { env: m.env })
    expect(r.code, r.stdout).toBe(0)
    const d = r.json().detail
    expect(item(d.agents, 'cursor').status).toBe('updated')
    expect(item(d.browsers, 'chrome').status).toBe('updated')
    expect(readJson(m.manifest('chrome')).path).not.toBe(gone)
  })

  it("setup leaves another vendor's entry and an unparsable config alone and reports them", async () => {
    const m = machine(['.cursor', '.gemini'])
    const cursor = join(m.home, '.cursor', 'mcp.json')
    const gemini = join(m.home, '.gemini', 'settings.json')
    writeFileSync(
      cursor,
      JSON.stringify({ mcpServers: { gladoffice: { command: '/usr/bin/other-tool', args: [] } } }),
    )
    writeFileSync(gemini, '{ not json')
    const r = await run(['setup', '--json'], { env: m.env })
    expect(r.code, r.stdout).toBe(0)
    const d = r.json().detail
    expect(item(d.agents, 'cursor')).toMatchObject({
      status: 'occupied',
      program: '/usr/bin/other-tool',
    })
    expect(item(d.agents, 'gemini').status).toBe('manual')
    expect(item(d.agents, 'gemini').snippet).toContain('"gladoffice"')
    expect(readJson(cursor).mcpServers.gladoffice.command).toBe('/usr/bin/other-tool')
    expect(readFileSync(gemini, 'utf-8')).toBe('{ not json')
  })

  it('the text report names the file and the entry to add by hand, or to take out with --remove', async () => {
    const m = machine(['.cursor', '.config/opencode'])
    const cursor = join(m.home, '.cursor', 'mcp.json')
    const opencode = join(m.home, '.config', 'opencode', 'opencode.jsonc')
    writeFileSync(cursor, '{ // mine\n  "mcpServers": {} }')
    writeFileSync(opencode, '// mine\n{}')
    const { stdout } = await run(['setup'], { env: m.env })
    const { agents } = (await run(['setup', '--json'], { env: m.env })).json().detail
    for (const [id, file] of [
      ['cursor', cursor],
      ['opencode', opencode],
    ] as const) {
      expect(item(agents, id)).toMatchObject({ status: 'manual', path: file })
      expect(stdout).toContain(`${file} was left as it is`)
      expect(stdout).toContain(item(agents, id).snippet)
    }
    const removed = await run(['setup', '--remove'], { env: m.env })
    expect(removed.stdout).toContain(`if ${cursor} has a gladoffice entry, take it out yourself`)
    expect(removed.stdout).not.toContain('"mcpServers"')
  })

  it('setup reports every item and exits 1 when one fails', async () => {
    const m = machine(['.cursor', '.gemini'], ['chrome'])
    // a folder where the config file belongs: reading it fails
    mkdirSync(join(m.home, '.cursor', 'mcp.json'))
    const r = await run(['setup', '--json'], { env: m.env })
    expect(r.code).toBe(1)
    const out = r.json()
    expect(out.status).toBe('error')
    expect(out.code).toBe('setup_failed')
    const d = out.detail
    expect(item(d.agents, 'cursor').status).toBe('failed')
    expect(item(d.agents, 'gemini').status).toBe('registered')
    expect(item(d.browsers, 'chrome').status).toBe('registered')
    expect(item(d.skills, 'cursor').status).toBe('registered')
  })

  it('setup remove takes away only what this connector wrote', async () => {
    const m = machine(['.cursor', '.codex', '.gemini'], ['chrome', 'firefox'])
    const gemini = join(m.home, '.gemini', 'settings.json')
    writeFileSync(
      gemini,
      JSON.stringify({ mcpServers: { gladoffice: { command: '/usr/bin/other-tool' } } }),
    )
    expect((await run(['setup', '--json'], { env: m.env })).code).toBe(0)
    const cursor = join(m.home, '.cursor', 'mcp.json')
    const doc = readJson(cursor)
    doc.mcpServers.other = { command: 'other' }
    writeFileSync(cursor, JSON.stringify(doc))
    const edited = join(m.home, '.codex', 'skills', 'gladoffice', 'SKILL.md')
    writeFileSync(edited, `${readFileSync(edited, 'utf-8')}\nmy notes\n`)

    const r = await run(['setup', '--remove', '--json'], { env: m.env })
    expect(r.code, r.stdout).toBe(0)
    const d = r.json().detail
    expect(item(d.agents, 'cursor').status).toBe('removed')
    expect(item(d.agents, 'codex').status).toBe('removed')
    expect(item(d.agents, 'gemini').status).toBe('occupied')
    expect(readJson(cursor).mcpServers).toEqual({ other: { command: 'other' } })
    expect(readJson(gemini).mcpServers.gladoffice.command).toBe('/usr/bin/other-tool')
    expect(readFileSync(join(m.home, '.codex', 'config.toml'), 'utf-8')).not.toContain('gladoffice')
    expect(item(d.browsers, 'chrome').status).toBe('removed')
    expect(item(d.browsers, 'firefox').status).toBe('removed')
    expect(existsSync(m.manifest('chrome'))).toBe(false)
    expect(
      existsSync(hostLauncherPath({ platform: process.platform, env: m.env, home: m.home })),
    ).toBe(false)
    expect(item(d.skills, 'cursor').status).toBe('removed')
    expect(existsSync(join(m.home, '.cursor', 'skills', 'gladoffice'))).toBe(false)
    // edited by hand since: the person's copy stays
    expect(item(d.skills, 'codex').status).toBe('kept')
    expect(existsSync(edited)).toBe(true)

    const again = await run(['setup', '--remove', '--json'], { env: m.env })
    expect(item(again.json().detail.agents, 'cursor').status).toBe('absent')
    expect(item(again.json().detail.browsers, 'chrome').status).toBe('absent')
  })

  it("setup remove keeps the desktop app's registrations when run from the npm package", async () => {
    const m = machine(['.cursor', '.codex'], ['chrome'])
    expect((await run(['setup', '--json'], { env: m.env })).code).toBe(0)
    const sidecar = desktopSidecar(m.home)
    const cursor = join(m.home, '.cursor', 'mcp.json')
    writeFileSync(
      cursor,
      JSON.stringify({ mcpServers: { gladoffice: { command: sidecar, args: ['mcp'] } } }),
    )
    writeFileSync(
      m.manifest('chrome'),
      JSON.stringify({ name: 'com.gladoffice.bridge', path: sidecar, type: 'stdio' }),
    )
    const r = await run(['setup', '--remove', '--json'], { env: m.env })
    expect(r.code, r.stdout).toBe(0)
    const d = r.json().detail
    expect(item(d.agents, 'cursor')).toMatchObject({ status: 'kept', program: sidecar })
    expect(item(d.agents, 'codex').status).toBe('removed')
    expect(item(d.browsers, 'chrome')).toMatchObject({ status: 'kept', program: sidecar })
    expect(readJson(cursor).mcpServers.gladoffice.command).toBe(sidecar)
    expect(readJson(m.manifest('chrome')).path).toBe(sidecar)
  })

  it('setup json lists browsers, agents, skills and the command with their status', async () => {
    const m = machine(['.cursor'], ['chrome'])
    const r = await run(['setup', '--json'], { env: m.env })
    expect(r.code).toBe(0)
    const out = r.json()
    expect(out).toMatchObject({ status: 'ok', tool: 'setup' })
    const d = out.detail
    expect(d.browsers.map((b: SetupItem) => b.id).sort()).toEqual(
      ['brave', 'chrome', 'chromium', 'edge', 'firefox'].sort(),
    )
    expect(d.agents.map((a: SetupItem) => a.id)).toContain('claude-code')
    expect(d.skills.map((a: SetupItem) => a.id)).toContain('windsurf')
    for (const i of [...d.browsers, ...d.agents, ...d.skills, d.command] as SetupItem[]) {
      expect(typeof i.id).toBe('string')
      expect(typeof i.label).toBe('string')
      expect(STATUSES).toContain(i.status)
    }
    expect(item(d.browsers, 'chrome').path).toBe(m.manifest('chrome'))
    expect(item(d.agents, 'cursor').path).toBe(join(m.home, '.cursor', 'mcp.json'))
  })
})

describe('setup command shim', () => {
  it('the npx run writes a command shim that runs npx when no gladoffice is on the path', () => {
    const home = tempDir()
    const bin = join(home, '.local', 'bin')
    const env = { PATH: bin }
    const shim = commandShim('npm', 'linux', env, home)!
    expect(shim.path).toBe(join(bin, 'gladoffice'))
    expect(shim.text).toMatch(/exec npx -y gladoffice@\S+ "\$@"/)
    const first = setupCommandItem({ shim, asked: true, env, remove: false })
    expect(first.status).toBe('registered')
    expect(statSync(shim.path).mode & 0o111).not.toBe(0)
    expect(setupCommandItem({ shim, asked: true, env, remove: false }).status).toBe('unchanged')
    expect(setupCommandItem({ shim, asked: false, env, remove: true }).status).toBe('removed')
    expect(existsSync(shim.path)).toBe(false)
  })

  it('no shim when another gladoffice is on the path', () => {
    const home = tempDir()
    const other = join(home, 'npm-global', 'bin')
    mkdirSync(other, { recursive: true })
    writeFileSync(join(other, 'gladoffice'), '#!/bin/sh\n')
    chmodSync(join(other, 'gladoffice'), 0o755)
    const env = {
      PATH: [join(home, '.local', 'bin'), other].join(process.platform === 'win32' ? ';' : ':'),
    }
    const shim = commandShim('npm', 'linux', env, home)!
    const r = setupCommandItem({ shim, asked: true, env, remove: false })
    expect(r).toMatchObject({ status: 'kept', program: join(other, 'gladoffice') })
    expect(existsSync(shim.path)).toBe(false)
  })

  it('the desktop shim runs the sidecar', () => {
    const shim = commandShim(
      'desktop',
      'darwin',
      {},
      '/Users/u',
      '/Applications/GladOffice.app/Contents/MacOS/gladoffice-connector',
    )!
    expect(shim.path).toBe('/Users/u/.local/bin/gladoffice')
    expect(shim.text).toContain(
      '\'/Applications/GladOffice.app/Contents/MacOS/gladoffice-connector\' "$@"',
    )
    expect(commandShim('standalone', 'linux', {}, '/home/u', '/x/gladoffice')).toBeNull()
  })

  it('Windows setup writes %LOCALAPPDATA%\\GladOffice\\bin\\gladoffice.cmd running npx -y gladoffice@<major> with every argument', () => {
    // agent-connector.md, Setup › Command: cmd.exe needs CRLF lines and %* passes the arguments
    const shim = commandShim('npm', 'win32', { LOCALAPPDATA: 'D:\\Data\\Local' }, 'C:\\Users\\u')!
    expect(shim.path).toBe('D:\\Data\\Local\\GladOffice\\bin\\gladoffice.cmd')
    expect(shim.text).toMatch(/^@echo off\r\nrem .+\r\nnpx -y gladoffice@\S+ %\*\r\n$/)
    expect(shim.text.replace(/\r\n/g, '')).not.toContain('\n')
    // without LOCALAPPDATA: the profile's AppData\Local
    expect(commandShim('npm', 'win32', {}, 'C:\\Users\\u')!.path).toBe(
      'C:\\Users\\u\\AppData\\Local\\GladOffice\\bin\\gladoffice.cmd',
    )
    // the desktop app's sidecar, quoted for a path with spaces
    const desktop = commandShim(
      'desktop',
      'win32',
      { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' },
      'C:\\Users\\u',
      'C:\\Program Files\\GladOffice\\gladoffice-connector.exe',
    )!
    expect(desktop.text).toContain(
      '"C:\\Program Files\\GladOffice\\gladoffice-connector.exe" %*\r\n',
    )
    expect(commandShim('standalone', 'win32', {}, 'C:\\Users\\u', 'x.exe')).toBeNull()
  })
})

describe('packagings', () => {
  it('isGladOfficeLauncher recognizes the desktop sidecar and the standalone connector', () => {
    const mac = '/Applications/GladOffice.app/Contents/MacOS/gladoffice-connector'
    const win = 'C:\\Program Files\\GladOffice\\gladoffice-connector.exe'
    const standalone = '/home/u/.local/lib/gladoffice-connector/gladoffice'
    for (const p of [mac, win, standalone]) expect(isGladOfficeLauncher(p, ['mcp']), p).toBe(true)
    expect(packagingOf(mac)).toBe('desktop')
    expect(packagingOf(win)).toBe('desktop')
    expect(packagingOf(standalone)).toBe('standalone')
    expect(
      packagingOf('C:\\Users\\u\\AppData\\Local\\Programs\\gladoffice-connector\\gladoffice.exe'),
    ).toBe('standalone')
    expect(packagingOf(LAUNCHER)).toBe('npm')
    expect(packagingOf('npx', ['-y', 'gladoffice', 'mcp'])).toBe('npm')
    expect(packagingOf('node', ['C:\\npm\\gladoffice\\bin\\gladoffice', 'mcp'])).toBe('npm')
    expect(packagingOf('/usr/bin/other-tool')).toBeNull()
  })
})
