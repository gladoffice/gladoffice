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
  CellModeEnum,
  CellValueType,
  IUniverInstanceService,
  extractPureTextFromCell,
  type ICellData,
} from '@univerjs/core'
import { ISheetClipboardService } from '@univerjs/preset-sheets-core'

import { displayText } from '@gladoffice/sheets-core/display-text'
import { t } from './i18n/locale'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { loadedWorkbookVisuals, loadWorkbookVisuals } from './visuals-loader'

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
  const copy = clipboardService.copy.bind(clipboardService)
  clipboardService.copy = async (options) => {
    if (!loadedWorkbookVisuals() && stateRef.current?.file.sheets.some((s) => s.cellImages.length))
      await loadWorkbookVisuals()
    return copy(options)
  }
  const original = clipboardService.generateCopyContent.bind(clipboardService)
  clipboardService.generateCopyContent = (workbookId, worksheetId, range, options) => {
    const content = original(workbookId, worksheetId, range, options)
    // Special copies (formula-only) keep Univer's plain text.
    if (!content || (options?.copyHookType && options.copyHookType !== 'default-copy')) {
      return content
    }
    const state = stateRef.current
    const visuals = loadedWorkbookVisuals()
    const { rows, cols } = content.discreteRange
    if (options?.copyType === 'COPY' && state && visuals) {
      for (const { row, column } of visuals.cellImagesNow(state, worksheetId)) {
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
  const hook = clipboardService.addClipboardHook({
    id: 'gladoffice-cell-pictures',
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
      hook.dispose()
      clipboardService.copy = copy
      clipboardService.generateCopyContent = original
    },
  }
}
