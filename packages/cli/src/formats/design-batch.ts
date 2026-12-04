// SPDX-License-Identifier: Apache-2.0
// A design_apply op with a field its schema does not name (docs/spec/agent-editors.md, MCP
// coverage › Op batches): the op schemas drop fields they do not name, so the op is refused
// here with the closest field instead; the batch runner (batch.ts runApplyBatch) reports
// every rejected op at once.
import { classifyOpError, unknownFieldError, type OpFailure } from '../op-errors'
import { designOpCatalog } from './design'
import { DOC_INFO_OP } from './doc-info'

let fieldsCache: Map<string, string[]> | undefined

/** The first op of `ops` with an unknown field, as the failure the executor would give, else undefined. */
export function designFieldFailure(ops: readonly unknown[]): OpFailure | undefined {
  fieldsCache ??= new Map(
    designOpCatalog().ops.flatMap((e) =>
      // the Info op checks its own fields, naming the older ones' successors (doc-info.ts)
      e.schema?.properties && e.op !== DOC_INFO_OP
        ? [[e.op, Object.keys(e.schema.properties)] as const]
        : [],
    ),
  )
  const fields = fieldsCache
  for (const [index, raw] of ops.entries()) {
    const op = (raw ?? {}) as Record<string, unknown>
    const name = typeof op.op === 'string' ? op.op : ''
    const error = unknownFieldError(name, op, fields.get(name))
    if (error) return classifyOpError(index, name, error)
  }
  return undefined
}
