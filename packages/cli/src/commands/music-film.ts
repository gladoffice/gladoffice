// SPDX-License-Identifier: Apache-2.0
/**
 * Film timing in the music command (docs/spec/music/cli-and-acceptance.md, Film timing):
 * `music conform`, the `music read --timeline` lines and the collapsing of a cascade of
 * rejected ops in `music apply`.
 */
import { basename } from 'node:path'
import { applyMusicOps, serializeReadable, type MusicDoc } from '@gladoffice/music-core'
import {
  ConformError,
  conformPlan,
  scoreTimeline,
  type ConformAnchor,
  type ConformPlan,
} from '@gladoffice/music-core/conform'
import { flagBool, flagString, type ParsedArgs } from '../args'
import { batchCounts, rejectedBatch } from '../batch'
import { musicIssueDrafts, parseMusic, refuseNewerInPlace } from '../formats/music'
import { readInput, resolveInput, writeChecked } from '../fs'
import { inPlaceOutput } from '../in-place-output'
import type { OpFailure } from '../op-errors'
import { readOpsInput, warnUnknownFields } from '../ops-input'
import type { CommandContext } from '../registry'
import { CliError, EXIT, type CommandResult } from '../result'

const s3 = (x: number) => x.toFixed(3)

/** One line per played bar: `3 a/3 3.000 s 6/8 100 bpm`, then the end. */
export function timelineText(doc: MusicDoc): {
  text: string
  timeline: ReturnType<typeof scoreTimeline>
} {
  const timeline = scoreTimeline(doc)
  const lines = timeline.bars.map(
    (b) => `${b.bar} ${b.section}/${b.sectionBar} ${s3(b.start)} s ${b.meter} ${b.tempo} bpm`,
  )
  return {
    text: `Timeline (bar, section/bar, start, meter, tempo), form order:\n${lines.join('\n')}\nend ${s3(timeline.end)} s`,
    timeline,
  }
}

function numberFlag(args: ParsedArgs, name: string): number | undefined {
  const raw = flagString(args, name)
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0)
    throw new CliError(EXIT.usage, `--${name} must be a number above 0`, undefined, {
      reason: 'invalid_argument',
    })
  return n
}

function readAnchors(args: ParsedArgs, ctx: CommandContext): ConformAnchor[] {
  const { text, source } = readOpsInput(args, ctx, 'anchors')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new CliError(
      EXIT.usage,
      `${source}: not valid JSON (${(err as Error).message})`,
      undefined,
      {
        reason: 'invalid_json',
      },
    )
  }
  const list = Array.isArray(parsed) ? parsed : (parsed as { anchors?: unknown } | null)?.anchors
  if (!Array.isArray(list))
    throw new CliError(
      EXIT.usage,
      `${source}: expected [{t, role}, …] or {"anchors": [...]}`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion:
          'e.g. [{"t":1.5,"role":"hit"},{"t":11.9467,"role":"stop","silenceBefore":0.45}]',
      },
    )
  if (!Array.isArray(parsed)) warnUnknownFields(ctx.warn, parsed as object, ['anchors'])
  return list as ConformAnchor[]
}

function planText(plan: ConformPlan): string {
  const bars = plan.bars.map((b) => {
    const anchors = plan.anchors
      .filter((a) => a.bar === b.bar)
      .map((a) => `${a.role} ${a.t} s @${a.beat}${a.group ? ` g${a.group}` : ''} ${a.errorMs} ms`)
    return `${b.bar} ${b.section}/${b.sectionBar} ${s3(b.start)}-${s3(b.end)} s ${b.timeSig.join('/')} (${b.grouping.join('+')}) ${b.tempo} bpm${b.rit ? ' rit.' : ''}${b.rest ? ' rest' : ''}${anchors.length ? `: ${anchors.join(', ')}` : ''}`
  })
  return `Bar plan (bar, section/bar, seconds, meter, grouping, tempo, anchors @eighth gGroup error):\n${bars.join('\n')}`
}

/** `music conform [file] --anchors <file|->`: the bar plan, and with --apply the plan written. */
export async function conform(
  file: string | undefined,
  args: ParsedArgs,
  ctx: CommandContext,
): Promise<CommandResult> {
  const anchors = readAnchors(args, ctx)
  const apply = flagBool(args, 'apply')
  if (apply && !file)
    throw new CliError(
      EXIT.usage,
      '--apply needs the score: music conform <file.gladmusic>',
      undefined,
      {
        reason: 'missing_argument',
        suggestion: 'create one first with `gladoffice music create --out <file.gladmusic>`',
      },
    )
  const path = file ? resolveInput(file, ctx) : undefined
  const doc = path ? parseMusic(readInput(path), path) : undefined
  let plan: ConformPlan
  try {
    plan = conformPlan(anchors, {
      ...(numberFlag(args, 'pulse') !== undefined ? { pulse: numberFlag(args, 'pulse') } : {}),
      ...(numberFlag(args, 'tempo') !== undefined ? { tempo: numberFlag(args, 'tempo') } : {}),
      ...(doc
        ? {
            taken: doc.sections.map((s) => s.id),
            autoTracks: doc.tracks.filter((t) => t.kind === 'auto').map((t) => t.id),
          }
        : {}),
    })
  } catch (err) {
    if (!(err instanceof ConformError)) throw err
    throw new CliError(
      EXIT.usage,
      err.message,
      err.index !== undefined ? { index: err.index } : undefined,
      { reason: 'invalid_argument' },
    )
  }
  anchors.forEach((a, i) =>
    warnUnknownFields(ctx.warn, a, ['t', 'role', 'silenceBefore'], `anchors[${i}]`),
  )
  const detail = { ...plan }
  const head = `${plan.bars.length} bar(s) at ${plan.tempo} BPM (an eighth ${s3(plan.pulse)} s), ${plan.grid} of ${anchors.length} anchor(s) on its grid, largest error ${Math.max(...plan.anchors.map((a) => Math.abs(a.errorMs)))} ms`
  if (!apply || !doc || !path)
    return {
      summary: `${head}\n${planText(plan)}\n${plan.ops.length} op(s) in detail.ops: send them with music_apply, or run again with ${ctx.mcp ? '`apply`' : '--apply'}`,
      detail,
    }
  const result = applyMusicOps(doc, plan.ops)
  if ('failure' in result)
    throw new CliError(
      EXIT.usage,
      `the plan's op ${result.failure.index} (${result.failure.op}) was rejected: ${result.failure.error}`,
      undefined,
      {
        reason: result.failure.reason,
      },
    )
  const output = inPlaceOutput(args, ctx, path)
  refuseNewerInPlace(doc, path, output)
  // never a file that does not open again (format-ops.md, setBar)
  let bytes: Uint8Array
  try {
    bytes = serializeReadable(result.doc)
  } catch (error) {
    throw new CliError(
      EXIT.usage,
      `the result would not open as a score (${error instanceof Error ? error.message : String(error)}); nothing was written`,
    )
  }
  await writeChecked(output, bytes)
  const issues = musicIssueDrafts(result.doc)
  const errors = issues.filter((i) => i.level === 'error').length
  return {
    summary: `${head}; written to ${basename(output)} as sections ${[...new Set(plan.bars.map((b) => b.section))].join(', ')}\n${planText(plan)}`,
    outputPath: output,
    detail: {
      ...detail,
      check: { errors, warnings: issues.length - errors },
      hint: 'write the notes and chords per bar with music_apply; `gladoffice music read <file> --timeline` shows the bar times',
    },
  }
}

/** The ids an op makes when it names them. */
function madeId(op: Record<string, unknown>): string | undefined {
  return ['addTrack', 'addSection', 'duplicateTrack', 'duplicateSection'].includes(String(op.op)) &&
    typeof op.id === 'string'
    ? op.id
    : undefined
}

/** The ids an op refers to. */
const refs = (op: Record<string, unknown>) =>
  ['track', 'section', 'toTrack']
    .map((k) => op[k])
    .filter((v): v is string => typeof v === 'string')

/**
 * A rejection that only follows from an earlier rejected op (it names an id that op would
 * have made) goes into the root's `dependents` instead of being reported on its own.
 */
export function collapseCascade(failures: OpFailure[], ops: readonly unknown[]): OpFailure[] {
  const roots = new Map<string, OpFailure & { dependents?: number[] }>()
  const out: (OpFailure & { dependents?: number[] })[] = []
  for (const f of failures) {
    const op = (ops[f.index] ?? {}) as Record<string, unknown>
    const root =
      f.code === 'target_not_found'
        ? refs(op)
            .map((r) => roots.get(r))
            .find(Boolean)
        : undefined
    if (root) {
      ;(root.dependents ??= []).push(f.index)
      continue
    }
    const entry = { ...f }
    out.push(entry)
    const id = madeId(op)
    if (id) roots.set(id, entry)
  }
  return out.map((f) =>
    f.dependents
      ? {
          ...f,
          message: `${f.message}; ${f.dependents.length} later op(s) refer to it (${f.dependents.join(', ')}) and were rejected with it`,
        }
      : f,
  )
}

/** A strict batch's refusal with its cascade collapsed; the counts keep every rejected op. */
export function collapsedRefusal(
  err: unknown,
  ops: readonly unknown[],
  suggest: (f: OpFailure) => string,
): unknown {
  if (!(err instanceof CliError)) return err
  const failures = err.detail?.failures as OpFailure[] | undefined
  if (!Array.isArray(failures) || failures.length < 2) return err
  const collapsed = collapseCascade(failures, ops)
  if (collapsed.length === failures.length) return err
  const again = rejectedBatch(collapsed, ops.length, suggest)
  return new CliError(
    again.exitCode,
    again.message,
    { ...again.detail, batch: batchCounts(ops.length, 0, failures.length) },
    { reason: again.reason, suggestion: again.suggestion },
  )
}

/** `--quiet`: applied ops counted by name instead of one record each. */
export function quietDetail(
  detail: Record<string, unknown>,
  ops: readonly unknown[],
  failed: readonly number[],
): Record<string, unknown> {
  const { records: _records, ...rest } = detail
  const applied: Record<string, number> = {}
  ops.forEach((op, i) => {
    if (failed.includes(i)) return
    const name = String((op as { op?: unknown } | null)?.op ?? '?')
    applied[name] = (applied[name] ?? 0) + 1
  })
  return { ...rest, applied }
}
