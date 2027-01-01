// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Clipboard plain-text interop. Univer's copy joins raw cell text with
 * tabs — booleans land as 1/0 and embedded newlines go out unquoted (as bare
 * \r), so Excel/Numbers/scripts mis-parse the paste. Wrap the clipboard
 * service's content generation and rebuild the plain slice with Excel's TSV
 * conventions: TRUE/FALSE for booleans, CSV-style quoting for fields carrying
 * tabs/newlines/quotes, newlines normalized to \n.
 */
import {
  CanceledError,
  CellModeEnum,
  CellValueType,
  Direction,
  IUniverInstanceService,
  extractPureTextFromCell,
  type ICellData,
  type IMutationInfo,
  type Nullable,
  type Worksheet,
} from '@univerjs/core'
import {
  IAutoFillService,
  type IMoveRangeMutationParams,
  type ISetRangeValuesMutationParams,
} from '@univerjs/sheets'
import { ISheetClipboardService } from '@univerjs/preset-sheets-core'

import { escapeMarkup } from '@gladoffice/platform/escape'
import { displayText } from '@gladoffice/sheets-core/display-text'
import { MOVE_RANGE_MUTATION, SET_RANGE_VALUES_MUTATION } from './app-constants'
import { t } from './i18n/locale'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { loadedWorkbookVisuals, mayHaveCellPictures } from './visuals-loader'

type ClipboardCell = ICellData & { displayV?: string }

/// A General number as the grid draws it, in the Region (Univer's numfmt interceptor leaves
/// General alone, so its displayV is the raw `1.5`): copied text is the displayed text
/// (spreadsheet.md, Region formats). A text the interceptor wrote stays.
export function shownCell<C extends ClipboardCell | null | undefined>(
  cell: C,
  pattern?: string,
): C {
  if (
    !cell ||
    typeof cell.v !== 'number' ||
    cell.t === CellValueType.BOOLEAN ||
    (pattern && pattern !== 'General') ||
    (cell.displayV !== undefined && cell.displayV !== String(cell.v))
  )
    return cell
  return { ...cell, displayV: displayText(cell.v, 'General', false) }
}

/// One TSV field: booleans as TRUE/FALSE, newlines normalized to \n, and
/// CSV-style quoting when the text carries tabs/newlines/quotes.
export function clipboardField(cell: ClipboardCell | null | undefined): string {
  if (!cell) return ''
  if (
    cell.t === CellValueType.BOOLEAN &&
    (cell.v === null || cell.v === undefined || cell.v === '')
  ) {
    return ''
  }
  const text =
    cell.t === CellValueType.BOOLEAN
      ? Number(cell.v) === 0
        ? 'FALSE'
        : 'TRUE'
      : (cell.displayV ??
        // extractPureTextFromCell strips \r line breaks — keep string values
        // verbatim so embedded newlines survive to be quoted below
        (typeof cell.v === 'string' ? cell.v : extractPureTextFromCell(cell)))
  // Only normalize line endings: trailing newlines are significant cell
  // content and must survive (quoted) instead of being stripped.
  const normalized = text.replace(/\r\n|\r/g, '\n')
  return /[\t\n"]/.test(normalized) ? `"${normalized.replace(/"/g, '""')}"` : normalized
}

/// The whole plain-text clipboard slice: fields per (row, column) of the
/// copied discrete range (absolute coordinates, filtered rows already gone).
export function plainTextFromCells(
  rows: readonly number[],
  columns: readonly number[],
  cellAt: (row: number, column: number) => ClipboardCell | null | undefined,
): string {
  return rows
    .map((row) => columns.map((column) => clipboardField(cellAt(row, column))).join('\t'))
    .join('\n')
}

export function installCellClipboard(
  runtime: UniverRuntime,
  stateRef: { readonly current: LazyWorkbookState | null },
  setMessage: (text: string) => void,
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const instanceService = injector.get(IUniverInstanceService)
  const clipboardService = injector.get(ISheetClipboardService)
  const pictures = (sheetId: string) => {
    const state = stateRef.current
    if (!state || !mayHaveCellPictures(state)) return []
    // until the visuals' code is in, the pictures stand where the file has them
    return (
      loadedWorkbookVisuals()?.cellImagesNow(state, sheetId) ??
      state.file.sheets.find((s) => s.id === sheetId)?.cellImages ??
      []
    )
  }
  const refuse = (images: readonly { row: number; column: number }[], changes: IMutationInfo[]) => {
    for (const { id, params } of changes) {
      const move = id === MOVE_RANGE_MUTATION
      if (!move && id !== SET_RANGE_VALUES_MUTATION) continue
      const { from, to } = params as IMoveRangeMutationParams
      const cellValue = move ? to.value : (params as ISetRangeValuesMutationParams).cellValue!
      const leaving = move && from.subUnitId === to.subUnitId ? from.value : {}
      for (const { row, column } of images) {
        const cell = cellValue[row]?.[column]
        if (move ? cell === undefined : !cell || !('v' in cell)) continue
        // a picture that is itself cut goes along
        if (leaving[row]?.[column] !== undefined) continue
        setMessage(t('appCellPicturesNoMove'))
        return true
      }
    }
    return false
  }
  const original = clipboardService.generateCopyContent.bind(clipboardService)
  clipboardService.generateCopyContent = (workbookId, worksheetId, range, options) => {
    const content = original(workbookId, worksheetId, range, options)
    // Special copies (formula-only) keep Univer's plain text.
    if (!content || (options?.copyHookType && options.copyHookType !== 'default-copy')) {
      return content
    }
    const { rows, cols } = content.discreteRange
    if (options?.copyType === 'COPY') {
      for (const { row, column } of pictures(worksheetId)) {
        const cell = content.matrixFragment.getValue(rows.indexOf(row), cols.indexOf(column))
        if (cell) cell.custom = { cellPicture: true }
      }
    }
    try {
      const workbook = instanceService.getUniverSheetInstance(workbookId)
      const worksheet = workbook?.getSheetBySheetId(worksheetId)
      if (!workbook || !worksheet) return content
      const styles = workbook.getStyles()
      const bounds = {
        startRow: Math.min(...rows),
        endRow: Math.max(...rows),
        startColumn: Math.min(...cols),
        endColumn: Math.max(...cols),
      }
      const matrix = worksheet.getMatrixWithMergedCells(
        bounds.startRow,
        bounds.startColumn,
        bounds.endRow,
        bounds.endColumn,
        CellModeEnum.Both,
      )
      const plain = plainTextFromCells(rows, cols, (row, column) => {
        const cell = matrix.getValue(row, column) ?? null
        return shownCell(cell, styles.getStyleByCell(cell ?? undefined)?.n?.pattern)
      })
      return { ...content, plain }
    } catch {
      return content
    }
  }
  const fill = injector
    .get(IAutoFillService)
    .getAllHooks()
    .find((h) => h.id === 'default')!
  const apply = fill.onFillData!
  fill.onFillData = (location, direction, type) => {
    const changes = apply(location, direction, type)
    const { source, target, subUnitId } = location
    const images = pictures(subUnitId)
    if (!images.length) return changes
    const backward = direction === Direction.UP || direction === Direction.LEFT
    const targets = (from: number[], to: number[], at: number) => {
      if (!from.includes(at)) return []
      const offset = backward ? from.length - (to.length % from.length) : 0
      return to.filter((_, i) => from[(i + offset) % from.length] === at)
    }
    let skipped = false
    // Univer clears the target before writing the fill, with a separate undo for each.
    const writes = [...changes.redos, ...changes.undos].filter(
      (m) => m.id === SET_RANGE_VALUES_MUTATION,
    )
    for (const { row, column } of images) {
      for (const r of targets(source.rows, target.rows, row)) {
        for (const c of targets(source.cols, target.cols, column)) {
          for (const { params } of writes)
            delete (params as ISetRangeValuesMutationParams).cellValue![r]![c]
          skipped = true
        }
      }
    }
    if (refuse(images, changes.redos)) throw new CanceledError()
    if (skipped) setMessage(t('appCellPicturesNoCopy'))
    return changes
  }
  const gate = {
    id: 'gladoffice-cell-pictures',
    refusePaste: (sheetId: string, changes: IMutationInfo[]) => refuse(pictures(sheetId), changes),
  }
  let copied: Nullable<Worksheet>
  const hook = clipboardService.addClipboardHook({
    ...gate,
    onBeforeCopy(workbookId, sheetId) {
      copied = instanceService.getUniverSheetInstance(workbookId)?.getSheetBySheetId(sheetId)
    },
    // another workbook would read such a text as a formula, a number or a date (region-paste.ts)
    onCopyCellStyle(row, col) {
      const { v, t: type } = copied?.getCellRaw(row, col) ?? {}
      if (typeof v !== 'string' || type === CellValueType.NUMBER || type === CellValueType.BOOLEAN)
        return null
      if (!/^\s*=|\d|^(true|false)$/i.test(v)) return null
      return { 'data-sheets-value': escapeMarkup(JSON.stringify({ 1: 2, 2: v })) }
    },
    priority: -1, // before Univer clears the cells, after it tiles the copy
    onPasteCells(from, _to, data) {
      let skipped = false
      if (from)
        data.forValue((row, col, cell) => {
          if (cell.custom?.cellPicture) {
            data.deleteValue(row, col)
            skipped = true
          }
        })
      if (skipped) setMessage(t('appCellPicturesNoCopy'))
      return { redos: [], undos: [] }
    },
  })
  return {
    dispose: () => {
      fill.onFillData = apply
      hook.dispose()
      clipboardService.generateCopyContent = original
    },
  }
}
