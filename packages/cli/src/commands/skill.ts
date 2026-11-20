// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import {
  agentIds,
  agentTarget,
  bundledSkillFrom,
  detectAgents,
  installSkill,
  LEDGER_KEY,
  ledgerFromSettings,
  readInstallState,
  type AgentId,
  type AgentTarget,
  type BundledSkill,
  type SkillInstallState,
  type SkillLedger,
} from '../agent-skills'
import { flagBool, flagString } from '../args'
import { gladofficeConfigDir } from '../config-dir'
import type { CommandContext, CommandDef } from '../registry'
import { bundledSkillPath } from '../resources'
import { CliError, EXIT, type Warning } from '../result'
import { didYouMean } from '../suggest'

/**
 * The bundled skills, installed together (docs/spec/ai.md, The design skill): the
 * gladoffice command skill and the GladOffice design skill.
 */
const SKILL_NAMES = ['gladoffice', 'gladoffice-design'] as const

/**
 * List the coding agents on this machine and copy the bundled skills into their
 * skills directory. Every install is remembered in a ledger (settings.json in
 * gladoffice's config folder), so a later update can tell our copy from one a
 * person edited.
 */
export const skillCommand: CommandDef = {
  name: 'skill',
  summary:
    'List the coding agents found on this machine and install or update the bundled skills (gladoffice and the gladoffice-design design skill) for them.',
  usage: 'skill list | skill install <agent|all> [--dir <path>] [--force] | skill path',
  options: [
    { name: 'list', description: 'same as `skill list`' },
    {
      name: 'dir',
      value: 'path',
      description: 'install: write both skill folders into this skills directory instead',
    },
    {
      name: 'force',
      description:
        'install: also write when the agent is not detected, the installed copy is newer, or it was edited by hand',
    },
  ],
  async run(args, ctx) {
    const sub = flagBool(args, 'list') ? 'list' : (args.positionals[0] ?? 'list')
    switch (sub) {
      case 'list':
        return list(ctx)
      case 'path': {
        const skills = bundledInfo()
        return {
          summary: skills.map((s) => s.path).join('\n'),
          detail: { path: skills[0]!.path, version: skills[0]!.version, skills },
        }
      }
      case 'install':
        return install(args.positionals[1], flagString(args, 'dir'), flagBool(args, 'force'), ctx)
      default:
        throw new CliError(
          EXIT.usage,
          `unknown skill subcommand: ${sub}`,
          { supported: ['list', 'install', 'path'] },
          {
            reason: 'invalid_argument',
            suggestion: didYouMean(sub, ['list', 'install', 'path'])
              ? `did you mean \`${didYouMean(sub, ['list', 'install', 'path'])}\`?`
              : 'use `skill list`, `skill install <agent|all>` or `skill path`',
          },
        )
    }
  },
}

interface AgentRow {
  /** null for a folder given with --dir */
  agent: AgentId | null
  /** the skill's name (its folder) */
  skill: string
  label: string
  detected: boolean
  skills_dir: string
  status: SkillInstallState['status']
  installed_version: string | null
  up_to_date: boolean
}

/** name, version and SKILL.md path of each bundled skill */
function bundledInfo() {
  return bundled().map((s) => ({ name: s.name, version: s.version, path: skillFile(s.name) }))
}

const versions = (skills: BundledSkill[]) => skills.map((s) => `${s.name} ${s.version}`).join(', ')

function list(ctx: CommandContext) {
  const skills = bundled()
  const ledger = readLedger(ctx.env)
  const detected = new Set(detectAgents(ctx.env, home(ctx.env)).map((a) => a.id))
  const agents: AgentRow[] = agentIds().flatMap((id) => {
    const target = agentTarget(id, ctx.env, home(ctx.env))!
    return skills.map((skill) =>
      row(target, skill, detected.has(id), readInstallState(target.skillsDir, skill, ledger)),
    )
  })
  const found = agentIds().filter((id) => detected.has(id))
  const rowsOf = (id: AgentId) => agents.filter((a) => a.agent === id)
  const current = found.filter((id) => rowsOf(id).every((a) => a.up_to_date)).length
  return {
    summary: found.length
      ? `${found.length} agent(s) detected, ${current} with ${versions(skills)}: ${found
          .map(
            (id) =>
              `${id} ${rowsOf(id)
                .map((a) => a.installed_version ?? '-')
                .join('/')}`,
          )
          .join(', ')}`
      : 'no coding agent detected on this machine',
    detail: {
      bundled_version: skills[0]!.version,
      skill_path: skillFile(skills[0]!.name),
      skills: bundledInfo(),
      agents,
    },
  }
}

function install(
  name: string | undefined,
  dir: string | undefined,
  force: boolean,
  ctx: CommandContext,
) {
  if (!name && !dir) {
    throw new CliError(
      EXIT.usage,
      'skill install needs an agent name, `all`, or --dir',
      undefined,
      {
        reason: 'missing_argument',
        suggestion: `agents: ${agentIds().join(', ')}`,
      },
    )
  }
  const skills = bundled()
  const ledger = readLedger(ctx.env)
  const detected = new Set(detectAgents(ctx.env, home(ctx.env)).map((a) => a.id))
  const targets: Array<{ target: AgentTarget | null; skillsDir: string; detected: boolean }> = []
  if (dir) {
    targets.push({ target: null, skillsDir: resolve(ctx.cwd, dir), detected: true })
  } else if (name === 'all') {
    for (const id of agentIds()) {
      if (!detected.has(id)) continue
      const t = agentTarget(id, ctx.env, home(ctx.env))!
      targets.push({ target: t, skillsDir: t.skillsDir, detected: true })
    }
    if (!targets.length) {
      throw new CliError(EXIT.usage, 'no coding agent detected on this machine', undefined, {
        reason: 'unsupported',
        suggestion: 'install into a folder with --dir <skills directory>',
      })
    }
  } else {
    const t = agentTarget(name as AgentId, ctx.env, home(ctx.env))
    if (!t) {
      const guess = didYouMean(name!, agentIds())
      throw new CliError(
        EXIT.usage,
        `unknown agent: ${name}`,
        { supported: [...agentIds(), 'all'] },
        {
          reason: 'unsupported',
          suggestion: guess
            ? `did you mean \`${guess}\`?`
            : `agents: ${agentIds().join(', ')}, or all`,
        },
      )
    }
    if (!detected.has(t.id) && !force) {
      throw new CliError(
        EXIT.usage,
        `${t.label} is not installed on this machine (${t.skillsDir} would be created)`,
        { agent: t.id, skills_dir: t.skillsDir },
        { reason: 'unsupported', suggestion: 'repeat with --force to create the folder anyway' },
      )
    }
    targets.push({ target: t, skillsDir: t.skillsDir, detected: detected.has(t.id) })
  }

  // every target and skill is checked before the first write, so a refusal never leaves a half-done batch
  for (const t of targets) {
    for (const skill of skills) {
      const before = readInstallState(t.skillsDir, skill, ledger)
      const blocked = refusal(before, skill, force)
      if (blocked) {
        throw new CliError(
          EXIT.file,
          `${t.target?.id ?? t.skillsDir}: ${blocked} (${before.path})`,
          {
            agent: t.target?.id ?? null,
            skill: skill.name,
            skills_dir: t.skillsDir,
            status: before.status,
          },
          { reason: 'output_exists', suggestion: refusalHint(before.status) },
        )
      }
    }
  }
  const warnings: Warning[] = []
  const written = new Set<string>()
  const rows: Array<AgentRow & { action: 'written' | 'unchanged' }> = []
  let dirty = false
  for (const t of targets) {
    const label = t.target?.id ?? t.skillsDir
    for (const skill of skills) {
      let action: 'written' | 'unchanged' = 'unchanged'
      if (readInstallState(t.skillsDir, skill, ledger).status === 'installed') {
        warnings.push({
          code: 'already_up_to_date',
          message: `${label}: skill ${skill.name} ${skill.version} already installed`,
        })
      } else {
        installSkill(t.skillsDir, skill, ledger, 'cli')
        dirty = true
        action = 'written'
        written.add(label)
      }
      rows.push({
        ...row(t.target, skill, t.detected, readInstallState(t.skillsDir, skill, ledger)),
        action,
      })
    }
  }
  if (dirty) writeLedger(ctx.env, ledger)
  return {
    summary: written.size
      ? `installed skills ${versions(skills)} for ${[...written].join(', ')}`
      : `skills ${versions(skills)} already up to date`,
    ...(warnings.length ? { warnings } : {}),
    detail: { bundled_version: skills[0]!.version, skills: bundledInfo(), agents: rows },
  }
}

function refusal(state: SkillInstallState, skill: BundledSkill, force: boolean): string | null {
  if (state.status === 'occupied') return `the ${skill.name} folder there holds something else`
  if (force) return null
  if (state.status === 'newer')
    return `a newer skill ${skill.name} ${state.installedVersion} is installed; not downgrading`
  if (state.status === 'modified')
    return `the installed skill ${skill.name} was edited by hand; not overwriting`
  return null
}

function refusalHint(status: SkillInstallState['status']): string {
  if (status === 'occupied') return 'move that folder away, or install with --dir elsewhere'
  return 'repeat with --force to replace it'
}

function row(
  target: AgentTarget | null,
  skill: BundledSkill,
  detected: boolean,
  state: SkillInstallState,
): AgentRow {
  return {
    agent: target?.id ?? null,
    skill: skill.name,
    label: target?.label ?? state.path,
    detected,
    skills_dir: target?.skillsDir ?? dirname(dirname(state.path)),
    status: state.status,
    installed_version: state.installedVersion ?? null,
    up_to_date: state.status === 'installed' || state.status === 'newer',
  }
}

/** test seam: the home the agent dotfolders are probed under */
function home(env: NodeJS.ProcessEnv): string {
  return env.GLADOFFICE_HOME || homedir()
}

function skillFile(name: string): string {
  const path = bundledSkillPath(name)
  if (!path)
    throw new CliError(EXIT.file, `the bundled skill (skills/${name}/SKILL.md) was not found`)
  return path
}

/** Both bundled skills, each with every file of its folder. */
export function bundled(): BundledSkill[] {
  return SKILL_NAMES.map((name) => {
    const path = skillFile(name)
    const dir = dirname(path)
    const extra = Object.fromEntries(
      readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name !== 'SKILL.md')
        .map((e) => e.name)
        .sort()
        .map((file) => [file, readFileSync(join(dir, file))]),
    )
    return bundledSkillFrom(readFileSync(path), extra)
  })
}

function settingsPath(env: NodeJS.ProcessEnv): string {
  return join(gladofficeConfigDir(env), 'settings.json')
}

function readSettings(env: NodeJS.ProcessEnv): Record<string, unknown> {
  try {
    const raw: unknown = JSON.parse(readFileSync(settingsPath(env), 'utf8'))
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  } catch {}
  return {}
}

export function readLedger(env: NodeJS.ProcessEnv): SkillLedger {
  return ledgerFromSettings(readSettings(env))
}

/** Same file and key the app uses; replaced atomically so a concurrent app write never sees a half file. */
export function writeLedger(env: NodeJS.ProcessEnv, ledger: SkillLedger): void {
  const path = settingsPath(env)
  const next = { ...readSettings(env), [LEDGER_KEY]: ledger }
  const tmp = `${path}.${process.pid}.tmp`
  mkdirSync(dirname(path), { recursive: true })
  try {
    writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', flag: 'wx' })
    renameSync(tmp, path)
  } catch (err) {
    try {
      unlinkSync(tmp)
    } catch {}
    throw err
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const SKILL_WARNING_CODES = ['already_up_to_date'] as const
