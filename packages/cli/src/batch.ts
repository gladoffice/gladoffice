// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { flagBool, flagString, type ParsedArgs } from './args'
import type { Carried } from './carried'
import { opFailure, type EngineFailure, type OpFailure } from './op-errors'
import { CliError, EXIT, type CommandResult } from './result'

/**
 * strict (the default): any rejected op leaves the file untouched (exit 1).
 * best-effort: every op that can apply does and the file is written; the rest are reported
 * and the answer is `status: "partial"`.
 */
export type BatchMode = 'strict' | 'best-effort'

export interface BatchCounts {
  total: number
  applied: number
  failed: number
  skipped: number
  /** ops that ran but changed nothing (a target with nothing editable); counted apart from applied */
  noop?: number
}

export const BATCH_MODES: readonly BatchMode[] = ['strict', 'best-effort']

/** Every `<domain> apply` lists it (docs/spec/agent-editors.md, Op batches). */
export const BATCH_OPTIONS = [
  {
    name: 'mode',
    value: 'strict|best-effort',
    description:
      'apply: strict (default; a rejected op writes nothing) or best-effort (the valid ops apply and are written; status "partial")',
  },
]

export function batchMode(args: ParsedArgs): BatchMode {
  const named = flagString(args, 'mode')
  if (named === undefined) return 'strict'
  if (!(BATCH_MODES as readonly string[]).includes(named))
    throw new CliError(
      EXIT.usage,
      `--mode must be strict or best-effort, not ${named}`,
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: 'try --mode best-effort',
      },
    )
  return named as BatchMode
}

export function batchCounts(total: number, applied: number, failed: number, noop = 0): BatchCounts {
  return {
    total,
    applied,
    failed,
    skipped: Math.max(0, total - applied - failed - noop),
    ...(noop ? { noop } : {}),
  }
}

/** The op a rejection is pinned to, when the executor reported one. */
export function pinnedFailure(err: unknown): OpFailure | undefined {
  if (!(err instanceof CliError)) return undefined
  const failures = err.detail?.failures
  return Array.isArray(failures) && failures.length ? (failures[0] as OpFailure) : undefined
}

/** The ops a partial batch did not apply, as indexes of the batch sent. */
function retryIndexes(failures: OpFailure[]): number[] {
  return failures.map((f) => f.index).sort((a, b) => a - b)
}

const RETRY_NOTE =
  'fix these ops and resend only them; the other ops were applied, so read the file again first when ids or indexes changed'
const DRY_RUN_RETRY_NOTE = 'fix these ops before the real run; a dry run writes nothing'

/** A result that ran as a batch: counts always, `partial` once any op was lost. */
export function batchResult(
  r: CommandResult,
  counts: BatchCounts,
  failures: OpFailure[],
  dryRun = false,
): CommandResult {
  const lost = failures.length
    ? {
        failures,
        retry: { indexes: retryIndexes(failures), note: dryRun ? DRY_RUN_RETRY_NOTE : RETRY_NOTE },
      }
    : {}
  const detail = { ...r.detail, batch: counts, ...lost }
  const noop = counts.noop ? `; ${counts.noop} changed nothing` : ''
  if (!failures.length) return { ...r, summary: `${r.summary}${noop}`, detail }
  const skipped = counts.skipped ? `, ${counts.skipped} skipped` : ''
  return {
    ...r,
    status: 'partial',
    summary: `${r.summary}${noop}; ${counts.failed} failed${skipped}`,
    detail,
  }
}

/** The rejection that stopped a batch before anything was written, with its counts. */
export function failedBatch(err: CliError, total: number): CliError {
  const failed = (err.detail?.failures as unknown[] | undefined)?.length ?? 1
  return new CliError(
    err.exitCode,
    err.message,
    { ...err.detail, batch: batchCounts(total, 0, failed) },
    { reason: err.reason, suggestion: err.suggestion },
  )
}

/** One run of a domain's executor over some ops: its outcome, or the op (an index into those ops) that stopped it. */
type OpAttempt<R> =
  { ok: R; failure?: undefined } | { ok?: undefined; failure: OpFailure | EngineFailure }

interface OpBatchRun<R> {
  /** the outcome of the run that applied `applied`; undefined when no op applied */
  outcome?: R
  /** indexes (in the batch as sent) of the ops in `outcome` */
  applied: number[]
  /** every rejected op, by index in the batch as sent, in order */
  failures: OpFailure[]
  counts: BatchCounts
}

/**
 * Runs a batch through a domain executor that stops at its first rejected op
 * (docs/spec/agent-editors.md, Op batches). A rejected op is left out and the rest run
 * again from the start, so every later op is still validated in order against the state
 * the ops before it leave, ids created earlier in the batch included. Both modes collect
 * every rejection that way. `attempt` must start from the unchanged document each time it
 * is called. With `carried`, an op that takes one of these from a rejected op is rejected too.
 */
async function runOpBatch<R>(
  ops: readonly unknown[],
  attempt: (ops: unknown[]) => Promise<OpAttempt<R>> | OpAttempt<R>,
  carried: readonly Carried[],
): Promise<OpBatchRun<R>> {
  let pending = ops.map((_, index) => index)
  const failures: OpFailure[] = []
  let outcome: R | undefined
  while (pending.length) {
    const r = await attempt(pending.map((i) => ops[i]))
    if (!r.failure) {
      outcome = r.ok
      break
    }
    const failure = opFailure(r.failure)
    const at = failure.index
    const index = pending[at]
    // a rejection the executor could not pin to one of these ops ends the batch as it is
    if (index === undefined || !Number.isInteger(at)) throw unpinned(failure, ops.length)
    failures.push(reindex(failure, at, index))
    // before the next run: what an orphan did would fail the ops after it
    failures.push(...orphansOf(ops, failures, carried))
    pending = pending.filter((i) => !failures.some((f) => f.index === i))
  }
  failures.sort((a, b) => a.index - b.index)
  const applied = outcome === undefined ? [] : pending
  return {
    outcome,
    applied,
    failures,
    counts: batchCounts(ops.length, applied.length, failures.length),
  }
}

/** the ops that would act on what a rejected op was to leave them, as rejections of their own */
function orphansOf(
  ops: readonly unknown[],
  failures: readonly OpFailure[],
  carried: readonly Carried[],
): OpFailure[] {
  const orphans: OpFailure[] = []
  const rejected = new Set(failures.map((f) => f.index))
  /** the rejected op each missing one was to come from */
  const missing = new Map<Carried, string>()
  for (const [index, given] of ops.entries()) {
    const op = (given ?? {}) as Record<string, unknown>
    const name = String(op.op)
    const lost = rejected.has(index) ? undefined : carried.find((c) => missing.has(c) && c.uses(op))
    if (lost)
      orphans.push({
        index,
        op: name,
        code: 'op_rejected',
        message: `acts on ${lost.what}, which ${missing.get(lost)} was to set and was rejected: fix that op and resend both`,
      })
    for (const c of carried)
      if (c.sets(op)) {
        if (lost || rejected.has(index)) missing.set(c, `op ${index} (${name})`)
        else missing.delete(c)
      }
  }
  return orphans
}

/** the failure with the caller's index, also where its message names the op by place */
function reindex(f: OpFailure, from: number, to: number): OpFailure {
  if (from === to) return f
  const message = f.message.replace(new RegExp(`^(ops?\\[?\\s?)${from}\\b`), `$1${to}`)
  return { ...f, index: to, message }
}

function unpinned(f: OpFailure, total: number): CliError {
  return new CliError(
    EXIT.usage,
    `the batch was rejected: ${f.message}`,
    { failures: [f], batch: batchCounts(total, 0, 1) },
    { reason: f.code },
  )
}

/**
 * The answer to a batch that wrote nothing: a strict batch with any rejected op, or any
 * mode where no op applied. Every rejection is in detail.failures; the message and the
 * hints are the first one's.
 */
export function rejectedBatch(
  failures: OpFailure[],
  total: number,
  suggest: (f: OpFailure) => string,
  extra: Record<string, unknown> = {},
): CliError {
  const first = failures[0]!
  const head = `op ${first.index} (${first.op}) rejected: ${first.message}`
  const others = failures.slice(1).map((f) => `op ${f.index} (${f.op})`)
  const message = others.length
    ? `${failures.length} ops rejected, nothing written; ${head}\nalso rejected: ${others.join(', ')} (detail.failures)`
    : head
  const suggestion = others.length
    ? `fix every op in detail.failures (op ${first.index}: ${suggest(first)})`
    : suggest(first)
  return new CliError(
    EXIT.usage,
    message,
    { ...extra, failures, batch: batchCounts(total, 0, failures.length) },
    { reason: first.code, suggestion },
  )
}

/**
 * The end of a batch run: throws when nothing may be written (strict with a rejection,
 * or no op applied), else hands back the outcome to write and report with batchResult.
 */
function settleBatch<R>(run: OpBatchRun<R>, mode: BatchMode, suggest: (f: OpFailure) => string): R {
  if (run.failures.length && (mode === 'strict' || run.outcome === undefined))
    throw rejectedBatch(run.failures, run.counts.total, suggest)
  return run.outcome as R
}

/**
 * A `<domain> apply` in one call (docs/spec/agent-editors.md, Op batches): the mode from
 * the flags, every op through `attempt` (see runOpBatch), the refusal when nothing may be
 * written, and `done` to put the counts, failures and retry hint on the result. A domain
 * whose ops act on a selection or the like gives it as `carried`; strict writes nothing after
 * a rejection, so there only the ops at fault are listed.
 */
export async function runApplyBatch<R>(
  args: ParsedArgs,
  ops: readonly unknown[],
  attempt: (ops: unknown[]) => Promise<OpAttempt<R>> | OpAttempt<R>,
  suggest: (f: OpFailure) => string,
  carried: readonly Carried[] = [],
): Promise<{
  outcome: NonNullable<R>
  applied: number
  done: (r: CommandResult) => CommandResult
}> {
  const mode = batchMode(args)
  const run = await runOpBatch(ops, attempt, mode === 'strict' ? [] : carried)
  const outcome = settleBatch(run, mode, suggest) as NonNullable<R>
  return {
    outcome,
    applied: run.counts.applied,
    done: (r) => batchResult(r, run.counts, run.failures, flagBool(args, 'dry-run')),
  }
}
