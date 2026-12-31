// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { Command } from '@tiptap/pm/state'
import { isInTable, selectedRect } from '@tiptap/pm/tables'
import type { TableAutoFitMode } from '@gladoffice/docx-engine'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'
import {
  setTableAutoFit,
  updateSelectedTableAttrs,
} from '@gladoffice/docs-core/editor/table-properties'
import type { CellVAlign } from '@gladoffice/docs-core/editor/table-ops'

export const TABLE_AUTO_FIT_OPTIONS: Array<[TableAutoFitMode, StringKey]> = [
  ['contents', 'ribbonAutoFitContents'],
  ['window', 'ribbonAutoFitWindow'],
  ['fixed', 'ribbonFixedColumnWidth'],
]

export type TableDialogKind =
  'properties' | 'splitCells' | 'insertCells' | 'deleteCells' | 'cellMargins'
export type TablePropertiesTab = 'table' | 'row' | 'column' | 'cell' | 'alt'

/** Host guards remain live while the captured table draft is open. */
interface TableDialogProps {
  editor: Editor
  onClose: () => void
  canEdit?: boolean
  documentKey?: unknown
  returnFocus?: HTMLElement | null
}
export interface TableCellsDialogProps extends TableDialogProps {
  kind: Exclude<TableDialogKind, 'properties'>
  sectionContentWidthPx?: number
}
export interface TablePropertiesDialogProps extends TableDialogProps {
  sectionContentWidthPx: number
  initialTab?: TablePropertiesTab
}

export const TWIPS_PER_CM = 567
export const PX_PER_CM = 96 / 2.54
export const TABS: TablePropertiesTab[] = ['table', 'row', 'column', 'cell', 'alt']
export const TAB_LABELS: Record<TablePropertiesTab, StringKey> = {
  table: 'ribbonTableData',
  row: 'ribbonTabRow',
  column: 'ribbonTabColumn',
  cell: 'ribbonTabCell',
  alt: 'ribbonTabAltText',
}

export type TableWrapMode = 'none' | 'left' | 'right'
export type TableAlign = 'left' | 'center' | 'right'

export interface TableValue {
  autoFit: TableAutoFitMode
  align: TableAlign
  wrap: TableWrapMode
  floatSuppressed: boolean
  /** the first column at the right */
  rightToLeft: boolean
  positionXCm: number
  positionYCm: number
  distanceCm: number
  marginTopCm: number
  marginRightCm: number
  marginBottomCm: number
  marginLeftCm: number
}

const cmOf = (value: unknown, fallback = 0) =>
  +((Number.isFinite(Number(value)) ? Number(value) : fallback) / TWIPS_PER_CM).toFixed(2)

export function tableValueOf(attrs: Record<string, unknown>): TableValue {
  const margins = (attrs.cellMar as Record<string, number> | null) ?? {}
  const distance = (attrs.tblFloatDistance as Record<string, number> | null) ?? {}
  const wrap: TableWrapMode =
    attrs.tblFloat === 'left' || attrs.tblFloat === 'right'
      ? attrs.tblFloat
      : attrs.tblFloatSource === 'left' || attrs.tblFloatSource === 'right'
        ? attrs.tblFloatSource
        : 'none'
  return {
    autoFit:
      attrs.tblAutoFit === 'contents' || attrs.tblAutoFit === 'window' ? attrs.tblAutoFit : 'fixed',
    align: attrs.tblAlign === 'center' || attrs.tblAlign === 'right' ? attrs.tblAlign : 'left',
    rightToLeft: attrs.bidiVisual === true,
    wrap,
    floatSuppressed: attrs.tblFloatSuppressed === true,
    positionXCm: cmOf(attrs.tblFloatXTwips),
    positionYCm: cmOf(attrs.tblFloatYTwips),
    distanceCm: cmOf(distance.right ?? distance.left ?? distance.top ?? distance.bottom, 180),
    marginTopCm: cmOf(margins.top),
    marginRightCm: cmOf(margins.right, 108),
    marginBottomCm: cmOf(margins.bottom),
    marginLeftCm: cmOf(margins.left, 108),
  }
}

export type TableGroup = 'autoFit' | 'align' | 'rightToLeft' | 'wrap' | 'margins'

/** writes only the touched groups; the width measurement mirrors the ribbon's AutoFit path */
export function applyTableValue(
  editor: Editor,
  value: TableValue,
  touched: ReadonlySet<TableGroup>,
  sectionContentWidthPx: number,
): void {
  if (editor.isDestroyed || !editor.isEditable || !isInTable(editor.state) || touched.size === 0)
    return
  const run = (command: Command) => {
    command(editor.state, editor.view.dispatch)
  }
  const tableAttrs = editor.getAttributes('docTable')
  if (touched.has('autoFit')) run(setTableAutoFit(value.autoFit, sectionContentWidthPx))
  const patch: Record<string, unknown> = {}
  if (touched.has('align')) patch.tblAlign = value.align
  if (touched.has('rightToLeft')) patch.bidiVisual = value.rightToLeft
  if (touched.has('margins')) {
    const twips = (cm: number) => Math.max(0, Math.round(cm * TWIPS_PER_CM))
    patch.cellMar = {
      top: twips(value.marginTopCm),
      right: twips(value.marginRightCm),
      bottom: twips(value.marginBottomCm),
      left: twips(value.marginLeftCm),
    }
    patch.cellMarEdited = true
  }
  if (touched.has('wrap')) {
    let measuredWidthPx = Number(tableAttrs.widthPx) || 0
    if (!(measuredWidthPx > 0)) {
      try {
        const rect = selectedRect(editor.state)
        const tableDom = editor.view.nodeDOM(rect.tableStart - 1)
        if (tableDom instanceof HTMLElement) {
          const zoomEl = editor.view.dom.closest('.doc-zoom') as HTMLElement | null
          const zoom = zoomEl ? parseFloat(getComputedStyle(zoomEl).zoom || '1') || 1 : 1
          measuredWidthPx = tableDom.getBoundingClientRect().width / zoom
        }
      } catch {
        // a malformed table falls back to the section width below
      }
    }
    measuredWidthPx = Math.max(1, Math.round(measuredWidthPx || sectionContentWidthPx))
    const positionedWidthPx =
      value.autoFit === 'window' ? Math.round(sectionContentWidthPx) : measuredWidthPx
    const twips = (cm: number) => Math.max(0, Math.round(cm * TWIPS_PER_CM))
    const signedTwips = (cm: number) => Math.round(cm * TWIPS_PER_CM)
    const floatX =
      value.wrap === 'right' && Math.abs(value.positionXCm) < 0.001
        ? value.autoFit === 'window'
          ? 0
          : Math.max(0, Math.round((sectionContentWidthPx - positionedWidthPx) * 15))
        : signedTwips(value.positionXCm)
    const was = tableValueOf(tableAttrs)
    // a side or an edge by keyword stays until the person sets another place
    const isXKept = value.wrap === was.wrap && value.positionXCm === was.positionXCm
    const isYKept = value.wrap !== 'none' && value.positionYCm === was.positionYCm
    const keepFloatSuppressed = value.floatSuppressed && value.wrap !== 'none'
    Object.assign(patch, {
      tblFloatWidthPx: value.wrap === 'right' ? positionedWidthPx : null,
      tblFloat: keepFloatSuppressed ? null : value.wrap,
      tblFloatSource: value.wrap,
      tblFloatSuppressed: keepFloatSuppressed,
      tblFloatXTwips: value.wrap === 'none' ? null : floatX,
      tblFloatYTwips: value.wrap === 'none' ? null : signedTwips(value.positionYCm),
      tblFloatXSpec: isXKept ? tableAttrs.tblFloatXSpec : null,
      tblFloatYSpec: isYKept ? tableAttrs.tblFloatYSpec : null,
      tblFloatHorzAnchor:
        value.wrap === 'none' ? null : (tableAttrs.tblFloatHorzAnchor ?? 'margin'),
      tblFloatVertAnchor:
        value.wrap === 'none' ? null : (tableAttrs.tblFloatVertAnchor ?? 'margin'),
      tblFloatDistance:
        value.wrap === 'none'
          ? null
          : {
              top: twips(value.distanceCm),
              right: twips(value.distanceCm),
              bottom: twips(value.distanceCm),
              left: twips(value.distanceCm),
            },
      tblFloatEdited: true,
    })
  }
  if (Object.keys(patch).length) run(updateSelectedTableAttrs(patch))
}

export interface RowValue {
  specifyHeight: boolean
  heightCm: number
  rule: 'atLeast' | 'exact'
  allowBreak: boolean
  repeatHeader: boolean
}

/** only the touched row fields are written; the header flag needs the first row as well */
export function rowPatchFor(
  row: RowValue,
  touched: ReadonlySet<keyof RowValue>,
  firstRow: boolean,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  if (touched.has('specifyHeight') || touched.has('heightCm') || touched.has('rule')) {
    patch.heightTwips =
      row.specifyHeight && row.heightCm > 0 ? Math.round(row.heightCm * TWIPS_PER_CM) : null
    patch.heightRule = row.specifyHeight ? row.rule : null
  }
  if (touched.has('allowBreak')) {
    patch.cantSplit = !row.allowBreak
    patch.cantSplitEdited = true
  }
  if (touched.has('repeatHeader') && firstRow) {
    patch.repeatHeader = row.repeatHeader
    patch.repeatHeaderEdited = true
  }
  return patch
}

export interface CellValue {
  widthCm: number
  vAlign: CellVAlign
  sameMargins: boolean
  marginTopCm: number
  marginRightCm: number
  marginBottomCm: number
  marginLeftCm: number
  wrap: boolean
}

interface Selection {
  top: number
  bottom: number
  left: number
  right: number
  rows: number
  cols: number
  row: RowValue
  columnWidthCm: number
  cell: CellValue
}

export function selectionOf(editor: Editor, sectionContentWidthPx: number): Selection | null {
  if (!isInTable(editor.state)) return null
  const rect = selectedRect(editor.state)
  const rowNode = rect.table.child(rect.top)
  const cellPos = rect.map.map[rect.top * rect.map.width + rect.left]
  const cellNode = editor.state.doc.nodeAt(rect.tableStart + cellPos)
  const cellRect = rect.map.findCell(cellPos)
  const colwidth = cellNode?.attrs.colwidth as number[] | null
  const pct = rect.table.attrs.colWidthsPct as number[] | null
  const widthPx =
    colwidth?.[rect.left - cellRect.left] ??
    (pct?.length === rect.map.width ? (pct[rect.left] / 100) * sectionContentWidthPx : 0)
  const heightTwips = Number(rowNode.attrs.heightTwips) || 0
  const margins = (cellNode?.attrs.cellMar as Record<string, number> | null) ?? null
  const tableMargins = (rect.table.attrs.cellMar as Record<string, number> | null) ?? {}
  const vAlign = cellNode?.attrs.vAlign
  return {
    top: rect.top,
    bottom: rect.bottom,
    left: rect.left,
    right: rect.right,
    rows: rect.map.height,
    cols: rect.map.width,
    row: {
      specifyHeight: heightTwips > 0,
      heightCm: heightTwips > 0 ? cmOf(heightTwips) : 0,
      rule: rowNode.attrs.heightRule === 'exact' ? 'exact' : 'atLeast',
      allowBreak: !rowNode.attrs.cantSplit,
      repeatHeader: !!rowNode.attrs.repeatHeader,
    },
    columnWidthCm: +(widthPx / PX_PER_CM).toFixed(2),
    cell: {
      widthCm: +(widthPx / PX_PER_CM).toFixed(2),
      vAlign: vAlign === 'center' || vAlign === 'bottom' ? vAlign : 'top',
      sameMargins: margins === null,
      marginTopCm: cmOf(margins?.top ?? tableMargins.top),
      marginRightCm: cmOf(margins?.right ?? tableMargins.right, 108),
      marginBottomCm: cmOf(margins?.bottom ?? tableMargins.bottom),
      marginLeftCm: cmOf(margins?.left ?? tableMargins.left, 108),
      wrap: !cellNode?.attrs.noWrap,
    },
  }
}
