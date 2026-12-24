// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  IUndoRedoService,
  type ICommandService,
  BooleanNumber,
  BorderStyleTypes,
  HorizontalAlign,
  type IColumnData,
} from '@univerjs/core'
import { HT_DISTRIBUTED, HT_DISTRIBUTED_LAST, VT_DISTRIBUTED } from '../distributed-align'
import type { CellFormatPatch, StyleColorInput } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { parseAddress, columnIndex } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { resolveStyleColor, normalizeStyleColor } from '@gladoffice/xlsx-gateway/domain/style-color'
import type {
  WorkbookSnapshot,
  CellFormatState,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { WorkbookFile } from '../../shared/desktop-api'
import type { EditJournal } from '../edit-journal'
import { setSystemShortDate, DEFAULT_SHORT_DATE } from '@gladoffice/xlsx-gateway/shared/short-date'
import { regionFormats } from '@gladoffice/sheets-core/region-formats'
import { SheetsNumfmtCellContentController } from '@univerjs/sheets-numfmt'
import { setWorkbookMdw, getWorkbookMdw } from '../app-constants'
import { excelRowPitchPx } from '../autofit-line-pitch'
import { EXCEL_DIGIT_PER_PT, fontAvailable } from '../numfmt-fix'
import { INDENT_STEP_PX } from '../selection-format'
import {
  type UniverRuntime,
  journalSuppression,
  type UniverWorksheet,
  BORDER_COMMAND_TYPES,
  BORDER_LINE_STYLE_TYPES,
} from '../univer-state'
import { toUniverStyle } from './style-map'

export const MINIMUM_SHEET_ROW_COUNT = 1000

/// Univer keys undo/redo stacks by unitId and keeps them across disposeUnit.
/// Both loaders reuse deterministic unitIds (`file-<sha>`, 'new-workbook'), so
/// without this reset a reopened workbook inherits the previous session's undo
/// steps and ⌘Z replays stale mutations onto the fresh content.
function clearUnitUndoHistory(runtime: UniverRuntime, unitId: string): void {
  ;(runtime.univer as unknown as { __getInjector(): { get<T>(token: unknown): T } })
    .__getInjector()
    .get<{ clearUndoRedo(unitId: string): void }>(IUndoRedoService)
    .clearUndoRedo(unitId)
}
export const MINIMUM_SHEET_COLUMN_COUNT = 26

export function syncUniver(runtime: UniverRuntime | null, snapshot: WorkbookSnapshot): void {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  if (!workbook) return
  for (const sheet of snapshot.sheets) {
    const worksheet = workbook.getSheetBySheetId(sheet.id)
    if (!worksheet) continue
    worksheet.setName(sheet.name)
    for (const [address, cell] of Object.entries(sheet.cells)) {
      const range = worksheet.getRange(address)
      if (cell.formula) range.setFormula(cell.formula)
      else if (cell.value === null) range.clearContent()
      else range.setValue(cell.value)
    }
  }
}

export function loadSnapshotIntoUniver(
  runtime: UniverRuntime | null,
  snapshot: WorkbookSnapshot,
  workbookId: string,
  workbookName: string,
): void {
  if (!runtime) return
  // A rebuild is a load, not an edit: suppress undo entries so the fresh
  // demo workbook starts with an empty stack (same convention as file opens)
  // and the QAT undo falls through to the adapter's revision history.
  journalSuppression.active = true
  try {
    loadSnapshotIntoUniverInner(runtime, snapshot, workbookId, workbookName)
  } finally {
    journalSuppression.active = false
  }
}

function loadSnapshotIntoUniverInner(
  runtime: UniverRuntime,
  snapshot: WorkbookSnapshot,
  workbookId: string,
  workbookName: string,
): void {
  const activeWorkbook = runtime.univerAPI.getActiveWorkbook()
  if (activeWorkbook) {
    clearUnitUndoHistory(runtime, activeWorkbook.getId())
    runtime.univerAPI.disposeUnit(activeWorkbook.getId())
  }
  // Rebuilds reuse the same unitId ('new-workbook'): drop the previous grid's
  // undo steps so ⌘Z falls through to the adapter's revision history instead
  // of replaying stale mutations onto the rebuilt content.
  clearUnitUndoHistory(runtime, workbookId)

  runtime.univerAPI.createWorkbook({
    id: workbookId,
    name: workbookName,
    sheetOrder: snapshot.sheets.map((sheet) => sheet.id),
    sheets: Object.fromEntries(
      snapshot.sheets.map((sheet) => {
        const cellData: Record<
          number,
          Record<number, { v?: string | number | boolean; f?: string }>
        > = {}
        let maximumRow = 0
        let maximumColumn = 0
        for (const [address, cell] of Object.entries(sheet.cells)) {
          const coordinates = parseAddress(address)
          maximumRow = Math.max(maximumRow, coordinates.row)
          maximumColumn = Math.max(maximumColumn, coordinates.column)
          const rowData = cellData[coordinates.row] ?? {}
          rowData[coordinates.column] = cell.formula
            ? { f: cell.formula }
            : cell.value === null
              ? {}
              : { v: cell.value }
          cellData[coordinates.row] = rowData
        }
        return [
          sheet.id,
          {
            id: sheet.id,
            name: sheet.name,
            rowCount: Math.max(MINIMUM_SHEET_ROW_COUNT, maximumRow + 100, sheet.gridRows ?? 0),
            columnCount: Math.max(
              MINIMUM_SHEET_COLUMN_COUNT,
              maximumColumn + 10,
              sheet.gridColumns ?? 0,
            ),
            cellData,
          },
        ]
      }),
    ),
  })

  // Replay demo-mode formatting and layout after the rebuild (snapshot is
  // the source of truth; cellData above carries only values/formulas).
  const workbook = runtime.univerAPI.getActiveWorkbook()
  for (const sheet of snapshot.sheets) {
    const worksheet = workbook?.getSheetBySheetId(sheet.id)
    if (!worksheet) continue
    for (const [address, style] of Object.entries(sheet.styles ?? {})) {
      applyFormatPatchToRange(worksheet.getRange(address), style)
    }
    for (const merge of sheet.merges ?? []) {
      worksheet.getRange(merge).merge()
    }
    for (const [row, heightPoints] of Object.entries(sheet.rowHeights ?? {})) {
      worksheet.setRowHeights(Number(row) - 1, 1, Math.round((heightPoints * 96) / 72))
    }
    for (const [column, widthPx] of Object.entries(sheet.colWidths ?? {})) {
      worksheet.setColumnWidths(columnIndex(column), 1, Math.round(widthPx))
    }
  }
}

/// Default session pivot names, mirroring nextSessionTableName.
export function nextSessionPivotName(journal: EditJournal): string {
  const taken = new Set(journal.pivotAdds.map((pivot) => pivot.name.toLowerCase()))
  let index = journal.pivotAdds.length + 1
  while (taken.has(`pivot${index}`)) index += 1
  return `Pivot${index}`
}

/// Default session table names: Table1, Table2, … skipping names the session
/// already used. Collisions with names in the file fail closed at save time.
export function nextSessionTableName(journal: EditJournal): string {
  const taken = new Set(journal.tableAdds.map((table) => table.name.toLowerCase()))
  let index = journal.tableAdds.length + 1
  while (taken.has(`table${index}`)) index += 1
  return `Table${index}`
}

/**
 * Sets one raw style key on the range through Univer's set-style command: only the style
 * changes, as with the facade's own style setters. FRange.setValue({ s }) would rewrite
 * each cell and drop its formula. The facade keeps its command service protected.
 */
export function setRangeStyleKey(
  range: ReturnType<UniverWorksheet['getRange']>,
  type: string,
  value: unknown,
): void {
  ;(range as unknown as { _commandService: ICommandService })._commandService.syncExecuteCommand(
    'sheet.command.set-style',
    {
      unitId: range.getUnitId(),
      subUnitId: range.getSheetId(),
      range: range.getRange(),
      style: { type, value },
    },
  )
}

/// Shared by demo replay and lazy Apply: pushes one format patch through the
/// same facade setters the ribbon uses. null (or a missing field in demo
/// CellFormatState) clears back to the default.
export function applyFormatPatchToRange(
  range: ReturnType<UniverWorksheet['getRange']>,
  format: CellFormatPatch | CellFormatState,
): void {
  const patch = format as CellFormatPatch
  if (patch.bold !== undefined) range.setFontWeight(patch.bold ? 'bold' : null)
  if (patch.italic !== undefined) range.setFontStyle(patch.italic ? 'italic' : null)
  if (patch.underlineStyle !== undefined) {
    // as the ribbon: double is ul type 10, which the journal saves as <u val="double"/>
    setRangeStyleKey(
      range,
      'ul',
      patch.underlineStyle === 'double'
        ? { s: BooleanNumber.TRUE, t: 10 }
        : { s: BooleanNumber.TRUE },
    )
  } else if (patch.underline !== undefined) {
    range.setFontLine(patch.underline ? 'underline' : null)
  }
  // setFontLine would overwrite the underline key; patch st directly.
  if (patch.strikethrough !== undefined)
    setRangeStyleKey(range, 'st', patch.strikethrough ? { s: BooleanNumber.TRUE } : null)
  if (patch.fontFamily !== undefined) {
    if (patch.fontFamily === null) setRangeStyleKey(range, 'ff', null)
    else range.setFontFamily(patch.fontFamily)
  }
  if (patch.fontSize !== undefined) {
    if (patch.fontSize === null) setRangeStyleKey(range, 'fs', null)
    else range.setFontSize(patch.fontSize)
  }
  if (patch.fontColor !== undefined) range.setFontColor(displayColor(patch.fontColor))
  if (patch.fill !== undefined) {
    const display =
      patch.fill === null
        ? null
        : 'gradient' in patch.fill
          ? (patch.fill.gradient.stops[0]?.color ?? null)
          : patch.fill.fg
    range.setBackground(displayColor(display) as unknown as string)
  } else if (patch.fillColor !== undefined) {
    range.setBackground(displayColor(patch.fillColor) as unknown as string)
  }
  if (patch.numberFormat !== undefined) range.setNumberFormat(patch.numberFormat ?? 'General')
  if (patch.horizontalAlign !== undefined) {
    // The facade takes 'left' | 'center' | 'normal', and 'normal' is RIGHT (it throws
    // on 'right'); no alignment clears the key, as the other null patches do.
    // justify and distributed are raw ht values, as the ribbon sets them
    const raw =
      patch.horizontalAlign === null
        ? null
        : patch.horizontalAlign === 'justify'
          ? HorizontalAlign.JUSTIFIED
          : patch.horizontalAlign === 'distributed'
            ? patch.justifyLastLine
              ? HT_DISTRIBUTED_LAST
              : HT_DISTRIBUTED
            : undefined
    if (raw !== undefined) setRangeStyleKey(range, 'ht', raw)
    else
      range.setHorizontalAlignment(
        patch.horizontalAlign === 'right' ? 'normal' : (patch.horizontalAlign as 'left' | 'center'),
      )
  }
  if (patch.verticalAlign !== undefined) {
    if (patch.verticalAlign === null || patch.verticalAlign === 'distributed')
      setRangeStyleKey(range, 'vt', patch.verticalAlign && VT_DISTRIBUTED)
    else
      range.setVerticalAlignment(patch.verticalAlign === 'center' ? 'middle' : patch.verticalAlign)
  }
  if (patch.wrapText !== undefined) {
    if (patch.wrapText === null) setRangeStyleKey(range, 'tb', null)
    else range.setWrap(patch.wrapText)
  }
  if (patch.textRotation !== undefined) {
    const rotation =
      patch.textRotation === null
        ? null
        : patch.textRotation === 'vertical'
          ? { v: BooleanNumber.TRUE }
          : { a: patch.textRotation }
    setRangeStyleKey(range, 'tr', rotation)
  }
  // Indent renders as left padding (INDENT_STEP_PX per step); the journal
  // converts the padding back to OOXML indent steps on save.
  if (patch.indent !== undefined)
    setRangeStyleKey(range, 'pd', patch.indent ? { l: patch.indent * INDENT_STEP_PX } : null)
  if (patch.border !== undefined && patch.border !== null) {
    const type = BORDER_COMMAND_TYPES[patch.border.type === 'outline' ? 'outer' : patch.border.type]
    if (type) {
      range.setBorder(
        type,
        BORDER_LINE_STYLE_TYPES[patch.border.style ?? 'thin'] ?? BorderStyleTypes.THIN,
        displayColor(patch.border.color ?? '#000000')!,
      )
    }
  }
}

/** Univer paints rgb only; theme slots resolve through the default palette here */
function displayColor(color: StyleColorInput | null): string | null {
  return color === null ? null : resolveStyleColor(normalizeStyleColor(color))
}

// Univer's "nothing frozen on this axis" is -1, as the in-app freeze commands
// send; a 0 start renders the same but makes its popup-clipping math NaN.
export function toUniverFreeze(freeze: { frozenRows: number; frozenColumns: number } | null): {
  freeze?: { xSplit: number; ySplit: number; startRow: number; startColumn: number }
} {
  if (freeze === null) return {}
  return {
    freeze: {
      xSplit: freeze.frozenColumns,
      ySplit: freeze.frozenRows,
      startRow: freeze.frozenRows === 0 ? -1 : freeze.frozenRows,
      startColumn: freeze.frozenColumns === 0 ? -1 : freeze.frozenColumns,
    },
  }
}

export function loadWorkbookSkeleton(runtime: UniverRuntime | null, file: WorkbookFile): void {
  if (!runtime) return
  const activeWorkbook = runtime.univerAPI.getActiveWorkbook()
  if (activeWorkbook) {
    clearUnitUndoHistory(runtime, activeWorkbook.getId())
    runtime.univerAPI.disposeUnit(activeWorkbook.getId())
  }
  // A load starts from a clean history even when the unitId was used before
  // (reopening the same unchanged file reuses `file-<sha>`).
  clearUnitUndoHistory(runtime, `file-${file.sha256}`)
  setWorkbookMdw(measureNormalFontMdw(file))
  setSystemShortDate(file.shortDateFormat ?? DEFAULT_SHORT_DATE)
  // Univer formats with "en" unless told: the Region's separators and names, as ours
  // (spreadsheet.md, Region formats)
  ;(runtime.univer as unknown as { __getInjector(): { get<T>(token: unknown): T } })
    .__getInjector()
    .get<{ setNumfmtLocal(locale: string): void }>(SheetsNumfmtCellContentController)
    .setNumfmtLocal(regionFormats().locale)
  const created = runtime.univerAPI.createWorkbook({
    id: `file-${file.sha256}`,
    name: file.name,
    sheetOrder: file.sheets.map((sheet) => sheet.id),
    sheets: Object.fromEntries(
      file.sheets.map((sheet) => {
        const visuals = file.visuals.filter((visual) => visual.sheetId === sheet.id)
        const visualRowCount = visuals.reduce(
          (maximum, visual) => Math.max(maximum, visual.anchor.toRow + 1),
          0,
        )
        const visualColumnCount = visuals.reduce(
          (maximum, visual) => Math.max(maximum, visual.anchor.toColumn + 1),
          0,
        )
        const columnCount = Math.max(
          MINIMUM_SHEET_COLUMN_COUNT,
          sheet.columnCount,
          visualColumnCount,
        )
        return [
          sheet.id,
          {
            id: sheet.id,
            name: sheet.name,
            rowCount: Math.max(MINIMUM_SHEET_ROW_COUNT, sheet.rowCount, visualRowCount),
            columnCount,
            hidden: sheet.hidden ? BooleanNumber.TRUE : BooleanNumber.FALSE,
            showGridlines: sheet.showGridLines ? BooleanNumber.TRUE : BooleanNumber.FALSE,
            ...(sheet.rightToLeft ? { rightToLeft: BooleanNumber.TRUE } : {}),
            ...(sheet.showRowColHeaders === false
              ? {
                  rowHeader: { width: 46, hidden: BooleanNumber.TRUE },
                  columnHeader: { height: 20, hidden: BooleanNumber.TRUE },
                }
              : {}),
            ...(sheet.tabColor === null ? {} : { tabColor: sheet.tabColor }),
            defaultRowHeight: (resolveDefaultRowHeightPt(file, sheet) * 96) / 72,
            // No defaultColWidth in the file ≠ Univer's 88px default: Excel
            // derives its built-in width from baseColWidth (default 8) plus
            // cell padding, snapped to 1/256 chars (~69px at MDW 8, live
            // Excel shows 8.0 chars). The narrower column matters: General
            // numbers switch to scientific when the digits stop fitting.
            defaultColumnWidth: characterWidthToPixels(
              sheet.defaultColumnWidth ?? paddedBaseColumnWidth(sheet.baseColumnWidth),
            ),
            ...toUniverFreeze(sheet.freeze),
            // Excel restores the saved normal-view zoom on open; without it
            // a sheet authored at 70% opens cropped to the 100% viewport.
            ...(sheet.zoomScale === undefined ? {} : { zoomRatio: sheet.zoomScale / 100 }),
            columnData: createColumnData(sheet, file.styles, columnCount),
            cellData: {},
          },
        ]
      }),
    ),
  })
  // Excel opens on workbookView/@activeTab; Univer defaults to the first
  // visible sheet. Skip hidden targets (stale activeTab in the file).
  const activeMeta = [file.sheets[file.activeTab], ...file.sheets].find(
    (sheet) => sheet && !sheet.hidden,
  )
  if (created && activeMeta) {
    const sheet = created.getSheetBySheetId(activeMeta.id)
    if (sheet) created.setActiveSheet(sheet)
  }
}

/// Mac Excel (the fidelity reference) lays columns out in whole points with
/// the MDW in points and no 5px cell padding: a 1.56-char Calibri column
/// prints 9pt (12px), not 17px. Calibrated on calib/narrow-col-width
/// (23 widths 0.25..20, Calibri 11/12 and Meiryo 11) — every edge matches
/// trunc((256w + trunc(128/MDWpt)) / 256 * MDWpt) exactly, zero intercept.
export function characterWidthToPixels(width: number): number {
  if (width === 0) return 0
  const mdwPt = getWorkbookMdw() * 0.75
  return (Math.trunc(((256 * width + Math.trunc(128 / mdwPt)) / 256) * mdwPt) * 4) / 3
}

/// Excel's built-in default column width when sheetFormatPr carries no
/// defaultColWidth: baseColWidth (default 8) plus cell padding, snapped to
/// the format's 1/256-char granularity (ECMA-376 §18.3.1.81).
export function paddedBaseColumnWidth(base: number | null | undefined): number {
  const chars = base ?? 8
  const mdw = getWorkbookMdw()
  return Math.trunc(((chars * mdw + 5) / mdw) * 256) / 256
}

const CJK_FAMILY_NAME =
  /[\u1100-\u11ff\u3000-\u303f\u3040-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/

const clampMdw = (mdw: number): number => Math.max(4, Math.min(30, mdw))

/// The face Excel derives the column-width MDW from. For scheme fonts the
/// sidecar substitutes the theme latin face into styles[0], but Excel lays
/// CJK workbooks out per the Normal font's author-locale resolution — the
/// literal cached <name val> (e.g. MS PGothic under theme latin Calibri) —
/// with the theme's minor <a:ea> face as the fallback when no name is
/// cached. Only trust a differing literal that names a face we know.
export function resolveNormalMdwFamily(file: WorkbookFile): string {
  const normal = file.styles?.[0]
  const themeResolved = normal?.fontFamily ?? 'Calibri'
  // ja vertical-text names prefix the base face with '@'.
  let literal = (file.normalFontName ?? '').replace(/^@/, '')
  if (literal === '' && normal?.fontScheme === 'minor') {
    literal = file.themeFonts?.minorEa ?? ''
  }
  if (literal === '' || literal === themeResolved) return themeResolved
  if (
    EXCEL_DIGIT_PER_PT[literal] !== undefined ||
    CJK_FAMILY_NAME.test(literal) ||
    fontAvailable(literal)
  ) {
    return literal
  }
  return themeResolved
}

/// Excel keeps a sheet's default row height in sync with the Normal font
/// unless sheetFormatPr/@customHeight fixes it: the stored value is a cache
/// that other writers leave stale (Excel Online 21.6 over Calibri 11) or
/// omit, and rows without ht then open at the font's own single-line pitch
/// (Univer's 24px is a UI default, not an Excel value). A stored default
/// below that pitch is kept: in every calibrated file it matched rows fitted
/// to smaller cell fonts, which Excel honors too. Normal faces without a
/// pitch table entry keep the stored value (or Excel's factory 15pt).
export function resolveDefaultRowHeightPt(
  file: WorkbookFile,
  sheet: Pick<WorkbookFile['sheets'][number], 'defaultRowHeight' | 'defaultRowHeightFixed'>,
): number {
  const declared = sheet.defaultRowHeight
  if (sheet.defaultRowHeightFixed && declared !== null) return declared
  const size = file.styles?.[0]?.fontSize ?? 11
  const pitchPx = excelRowPitchPx(resolveNormalMdwFamily(file), size, {
    fontBoundingBoxAscent: 0,
    fontBoundingBoxDescent: 0,
  })
  if (pitchPx === 0) return declared ?? 15
  const pitch = (pitchPx * 72) / 96
  // A stored default within one device pixel of the pitch is Excel's own
  // value for that font (13.5pt over MS PGothic 11); only stale, taller
  // caches are replaced.
  if (declared === null) return pitch
  return declared <= pitch + 0.75 ? declared : pitch
}

/// Excel's column-width unit is the Normal font's max digit width (MDW).
/// The hardcoded 7 only holds for Calibri 11; e.g. Verdana 10 workbooks use
/// MDW 8, and trusting 7 renders every column ~11% narrower than Excel,
/// wrapping text a line early. Known GDI digit widths win over canvas
/// measurement: alias-substituted faces (Aptos Narrow → Carlito, CJK names →
/// macOS faces) measure the substitute's digits, which is wrong in either
/// direction.
const MAC_EXCEL_MDW_8_AT_11 = new Set(['Calibri', 'Malgun Gothic', '맑은 고딕'])

export function measureNormalFontMdw(file: WorkbookFile): number {
  const size = file.styles?.[0]?.fontSize ?? 11
  const family = resolveNormalMdwFamily(file)
  // Mac Excel (the fidelity reference) lays Calibri 11 out at MDW 8, not the
  // Windows GDI 7: live probes and ref print geometry both fit
  // floor((w+16/256)*8) within 1pt across corpora (50.86ch→305pt,
  // 32.44ch→195pt, 13.71ch→82pt) while MDW 7
  // misses by 12%+, wrapping borderline text a line early. Malgun Gothic 11
  // (Korean Excel's default) prints the same way: a reference grid at
  // scale 64 gives 112/89/137/101/113 px for 14/11.25/17.125/12.625/14.125
  // ch — floor((w+16/256)*8) exactly, MDW 7 short by 12%.
  if (MAC_EXCEL_MDW_8_AT_11.has(family) && size === 11) return 8
  const perPt = EXCEL_DIGIT_PER_PT[family]
  if (perPt !== undefined) return clampMdw(Math.round(perPt * size))
  // CJK faces without a table entry: canvas would measure a macOS
  // substitute; every grounded legacy CJK face is em/2 → 8px at 11pt.
  if (CJK_FAMILY_NAME.test(family)) return clampMdw(Math.round((8 / 11) * size))
  if (typeof document === 'undefined') return 7
  try {
    const context = document.createElement('canvas').getContext('2d')
    if (!context) return 7
    // Quote the family: an unquoted leading digit or '@' silently no-ops
    // the whole ctx.font assignment and measures the 10px canvas default.
    context.font = `${(size * 96) / 72}px "${family.replace(/["\\]/g, '')}"`
    const width = context.measureText('0').width
    // Round with a 0.4 threshold: Arial 10 measures 7.42px and prints at
    // MDW 8 (plain round loses 12% of every column), while Arial 11 (8.16)
    // and Century Gothic 11 (8.13) print at 8 (ceil overshoots them 12% the
    // other way). Any threshold in [0.58, 0.84) fits all calibrated refs.
    return width > 0 ? clampMdw(Math.floor(width + 0.6)) : 7
  } catch {
    return 7
  }
}

export function createColumnData(
  sheet: WorkbookFile['sheets'][number],
  styles: WorkbookFile['styles'],
  // The snapshot grid is padded past the used range (MINIMUM_SHEET_COLUMN_COUNT);
  // a workbook-wide <col min="1" max="16384"> must keep painting the padding.
  columnCount: number,
): Record<number, Partial<IColumnData>> {
  const data: Record<number, Partial<IColumnData>> = {}
  for (const columnWidth of sheet.columnWidths) {
    const endColumn = Math.min(columnWidth.endColumn, columnCount - 1)
    // Outline-only <col> entries carry no width; leave the default width.
    const width = columnWidth.width
    const pixelWidth = width === undefined ? undefined : characterWidthToPixels(width)
    // <col style=>: the default style for cells without one of their own.
    // Cell beats row beats column (OOXML order) — row-over-column needs the
    // isRowStylePrecedeColumnStyle preset flag set in App.tsx.
    const style = columnWidth.styleIndex === undefined ? undefined : styles[columnWidth.styleIndex]
    for (let column = columnWidth.startColumn; column <= endColumn; column += 1) {
      // Merge overlapping <col> spans: a later width-only span must not erase
      // an earlier span's style (and vice versa).
      data[column] = {
        ...data[column],
        ...(pixelWidth !== undefined && ((width ?? 0) > 0 || !columnWidth.hidden)
          ? { w: pixelWidth, ...(columnWidth.fitted && { custom: { fitted: pixelWidth } }) }
          : {}),
        ...(columnWidth.hidden ? { hd: BooleanNumber.TRUE } : {}),
        ...(style ? { s: toUniverStyle(style) } : {}),
      }
    }
  }
  return data
}
