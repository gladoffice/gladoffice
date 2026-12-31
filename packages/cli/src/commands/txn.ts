// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { OpenedPptx } from '@gladoffice/pptx-engine'
import type { Op, TxnResult } from '@gladoffice/pptx-ops'
import { classifyOpError, opSuggestion, type OpFailure } from '../op-errors'
import { CliError, EXIT } from '../result'
import { applyOps } from '../formats/pptx'
import { slidesFieldError, slidesOpFields } from '../formats/pptx-fields'
import { withFileOpUsage } from '../formats/pptx-file-ops'
import { DOC_INFO_OP, docInfoError } from '../formats/doc-info'
import { TEXTS_OP } from '../formats/office-texts'

/** Guided op errors go back verbatim: the agent fixes the op and retries. `offset` maps single-op batches back to the caller's list. */
export function txnFailure(r: TxnResult, offset = 0, resend?: string): CliError {
  const failures = classifiedFailures(r.failures ?? [], offset)
  const first = failures[0]
  const more = failures.length > 1 ? ` (${failures.length} ops rejected: detail.failures)` : ''
  return new CliError(
    EXIT.usage,
    first
      ? `op ${first.index} (${first.op}) rejected${more}: ${first.message}`
      : 'no ops were applied',
    { failures },
    first ? { reason: first.code, suggestion: opSuggestion(first, 'slides', resend) } : {},
  )
}

export function txnDetail(r: TxnResult): Record<string, unknown> {
  const records = (r.records ?? []).map((rec) => ({
    op: rec.op.op,
    ...(rec.slideId ? { slide: rec.slideId } : {}),
    ...(rec.created?.length ? { created: rec.created } : {}),
    ...(rec.remaining ? { remaining: rec.remaining } : {}),
    ...(rec.warning ? { warning: rec.warning } : {}),
  }))
  return {
    applied: r.applied,
    ops: records.length,
    records,
    ...(r.plan ? { plan: r.plan } : {}),
    ...(r.failures?.length ? { failures: classifiedFailures(r.failures) } : {}),
  }
}

/** The executor's failures as op errors, with a file op's usage line. */
export function classifiedFailures(
  failures: NonNullable<TxnResult['failures']>,
  offset = 0,
): OpFailure[] {
  return failures.map((f) => classifyOpError(f.index + offset, f.op.op, withFileOpUsage(f.error)))
}

let fieldsCache: Promise<Map<string, string[]>> | undefined

/** Each op's refusal for its fields (null when they are all known), checked before any op runs. */
export async function slidesFieldErrors(ops: Op[]): Promise<(string | null)[]> {
  fieldsCache ??= import('@gladoffice/pptx-ops/op-docs').then((d) => slidesOpFields(d.OP_DOCS))
  const fields = await fieldsCache
  return ops.map(
    (op) => slidesFieldError(op as Record<string, unknown>, fields) ?? docInfoError(op),
  )
}

interface EachRun {
  records: NonNullable<TxnResult['records']>
  failures: NonNullable<TxnResult['failures']>
  /** dry-run plan lines, with the caller's op index */
  plan: string[]
  applied: number
}

/**
 * One transaction per op: the executor validates a batch against the pre-transaction
 * deck, so a slide added by op 0 would not exist for op 1 in a single transaction. A
 * rejected op leaves the deck as it was, so the ops after it still run: every rejected op
 * comes back at once, in either batch mode and in a dry run.
 */
export function runEach(
  opened: OpenedPptx,
  ops: Op[],
  fieldErrors: (string | null)[],
  opts: { isolation: 'atomic' | 'per_op' },
): EachRun {
  const run: EachRun = { records: [], failures: [], plan: [], applied: 0 }
  for (const [index, op] of ops.entries()) {
    const fieldError = fieldErrors[index]
    const r: TxnResult = fieldError
      ? { applied: false, failures: [{ index: 0, op, error: fieldError }] }
      : op.op === DOC_INFO_OP || op.op === TEXTS_OP
        ? // slides apply writes these into the saved deck itself (doc-info.ts, office-texts.ts)
          { applied: true, records: [] }
        : applyOps(opened, [op], { isolation: opts.isolation })
    if (r.applied) {
      run.applied++
      run.records.push(...(r.records ?? []))
      const slide = r.records?.[0]?.slideId
      run.plan.push(`${index}: ${op.op}${slide ? ` on ${slide}` : ''}`)
      continue
    }
    run.failures.push(...(r.failures ?? []).map((f) => ({ ...f, index })))
  }
  return run
}
