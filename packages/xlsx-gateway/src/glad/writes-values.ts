// SPDX-License-Identifier: Apache-2.0
// Whether a save writes what formulas may read (docs/spec/editors/spreadsheet.md, One classifier).
import type { DefinedNamesState } from '../gateway/xlsx-defined-names'
import type { CellEdit, EntrySource, SheetStructuralOps } from '../gateway/xlsx-gateway'
import { normalizeOoxmlPartPrefix } from '../gateway/xlsx-namespace'
import type { SheetEditPlan } from '../gateway/xlsx-sheets'
import type { StructuralOp } from '../gateway/xlsx-structure'
import { workbookParts } from './workbook-parts'

/** GladOffice: the row and column operations SAVE_OPERATIONS (formula-results.ts) counts as format-only. */
export const FORMAT_ONLY_STRUCTURE: ReadonlySet<StructuralOp['kind']> = new Set([
  'set-row-size',
  'set-col-size',
  'set-col-style',
  'set-outline-pr',
])

/** GladOffice: the tab order of the file, as a read finds it. */
export async function sheetOrder(source: EntrySource): Promise<readonly string[]> {
  const reader: EntrySource = {
    ...source,
    readText: async (path) => normalizeOoxmlPartPrefix(await source.readText(path)),
  }
  return (await workbookParts(reader, { read: true })).names
}

/** What a save is asked for: every list whose entries write values, under any name */
export interface SaveRequest {
  readonly edits: readonly CellEdit[]
  readonly structuralOps: readonly SheetStructuralOps[]
  readonly sheetPlan: SheetEditPlan | undefined
  readonly definedNamesState: DefinedNamesState | null
  readonly [list: string]: unknown
}

/**
 * GladOffice: whether a save writes what formulas may read, as SAVE_OPERATIONS classes its
 * requests (docs/spec/editors/spreadsheet.md, One classifier): such a save reads every part
 * it touches canonically and refuses one it cannot (canonical-xml.ts); any other save
 * writes the parts as the namespace-aware writers always took them. A sheet plan changes
 * values when it renames, adds or removes a sheet or its tab order differs, element by
 * element, from `originalOrder` (3D references and names may read the order); one that
 * only hides or shows sheets does not.
 */
export function writesValues(
  save: SaveRequest & { readonly originalOrder: readonly string[] },
): boolean {
  const { edits, structuralOps, sheetPlan, definedNamesState, originalOrder, ...lists } = save
  return (
    edits.some((edit) => edit.writeValue) ||
    structuralOps.some((sheet) => sheet.ops.some((op) => !FORMAT_ONLY_STRUCTURE.has(op.kind))) ||
    (sheetPlan !== undefined && sheetPlanChangesValues(sheetPlan, originalOrder)) ||
    definedNamesState !== null ||
    Object.values(lists).some((list) => Array.isArray(list) && list.length > 0)
  )
}

function sheetPlanChangesValues(plan: SheetEditPlan, originalOrder: readonly string[]): boolean {
  return (
    plan.renames.length > 0 ||
    plan.additions.length > 0 ||
    plan.removals.length > 0 ||
    plan.order.length !== originalOrder.length ||
    plan.order.some((name, index) => name !== originalOrder[index])
  )
}
