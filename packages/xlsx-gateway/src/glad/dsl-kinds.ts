// SPDX-License-Identifier: Apache-2.0
// Which operations shift addresses and which keep theirs: upstream's lists with ours added.
import * as theirs from '../domain/workbook-dsl'
import type {
  LayoutOperation,
  PrimitiveOperation,
  StructuralOperation,
  WorkbookOperation,
} from './workbook-dsl'

type Operation = WorkbookOperation | PrimitiveOperation

const STRUCTURAL_OPS = new Set(['insert_cells', 'delete_cells', 'subtotal'])
const LAYOUT_OPS = new Set([
  'autofit_row_height',
  'autofit_col_width',
  'edit_pivot',
  'delete_pivot',
  'reapply_filter',
  'group_rows',
  'group_cols',
  'protect_workbook',
  'set_allow_edit_ranges',
  'set_tab_color',
  'set_alt_text',
  'set_theme',
  'set_calculation_mode',
  'calculate',
])
const CONTENT_OPS = new Set([
  'remove_duplicates',
  'text_to_columns',
  'apply_cell_style',
  'goal_seek',
])

export function isStructuralOp(op: Operation): op is StructuralOperation {
  return STRUCTURAL_OPS.has(op.op) || theirs.isStructuralOp(op as theirs.WorkbookOperation)
}

export function isLayoutOp(op: Operation): op is LayoutOperation {
  return LAYOUT_OPS.has(op.op) || theirs.isLayoutOp(op as theirs.WorkbookOperation)
}

/** Whether an operation addresses cells, so that a shift in its batch would move them */
export const addressesCells = (op: Operation): boolean =>
  CONTENT_OPS.has(op.op) || LAYOUT_OPS.has(op.op) || theirs.CELL_CONTENT_OPS.has(op.op)
