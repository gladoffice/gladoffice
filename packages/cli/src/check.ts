// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { basename } from 'node:path'
import { flagString, type ParsedArgs } from './args'
import type { OptionDef } from './registry'
import { CliError, EXIT, type CommandResult, type ExitCode } from './result'

type IssueLevel = 'error' | 'warning' | 'info'

/** One finding of `sheet check` / `docs check`; `path` is the human locator, the typed fields the machine one. */
export interface CheckIssue {
  id: string
  code: string
  level: IssueLevel
  path: string
  message: string
  context?: string
  sheet?: string
  cell?: string
  range?: string
  blockIndex?: number
  /** docs: the block's stable id (docs read's `id`), a target that survives index shifts */
  blockId?: string
  /** docs: the finding also stands in the Docs editor's Check Accessibility */
  accessibility?: true
  /** docs: which of a text block's pictures (setAltText's pictureIndex) */
  pictureIndex?: number
  part?: string
  /** an op for `apply` that fixes the finding */
  suggest?: Record<string, unknown>
  /** music: the section id, 1-based bar and note, and the track of the finding */
  section?: string
  bar?: number
  note?: number
  track?: string
  /** subtitles: the cue of the finding, by its id */
  cue?: number
  /** design critic: the number of its box in the overlay, the elements, the box (page px) and a fix */
  mark?: number
  ids?: string[]
  box?: number[]
  fix?: string
  /** design critic: ops for `design apply` that remove the finding and bring no new one */
  ops?: Record<string, unknown>[]
}

export type IssueDraft = Omit<CheckIssue, 'id'>

/** Text an agent left behind: template keys, TODO markers, dummy text. */
export const PLACEHOLDER = /\{\{[^}]*\}\}|\bXX+%?\b|\blorem ipsum\b|\bTBD\b|\bTODO\b|\[insert\b/i

const MAX_ISSUES = 200

const LEVEL_ORDER: Record<IssueLevel, number> = { error: 0, warning: 1, info: 2 }

/** every checker's `--fail-on` (docs/spec/ai.md, Checks for scripts and CI) */
export const FAIL_ON_OPTION: OptionDef = {
  name: 'fail-on',
  value: 'level',
  description:
    'check: exit 5 when a finding is at this level or above (error, warning or info), for CI; the findings print as always',
}

/**
 * The level `--fail-on` names, checked before the command runs: a known level, on a checker verb
 * (`check`, `slides audit`). Absent: undefined.
 */
export function failOnLevel(args: ParsedArgs, tool: string): IssueLevel | undefined {
  const level = flagString(args, 'fail-on')
  if (level === undefined) return undefined
  if (!(level in LEVEL_ORDER))
    throw new CliError(
      EXIT.usage,
      `--fail-on takes error, warning or info, not "${level}"`,
      undefined,
      {
        reason: 'invalid_argument',
      },
    )
  if (!/ (check|audit)$/.test(tool))
    throw new CliError(
      EXIT.usage,
      `--fail-on works with check (and slides audit), not ${tool}`,
      undefined,
      {
        reason: 'invalid_argument',
      },
    )
  return level as IssueLevel
}

/** exit 5 when the result's counts reach `level`; the detail says which level and whether it tripped */
export function failOnExit(result: CommandResult, level: IssueLevel): ExitCode {
  const counts = (result.detail?.counts ?? {}) as Partial<Record<IssueLevel, number>>
  const failed = (Object.keys(LEVEL_ORDER) as IssueLevel[]).some(
    (l) => LEVEL_ORDER[l] <= LEVEL_ORDER[level] && (counts[l] ?? 0) > 0,
  )
  result.detail = { ...result.detail, fail_on: level, failed }
  if (failed) result.summary += ` (fails at --fail-on ${level})`
  return failed ? EXIT.issues : EXIT.ok
}

export function checkResult(
  file: string,
  drafts: IssueDraft[],
  checks: readonly string[],
  notes?: string,
): CommandResult {
  const sorted = [...drafts].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
  const truncated = sorted.length > MAX_ISSUES
  const levelSeq: Record<IssueLevel, number> = { error: 0, warning: 0, info: 0 }
  const issues: CheckIssue[] = []
  for (const d of sorted.slice(0, MAX_ISSUES)) {
    levelSeq[d.level]++
    issues.push({ id: `${d.level[0]!.toUpperCase()}${levelSeq[d.level]}`, ...d })
  }
  const counts = { error: 0, warning: 0, info: 0 }
  for (const d of drafts) counts[d.level]++
  const name = basename(file)
  const summary =
    drafts.length === 0
      ? `${name}: no issues found (${checks.length} checks)`
      : `${name}: ${drafts.length} issue(s): ${counts.error} error(s), ${counts.warning} warning(s), ${counts.info} note(s)`
  const detail: Record<string, unknown> = { issues, counts, checks }
  if (truncated) detail.truncated = `${drafts.length - MAX_ISSUES} more issue(s) not listed`
  if (notes) detail.notes = notes
  return { summary, detail }
}

/** Trim a formula or text for the context field. */
export function excerpt(text: string, max = 120): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

/**
 * Approximate rendered width of grid text in px at `sizePt`, tuned to Calibri (7 px per digit
 * at 11 pt, Excel's column unit). Good to about one character; the checks leave slack for that.
 */
export function textWidthPx(text: string, sizePt = 11): number {
  let units = 0
  for (const ch of text) {
    const code = ch.codePointAt(0)!
    if (code >= 0x2e80) units += 11
    else if (ch >= '0' && ch <= '9') units += 7
    else if (ch >= 'A' && ch <= 'Z') units += 8
    else if (ch >= 'a' && ch <= 'z') units += 6.2
    else if (ch === ' ') units += 3
    else if (".,:;-/'|!".includes(ch)) units += 3.5
    else units += 6.5
  }
  return (units * sizePt) / 11
}
