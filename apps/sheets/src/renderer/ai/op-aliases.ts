// SPDX-License-Identifier: Apache-2.0
/**
 * propose_operations reads op names as every GladOffice apply does (docs/spec/agent-editors.md,
 * Op aliases): another casing (`setCell`) is the workbook DSL's `set_cell`, before the batch
 * is checked, confirmed or applied.
 */
import { normalizeOps, opAliasIndex } from '@gladoffice/platform/op-catalog'
import { workbookOperationSchema } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'

let entries: { op: string }[] | undefined

/** The batch with each op under its DSL name; anything else stays as sent. */
export function canonicalSheetOps<T>(ops: T): T {
  entries ??= workbookOperationSchema.options.map((option) => ({
    op: String(option.shape.op.value),
  }))
  return normalizeOps(opAliasIndex(entries), ops)
}
