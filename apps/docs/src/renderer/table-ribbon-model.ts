// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract table ribbon presets and labels without React.
import type { Editor } from '@tiptap/core'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'
import type { TableLook } from '@gladoffice/docx-engine'
import type { TableBorderMode } from '@gladoffice/docs-core/editor/table-borders'
import type {
  CellHAlign,
  CellVAlign,
  CellTextDirection,
  TableSelectKind,
} from '@gladoffice/docs-core/editor/table-ops'
export const BORDER_STYLE_OPTIONS = [
  { value: 'single', label: '\u2500\u2500\u2500\u2500\u2500' },
  { value: 'thick', label: '\u2501\u2501\u2501\u2501\u2501' },
  { value: 'double', label: '\u2550\u2550\u2550\u2550\u2550' },
  { value: 'triple', label: '\u2261\u2261\u2261\u2261\u2261' },
  { value: 'dotted', label: '\u2504\u2504\u2504\u2504\u2504' },
  { value: 'dashed', label: '\u254c\u254c\u254c\u254c\u254c' },
  { value: 'dotDash', label: '\u2500\u00b7\u2500\u00b7\u2500' },
  { value: 'dotDotDash', label: '\u2500\u00b7\u00b7\u2500\u00b7\u00b7' },
] as const

export const TABLE_SELECT_ITEMS: Array<[TableSelectKind, StringKey]> = [
  ['cell', 'ribbonSelectCell'],
  ['column', 'ribbonSelectColumn'],
  ['row', 'ribbonSelectRow'],
  ['table', 'ribbonSelectTable'],
]

export const CELL_ALIGN_GRID: Array<[CellVAlign, CellHAlign, StringKey]> = [
  ['top', 'left', 'ribbonAlignTopLeft'],
  ['top', 'center', 'ribbonAlignTopCenter'],
  ['top', 'right', 'ribbonAlignTopRight'],
  ['center', 'left', 'ribbonAlignMiddleLeft'],
  ['center', 'center', 'ribbonAlignMiddleCenter'],
  ['center', 'right', 'ribbonAlignMiddleRight'],
  ['bottom', 'left', 'ribbonAlignBottomLeft'],
  ['bottom', 'center', 'ribbonAlignBottomCenter'],
  ['bottom', 'right', 'ribbonAlignBottomRight'],
]

export const CELL_TEXT_DIRECTIONS: Array<[CellTextDirection, StringKey]> = [
  ['lrTb', 'ribbonTextDirectionHorizontal'],
  ['tbRl', 'ribbonTextDirectionRotate90'],
  ['btLr', 'ribbonTextDirectionRotate270'],
]

export const TABLE_PRESETS = [
  {
    label: 'ribbonTablePresetGrid',
    headerFill: null,
    band1Fill: null,
    band2Fill: null,
    borderColor: '808080',
  },
  {
    label: 'ribbonTablePresetBlueHeader',
    headerFill: 'D9EAF7',
    band1Fill: null,
    band2Fill: null,
    borderColor: '5B9BD5',
  },
  {
    label: 'ribbonTablePresetBlueBanded',
    headerFill: 'BDD7EE',
    band1Fill: 'DDEBF7',
    band2Fill: 'FFFFFF',
    borderColor: '9DC3E6',
  },
  {
    label: 'ribbonTablePresetGrayBanded',
    headerFill: 'D9E1F2',
    band1Fill: 'E7E6E6',
    band2Fill: 'FFFFFF',
    borderColor: 'A5A5A5',
  },
  {
    label: 'ribbonTablePresetGreenHeader',
    headerFill: 'E2F0D9',
    band1Fill: null,
    band2Fill: null,
    borderColor: '70AD47',
  },
] as const satisfies ReadonlyArray<{
  label: StringKey
  headerFill: string | null
  band1Fill: string | null
  band2Fill: string | null
  borderColor: string
}>

export const TABLE_BORDER_ITEMS: Record<TableBorderMode, { label: StringKey; icon: string }> = {
  bottom: { label: 'ribbonBorderBottom', icon: 'BorderBottom' },
  top: { label: 'ribbonBorderTop', icon: 'BorderTop' },
  left: { label: 'ribbonBorderLeft', icon: 'BorderLeft' },
  right: { label: 'ribbonBorderRight', icon: 'BorderRight' },
  none: { label: 'ribbonNoBorders', icon: 'BorderNone' },
  all: { label: 'ribbonAllBorders', icon: 'BorderAll' },
  outer: { label: 'ribbonOuterBorders', icon: 'BorderOuter' },
  inner: { label: 'ribbonInnerBorders', icon: 'BorderInner' },
  insideH: { label: 'ribbonTableInsideHBorders', icon: 'BorderInsideH' },
  insideV: { label: 'ribbonTableInsideVBorders', icon: 'BorderInsideV' },
  tl2br: { label: 'ribbonTableDiagonalDownBorders', icon: 'BorderDiagonalDown' },
  tr2bl: { label: 'ribbonTableDiagonalUpBorders', icon: 'BorderDiagonalUp' },
}

export const TABLE_LOOK_OPTIONS: [keyof TableLook, StringKey][] = [
  ['firstRow', 'ribbonTableFirstRow'],
  ['lastRow', 'ribbonTableLastRow'],
  ['bandedRows', 'ribbonTableBandedRows'],
  ['firstColumn', 'ribbonTableFirstColumn'],
  ['lastColumn', 'ribbonTableLastColumn'],
  ['bandedColumns', 'ribbonTableBandedColumns'],
]
export const DEFAULT_TABLE_LOOK: TableLook = {
  firstRow: true,
  lastRow: false,
  firstColumn: true,
  lastColumn: false,
  bandedRows: true,
  bandedColumns: false,
}
export interface TablePen {
  color: string
  width: number
  style: string
  mode: TableBorderMode
}
const pens = new WeakMap<Editor, TablePen>()
export function tablePen(editor: Editor): TablePen {
  return pens.get(editor) ?? { color: '000000', width: 4, style: 'single', mode: 'bottom' }
}
export function rememberTablePen(editor: Editor, pen: TablePen) {
  pens.set(editor, { ...pen })
}
