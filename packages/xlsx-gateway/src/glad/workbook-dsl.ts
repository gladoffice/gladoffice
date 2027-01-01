// SPDX-License-Identifier: Apache-2.0
// The operations of our app, CLI and MCP (docs/spec/sheets-agent.md): upstream's module with ours in
// the place of what differs. It stands in for domain/workbook-dsl.ts everywhere (tools/upstream.mjs,
// the package's exports).
import { z } from 'zod'
import * as theirs from '../domain/workbook-dsl'
import { addressesCells, isStructuralOp } from './dsl-kinds'
import * as schemas from './dsl-schemas'

export * from '../domain/workbook-dsl'
export { cfThresholdProblem, iconCount, type CfThreshold, type CfValueType } from './cf-threshold'
export { copySourceOffset } from './copy-range'
export { convertToValuesBatchError, expandToPrimitiveOps, readerAfterMoves } from './dsl-expand'
export { isLayoutOp, isStructuralOp } from './dsl-kinds'
export {
  copyOpLabel,
  formatOpLabel,
  goalSeekOpLabel,
  layoutOpLabel,
  removeDuplicatesOpLabel,
  sortOpLabel,
  structuralOpLabel,
  textToColumnsOpLabel,
} from './dsl-labels'
export { cfRuleSchema, cfThresholdSchema, dvRuleSchema, type CfRule } from './dsl-schemas'

const ours = [
  schemas.setCellSchema,
  schemas.setRangeSchema,
  schemas.copyRangeSchema,
  schemas.insertRowsSchema,
  schemas.deleteRowsSchema,
  schemas.insertColsSchema,
  schemas.deleteColsSchema,
  schemas.addSheetSchema,
  schemas.addChartSchema,
  schemas.editChartSchema,
  schemas.addImageSchema,
  schemas.addTableRowSchema,
  schemas.addTableColumnSchema,
  schemas.deleteTableRowSchema,
  schemas.deleteTableColumnSchema,
  schemas.addPivotSchema,
  schemas.editPivotSchema,
  schemas.deletePivotSchema,
  schemas.setRowsHiddenSchema,
  schemas.setColsHiddenSchema,
  schemas.protectSheetSchema,
  schemas.clearFilterSchema,
  schemas.reapplyFilterSchema,
  schemas.setFilterCriteriaSchema,
  schemas.addConditionalFormatSchema,
  schemas.clearConditionalFormatsSchema,
  schemas.setDataValidationSchema,
  schemas.setPageSetupSchema,
  schemas.setFreezeSchema,
  schemas.moveSheetSchema,
  schemas.addDefinedNameSchema,
  schemas.formatRangeSchema,
  schemas.sortRangeSchema,
  schemas.setRowHeightSchema,
  schemas.setColWidthSchema,
  schemas.autofitRowHeightSchema,
  schemas.autofitColWidthSchema,
  schemas.removeDuplicatesSchema,
  schemas.textToColumnsSchema,
  schemas.insertCellsSchema,
  schemas.deleteCellsSchema,
  schemas.groupRowsSchema,
  schemas.groupColsSchema,
  schemas.subtotalSchema,
  schemas.protectWorkbookSchema,
  schemas.setAllowEditRangesSchema,
  schemas.applyCellStyleSchema,
  schemas.setTabColorSchema,
  schemas.setAltTextSchema,
  schemas.setThemeSchema,
  schemas.setCalculationModeSchema,
  schemas.calculateSchema,
  schemas.goalSeekSchema,
] as const

type OpOf<Option> = Option extends { shape: { op: z.ZodLiteral<infer Name> } } ? Name : never
type OurOp = OpOf<(typeof ours)[number]>
type Kept<Option = schemas.TheirOption> = Option extends schemas.TheirOption
  ? OpOf<Option> extends OurOp
    ? never
    : Option
  : never
type Option = (typeof ours)[number] | Kept

const nameOf = (option: Option | schemas.TheirOption): string => option.shape.op.value
const ourNames = new Set(ours.map(nameOf))
const kept = theirs.workbookOperationSchema.options.filter(
  (option): option is Kept => !ourNames.has(nameOf(option)),
)

/// The order the CLI prints its catalogue in: upstream's, a new operation after the one it goes
/// with, the others at the end as they stand above.
const FOLLOWS: Readonly<Record<string, string>> = {
  autofit_row_height: 'set_col_width',
  autofit_col_width: 'set_col_width',
  edit_pivot: 'add_pivot',
  delete_pivot: 'add_pivot',
  reapply_filter: 'clear_filter',
  set_alt_text: 'add_image',
}
const theirNames = theirs.workbookOperationSchema.options.map(nameOf)
const place = (option: Option): number => {
  const name = nameOf(option)
  if (theirNames.includes(name)) return theirNames.indexOf(name)
  return FOLLOWS[name] ? theirNames.indexOf(FOLLOWS[name]) + 0.5 : theirNames.length
}

export const workbookOperationSchema = z.discriminatedUnion(
  'op',
  [...ours, ...kept].sort((a, b) => place(a) - place(b)) as [Option, ...Option[]],
)
export type WorkbookOperation = z.infer<typeof workbookOperationSchema>

const OPERATION_FIELDS = new Map<string, readonly string[]>(
  workbookOperationSchema.options.map((option) => [
    nameOf(option),
    Object.keys(option.shape).filter((key) => key !== 'op'),
  ]),
)
/** What upstream's says of a refused batch, over our operations' fields */
export function describeOperationErrors(ops: readonly unknown[], error: z.ZodError): string {
  return theirs.describeOperationErrors(ops, error, OPERATION_FIELDS)
}

export const workbookCommandBatchSchema = z
  .object({
    ...theirs.workbookCommandBatchSchema.shape,
    operations: z.array(workbookOperationSchema).min(1).max(1000),
  })
  .refine(
    // structure is proposed and applied first: it shifts the addresses a cell edit was shown with
    (batch) => !(batch.operations.some(isStructuralOp) && batch.operations.some(addressesCells)),
    {
      message:
        'Structural operations (rows/columns/sheets) and cell edits must be proposed in separate batches.',
    },
  )
export type WorkbookCommandBatch = z.infer<typeof workbookCommandBatchSchema>

export function parseWorkbookCommandBatch(input: unknown): WorkbookCommandBatch {
  return workbookCommandBatchSchema.parse(input)
}

export type SetCellOperation = z.infer<typeof schemas.setCellSchema>
export type SetRangeOperation = z.infer<typeof schemas.setRangeSchema>
export type FormatRangeOperation = z.infer<typeof schemas.formatRangeSchema>
export type CellFormatPatch = z.infer<typeof schemas.formatPatchSchema>
export type BorderPatch = z.infer<typeof schemas.borderPatchSchema>
export type AddChartOperation = z.infer<typeof schemas.addChartSchema>
export type EditChartOperation = z.infer<typeof schemas.editChartSchema>
export type AddImageOperation = z.infer<typeof schemas.addImageSchema>
export type AddTableRowOperation = z.infer<typeof schemas.addTableRowSchema>
export type AddTableColumnOperation = z.infer<typeof schemas.addTableColumnSchema>
export type DeleteTableRowOperation = z.infer<typeof schemas.deleteTableRowSchema>
export type DeleteTableColumnOperation = z.infer<typeof schemas.deleteTableColumnSchema>
export type AddPivotOperation = z.infer<typeof schemas.addPivotSchema>
export type EditPivotOperation = z.infer<typeof schemas.editPivotSchema>
export type ProtectSheetOperation = z.infer<typeof schemas.protectSheetSchema>
export type AddConditionalFormatOperation = z.infer<typeof schemas.addConditionalFormatSchema>
export type SetDataValidationOperation = z.infer<typeof schemas.setDataValidationSchema>
export type SetPageSetupOperation = z.infer<typeof schemas.setPageSetupSchema>
export type DvRule = z.infer<typeof schemas.dvRuleSchema>
export type CopyRangeOperation = z.infer<typeof schemas.copyRangeSchema>
export type SortRangeOperation = z.infer<typeof schemas.sortRangeSchema>
export type RemoveDuplicatesOperation = z.infer<typeof schemas.removeDuplicatesSchema>
export type TextToColumnsOperation = z.infer<typeof schemas.textToColumnsSchema>
export type SetAltTextOperation = z.infer<typeof schemas.setAltTextSchema>
export type GoalSeekOperation = z.infer<typeof schemas.goalSeekSchema>

type OurOperation = z.infer<(typeof ours)[number]>
/// An operation of upstream's kind as ours has it, and one that only we have
type AsOurs<Operation extends { op: string }> = Extract<WorkbookOperation, { op: Operation['op'] }>
type Only<Name extends OurOperation['op']> = Extract<OurOperation, { op: Name }>

export type StructuralOperation =
  AsOurs<theirs.StructuralOperation> | Only<'insert_cells' | 'delete_cells' | 'subtotal'>
export type LayoutOperation =
  | AsOurs<theirs.LayoutOperation>
  | Only<
      | 'autofit_row_height'
      | 'autofit_col_width'
      | 'edit_pivot'
      | 'delete_pivot'
      | 'reapply_filter'
      | 'group_rows'
      | 'group_cols'
      | 'protect_workbook'
      | 'set_allow_edit_ranges'
      | 'set_tab_color'
      | 'set_alt_text'
      | 'set_theme'
      | 'set_calculation_mode'
      | 'calculate'
    >
export type CellContentOperation = AsOurs<theirs.CellContentOperation>
/** What range ops expand into; the only shapes executors have to handle (upstream's says which) */
export type PrimitiveOperation =
  | AsOurs<theirs.PrimitiveOperation>
  /** `typed`: a text find_replace leaves, read as if it were typed */
  | (SetCellOperation & { typed: true })
  | LayoutOperation
  | StructuralOperation
  | Only<'remove_duplicates' | 'text_to_columns' | 'goal_seek'>
