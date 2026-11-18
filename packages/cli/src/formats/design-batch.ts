// SPDX-License-Identifier: Apache-2.0
// A design_apply batch's rejected ops, every one at once (docs/spec/agent-editors.md, MCP
// coverage › Op batches): the op schemas drop fields they do not name, so an unknown field
// is refused here with the closest one, and the batch runner, which stops at its first
// rejection, is run again past each one.
import type { OpFailure } from '../op-errors'
import { unknownFieldError } from '../op-errors'
import { applyDesignOps, designOpCatalog, type ArtboardDocument } from './design'

type Context = Parameters<typeof applyDesignOps>[2]
type Applied = Exclude<ReturnType<typeof applyDesignOps>, { failure: unknown }>

/** Each op's refusal for a field its schema does not name (null when they are all known). */
function fieldFailures(ops: unknown[]): (OpFailure | null)[] {
  const fields = new Map(
    designOpCatalog().ops.flatMap((e) =>
      e.schema?.properties ? [[e.op, Object.keys(e.schema.properties)] as const] : [],
    ),
  )
  return ops.map((raw, index) => {
    const op = (raw ?? {}) as Record<string, unknown>
    const name = typeof op.op === 'string' ? op.op : ''
    const error = unknownFieldError(name, op, fields.get(name))
    return error ? { index, op: name, error, reason: 'op_rejected' } : null
  })
}

/**
 * The batch on a copy of `doc`, or every rejected op: an op with an unknown field, and each
 * op the runner rejects, run on what the ops before it made (a rejected op changes
 * nothing), so the later failures are reported in the same answer.
 */
export function applyDesignBatch(
  doc: ArtboardDocument,
  ops: unknown[],
  context: Context,
): Applied | { failures: OpFailure[] } {
  const byField = fieldFailures(ops)
  const failures: OpFailure[] = byField.filter((f): f is OpFailure => f !== null)
  let current = doc
  let start = 0
  for (;;) {
    const r = applyDesignOps(current, ops.slice(start), context)
    if (!('failure' in r)) {
      if (!failures.length) return r
      break
    }
    const at = start + r.failure.index
    if (!byField[at]) failures.push({ ...r.failure, index: at })
    // the state the ops before the rejected one made, to run the rest on
    if (r.failure.index > 0) {
      const before = applyDesignOps(current, ops.slice(start, at), context)
      if ('failure' in before) break
      current = before.doc
    }
    start = at + 1
    if (start >= ops.length) break
  }
  return { failures: failures.sort((a, b) => a.index - b.index) }
}
