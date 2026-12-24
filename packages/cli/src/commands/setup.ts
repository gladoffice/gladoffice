// SPDX-License-Identifier: Apache-2.0
import { homedir } from 'node:os'
import { flagBool } from '../args'
import type { CommandContext, CommandDef } from '../registry'
import { CliError, EXIT } from '../result'
import { runSetup, type SetupItem, type SetupReport } from '../setup'
import { bundled, readLedger, writeLedger } from './skill'

/**
 * Connects this computer's browsers and coding agents to this connector in one step
 * (docs/spec/agent-connector.md#setup). The installers and the desktop app run exactly this.
 */
export const setupCommand: CommandDef = {
  name: 'setup',
  summary:
    "Connect this computer's browsers and coding agents to this GladOffice connector in one step: the browser extension's native host, the MCP server in every coding agent found (Claude Code, Codex, Cursor, Gemini CLI, Copilot CLI, OpenCode, Windsurf), the gladoffice and gladoffice-design skills and, where needed, the gladoffice command. Running it again changes nothing; `setup --remove` takes away what this connector wrote and leaves another GladOffice install (the desktop app) connected.",
  usage: 'setup [--remove] [--force]',
  options: [
    {
      name: 'remove',
      description: 'take away the registrations this connector wrote',
    },
    {
      name: 'force',
      description:
        "also replace entries that start another program (another vendor's, or the desktop app's connector)",
    },
  ],
  async run(args, ctx) {
    const remove = flagBool(args, 'remove')
    const { report, warnings } = setupIn(ctx, remove, flagBool(args, 'force'))
    // the text report is the summary; the items come with --json
    const detail = flagBool(args, 'json')
      ? ({ ...report } as unknown as Record<string, unknown>)
      : undefined
    const items = [...report.browsers, ...report.agents, ...report.skills, report.command]
    const failed = items.filter((i) => i.status === 'failed')
    const summary = describe(report, remove)
    if (failed.length) {
      throw new CliError(
        EXIT.usage,
        `${summary}\n${failed.length} item(s) failed: ${failed.map((i) => `${i.label} (${i.message})`).join('; ')}`,
        detail,
        {
          reason: 'setup_failed',
          suggestion: 'fix what the failed items name and run setup again',
        },
      )
    }
    return { summary, ...(warnings.length ? { warnings } : {}), ...(detail ? { detail } : {}) }
  },
}

function setupIn(ctx: CommandContext, remove: boolean, force: boolean) {
  const env = ctx.env
  const ledger = readLedger(env)
  const result = runSetup({
    platform: process.platform,
    env,
    home: env.GLADOFFICE_HOME || homedir(),
    force,
    remove,
    bundledSkills: bundled(),
    ledger,
  })
  if (result.dirty) writeLedger(env, ledger)
  return result
}

function line(title: string, items: SetupItem[]): string {
  const shown = items.filter((i) => i.status !== 'absent')
  if (!shown.length) return `${title}: none found`
  return `${title}: ${shown
    .map((i) => `${i.label} ${i.status}${i.program ? ` (${i.program})` : ''}`)
    .join(', ')}`
}

function describe(r: SetupReport, remove: boolean): string {
  const lines = [
    remove ? 'gladoffice setup --remove' : 'gladoffice setup',
    line('  browsers', r.browsers),
    line('  agents (MCP)', r.agents),
    line('  skills', r.skills),
    `  command: ${r.command.status}${r.command.path && r.command.status !== 'absent' ? ` (${r.command.program ?? r.command.path})` : ''}`,
  ]
  for (const { label, path, snippet } of r.agents.filter((i) => i.status === 'manual')) {
    const left = `${label}: ${path} was left as it is, as it holds comments or an error`
    if (remove) lines.push(`${left}: if ${path} has a gladoffice entry, take it out yourself`)
    else lines.push(`${left}. Add this to it yourself:`, snippet!)
  }
  const changed = [...r.agents, ...r.browsers].some((i) =>
    ['registered', 'updated', 'removed'].includes(i.status),
  )
  if (changed)
    lines.push(
      remove
        ? 'Restart the coding agents and browsers that were running so they stop using it.'
        : 'Restart the coding agents that were running so they see the gladoffice MCP server; the browser extension connects on its next try.',
    )
  return lines.join('\n')
}
