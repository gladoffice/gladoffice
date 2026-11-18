import { flagBool, flagString, type ParsedArgs } from './args'
import type { OpFailure } from './op-errors'
import { CliError, EXIT, type CommandResult } from './result'

/**
 * atomic: any rejected op leaves the file untouched (exit 1).
 * best_effort: every op that can apply does; the rest are reported.
 * stop_on_error: ops apply in order up to the first rejection.
 * Both non-atomic modes write the file and answer `status: "partial"` when an op was lost.
 */
export type BatchMode = 'atomic' | 'best_effort' | 'stop_on_error'

export interface BatchCounts {
  total: number
  applied: number
  failed: number
  skipped: number
}

export const BATCH_MODES: readonly BatchMode[] = ['atomic', 'best_effort', 'stop_on_error']

/** Every `<domain> apply` lists these (docs/spec/agent-editors.md, Op batches). */
export const BATCH_OPTIONS = [
  {
    name: 'mode',
    value: 'mode',
    description:
      'apply: atomic (default; a rejected op writes nothing), best_effort or stop_on_error',
  },
  {
    name: 'best-effort',
    description:
      'apply: apply every op that can apply and write; rejected ops come back in detail.failures and detail.retry with status "partial"',
  },
  {
    name: 'stop-on-error',
    description:
      'apply: apply ops in order up to the first rejection and write what applied (status "partial")',
  },
]

export function batchMode(args: ParsedArgs): BatchMode {
  const named = flagString(args, 'mode')
  if (named !== undefined && !(BATCH_MODES as readonly string[]).includes(named)) {
    throw new CliError(EXIT.usage, `--mode must be ${BATCH_MODES.join(', ')}`, undefined, {
      reason: 'invalid_argument',
    })
  }
  const best = flagBool(args, 'best-effort') || named === 'best_effort'
  const stop = flagBool(args, 'stop-on-error') || named === 'stop_on_error'
  if (named === 'atomic' && (best || stop)) {
    throw new CliError(
      EXIT.usage,
      '--mode atomic cannot be combined with another mode',
      undefined,
      {
        reason: 'invalid_argument',
        suggestion: 'pick one batch mode',
      },
    )
  }
  // `--isolation per_op` predates --best-effort on `slides apply` and means the same thing
  const isolation = flagString(args, 'isolation')
  if (isolation !== undefined && isolation !== 'atomic' && isolation !== 'per_op') {
    throw new CliError(EXIT.usage, '--isolation must be atomic or per_op', undefined, {
      reason: 'invalid_argument',
    })
  }
  if (stop && (best || isolation === 'per_op')) {
    throw new CliError(
      EXIT.usage,
      '--stop-on-error cannot be combined with --best-effort',
      undefined,
      { reason: 'invalid_argument', suggestion: 'pick one batch mode' },
    )
  }
  if (best || isolation === 'per_op') return 'best_effort'
  if (stop) return 'stop_on_error'
  return 'atomic'
}

export function batchCounts(total: number, applied: number, failed: number): BatchCounts {
  return { total, applied, failed, skipped: Math.max(0, total - applied - failed) }
}

/** The op a rejection is pinned to, when the executor reported one. */
export function pinnedFailure(err: unknown): OpFailure | undefined {
  if (!(err instanceof CliError)) return undefined
  const failures = err.detail?.failures
  return Array.isArray(failures) && failures.length ? (failures[0] as OpFailure) : undefined
}

/**
 * The ops a partial batch did not apply, as indexes of the batch sent: the failed ones,
 * and after a stop-on-error everything from the first failure on.
 */
function retryIndexes(counts: BatchCounts, failures: OpFailure[]): number[] {
  const failed = failures.map((f) => f.index).sort((a, b) => a - b)
  if (!counts.skipped || !failed.length) return failed
  const first = failed[0]!
  return Array.from({ length: counts.total - first }, (_, i) => first + i)
}

const RETRY_NOTE =
  'fix these ops and resend only them; the other ops were written, so read the file again first when ids or indexes changed'

/** A result that ran as a batch: counts always, `partial` once any op was lost. */
export function batchResult(
  r: CommandResult,
  counts: BatchCounts,
  failures: OpFailure[],
): CommandResult {
  const lost = failures.length
    ? { failures, retry: { indexes: retryIndexes(counts, failures), note: RETRY_NOTE } }
    : {}
  const detail = { ...r.detail, batch: counts, ...lost }
  if (!failures.length) return { ...r, detail }
  const skipped = counts.skipped ? `, ${counts.skipped} skipped` : ''
  return {
    ...r,
    status: 'partial',
    summary: `${r.summary}; ${counts.failed} failed${skipped}`,
    detail,
  }
}

/** The rejection that stopped a batch before anything was written, with its counts. */
export function failedBatch(err: CliError, total: number): CliError {
  const failed = (err.detail?.failures as unknown[] | undefined)?.length ?? 1
  return new CliError(
    err.code,
    err.message,
    { ...err.detail, batch: batchCounts(total, 0, failed) },
    { reason: err.reason, suggestion: err.suggestion },
  )
}

/** One run of a domain's executor over some ops: its outcome, or the op (an index into those ops) that stopped it. */
type OpAttempt<R> = { ok: R; failure?: undefined } | { ok?: undefined; failure: OpFailure }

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
 * the ops before it leave, ids created earlier in the batch included. Atomic and best
 * effort collect every rejection that way; stop on error keeps only the ops before the
 * first one. `attempt` must start from the unchanged document each time it is called.
 */
async function runOpBatch<R>(
  ops: readonly unknown[],
  mode: BatchMode,
  attempt: (ops: unknown[]) => Promise<OpAttempt<R>> | OpAttempt<R>,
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
    const at = r.failure.index
    const index = pending[at]
    // a rejection the executor could not pin to one of these ops ends the batch as it is
    if (index === undefined || !Number.isInteger(at)) throw unpinned(r.failure, ops.length)
    failures.push(reindex(r.failure, at, index))
    pending = mode === 'stop_on_error' ? pending.slice(0, at) : pending.filter((_, i) => i !== at)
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

/** the failure with the caller's index, also where its message names the op by place */
function reindex(f: OpFailure, from: number, to: number): OpFailure {
  if (from === to) return f
  const error = f.error.replace(new RegExp(`^(ops?\\[?\\s?)${from}\\b`), `$1${to}`)
  return { ...f, index: to, error }
}

function unpinned(f: OpFailure, total: number): CliError {
  return new CliError(
    EXIT.usage,
    `the batch was rejected: ${f.error}`,
    { failures: [f], batch: batchCounts(total, 0, 1) },
    { reason: f.reason },
  )
}

/**
 * The answer to a batch that wrote nothing: an atomic batch with any rejected op, or any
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
  const head = `op ${first.index} (${first.op}) rejected: ${first.error}`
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
    { reason: first.reason, suggestion },
  )
}

/**
 * The end of a batch run: throws when nothing may be written (atomic with a rejection,
 * or no op applied), else hands back the outcome to write and report with batchResult.
 */
function settleBatch<R>(
  run: OpBatchRun<R>,
  mode: BatchMode,
  suggest: (f: OpFailure) => string,
): R {
  if (run.failures.length && (mode === 'atomic' || run.outcome === undefined))
    throw rejectedBatch(run.failures, run.counts.total, suggest)
  return run.outcome as R
}

/**
 * A `<domain> apply` in one call (docs/spec/agent-editors.md, Op batches): the mode from
 * the flags, every op through `attempt` (see runOpBatch), the refusal when nothing may be
 * written, and `done` to put the counts, failures and retry hint on the result.
 */
export async function runApplyBatch<R>(
  args: ParsedArgs,
  ops: readonly unknown[],
  attempt: (ops: unknown[]) => Promise<OpAttempt<R>> | OpAttempt<R>,
  suggest: (f: OpFailure) => string,
): Promise<{
  outcome: NonNullable<R>
  applied: number
  done: (r: CommandResult) => CommandResult
}> {
  const mode = batchMode(args)
  const run = await runOpBatch(ops, mode, attempt)
  const outcome = settleBatch(run, mode, suggest) as NonNullable<R>
  return {
    outcome,
    applied: run.counts.applied,
    done: (r) => batchResult(r, run.counts, run.failures),
  }
}
