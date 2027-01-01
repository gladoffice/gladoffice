// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Copy materializes its selection first. On streamed workbooks the
 * clipboard serializes whatever the lazy loader has put in the cell matrix:
 * rows the viewport never passed lose their text constants entirely and
 * numbers lose their number format. Loading the selection into the lazy
 * window before Univer's copy runs makes one-shot big-range copies match
 * what the screen would show.
 *
 * Past the full-load budget the selection cannot be made resident at all:
 * the plain-text slice is built straight from the sidecar payload instead
 * (values as displayed, no styles) so the clipboard never carries blanks
 * for cells the file has.
 */
import { lazySheetScreenExtent } from './file-cells'
import { CellValueType } from '@univerjs/core'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { IClipboardInterfaceService } from '@univerjs/ui'

import { displayText } from '@gladoffice/sheets-core/display-text'
import { formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { FULL_LOAD_MAX_CELLS } from './app-constants'
import { clipboardField } from './clipboard-tsv'
import { getLang, t } from './i18n/locale'
import { formatNumber } from './i18n/numbers'
import { ensureLazyRangeLoaded, readCopySourceDirect, type RawCopyCell } from './univer-sync'
import { lazySheetMeta, type LazyWorkbookState, type UniverRuntime } from './univer-state'

/// A selection this size loads as one resident window (the same budget the
/// full-load offer uses); Univer then copies styles and all.
const COPY_MATERIALIZE_MAX_CELLS = FULL_LOAD_MAX_CELLS

type CopyOutcome = 'grid' | 'done' | 'refused'

/// TSV text for a directly read cell: a number as the grid shows it, in the Region
/// (spreadsheet.md, Region formats: copied text is the displayed text); rich text
/// collapsed to its plain run text upstream.
function directCopyField(cell: RawCopyCell | undefined, date1904: boolean): string {
  if (!cell || cell.v === null || cell.v === undefined) return ''
  if (typeof cell.v === 'number' && cell.t !== CellValueType.BOOLEAN) {
    const pattern = (cell.s as { n?: { pattern?: string } } | null)?.n?.pattern
    return clipboardField({ v: displayText(cell.v, pattern, date1904), t: CellValueType.STRING })
  }
  return clipboardField({
    v: cell.v,
    t: cell.t === CellValueType.BOOLEAN ? CellValueType.BOOLEAN : undefined,
  })
}

function directCopyPlainText(rows: readonly (readonly RawCopyCell[])[], date1904: boolean): string {
  return rows.map((row) => row.map((cell) => directCopyField(cell, date1904)).join('\t')).join('\n')
}

async function materializeSelection(
  runtime: UniverRuntime,
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
  kind: 'copy' | 'cut',
): Promise<CopyOutcome> {
  const state = lazyWorkbookRef.current
  if (!state || state.formulaMode) return 'grid'
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  const selection = workbook?.getActiveRange()
  if (!workbook || !worksheet || !selection) return 'grid'
  const sheetMeta = lazySheetMeta(state, worksheet.getSheetId())
  if (!sheetMeta) return 'grid'
  // Selection coordinates are screen-space, so the clamp must be the screen
  // extent (file extent shifted by this session's structural ops), not the
  // file extent: after insert/delete ops a file-space clamp cuts off or
  // overshoots the last rows/columns (cf. applyRangeInLoadedChunks in
  // univer-sync.ts, which documents the same rule).
  const extent = lazySheetScreenExtent(state, worksheet.getSheetId()) ?? {
    rows: sheetMeta.rowCount,
    columns: sheetMeta.columnCount,
  }
  const range = {
    startRow: selection.getRow(),
    startColumn: selection.getColumn(),
    endRow: Math.min(selection.getRow() + selection.getHeight() - 1, extent.rows - 1),
    endColumn: Math.min(selection.getColumn() + selection.getWidth() - 1, extent.columns - 1),
  }
  // A selection wholly past the extent (stale anchor after deletes) inverts
  // the range: nothing to load, and downstream math must not see it.
  if (range.endRow < range.startRow || range.endColumn < range.startColumn) return 'grid'
  const loaded = state.loadedRanges.get(worksheet.getSheetId())
  if (
    loaded &&
    range.startRow >= loaded.startRow &&
    range.endRow <= loaded.endRow &&
    range.startColumn >= loaded.startColumn &&
    range.endColumn <= loaded.endColumn
  ) {
    return 'grid'
  }
  const cells = (range.endRow - range.startRow + 1) * (range.endColumn - range.startColumn + 1)
  const rangeText = `${formatAddress(range.startRow, range.startColumn)}:${formatAddress(range.endRow, range.endColumn)}`
  if (cells > COPY_MATERIALIZE_MAX_CELLS) {
    // A cut past the resident budget would clear cells the clipboard never
    // received; only copy has the values-only path.
    if (kind === 'cut') {
      setMessage(t('appRangeTooManyCells', { range: rangeText, max: COPY_MATERIALIZE_MAX_CELLS }))
      return 'refused'
    }
    setMessage(t('appCopyLoadingRange', { range: rangeText }))
    const source = await readCopySourceDirect(
      lazyWorkbookRef,
      worksheet.getSheetId(),
      range,
      setMessage,
    )
    if (!source || lazyWorkbookRef.current !== state) {
      setMessage(t('appRangeTooManyCells', { range: rangeText, max: COPY_MATERIALIZE_MAX_CELLS }))
      return 'refused'
    }
    try {
      await navigator.clipboard.writeText(directCopyPlainText(source, state.file.date1904 === true))
    } catch {
      setMessage(t('appRangeTooManyCells', { range: rangeText, max: COPY_MATERIALIZE_MAX_CELLS }))
      return 'refused'
    }
    setMessage(
      t('appCopyValuesOnly', {
        range: rangeText,
        cells: formatNumber(cells, getLang()),
        max: formatNumber(COPY_MATERIALIZE_MAX_CELLS, getLang()),
      }),
    )
    return 'done'
  }
  if (cells > 20_000) setMessage(t('appCopyLoadingRange', { range: rangeText }))
  try {
    await ensureLazyRangeLoaded(runtime, lazyWorkbookRef, worksheet, range, setMessage)
  } catch {
    // Copy still runs on whatever is materialized; same as before the fix.
  }
  return 'grid'
}

export function installCopyMaterialize(
  runtime: UniverRuntime,
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const clipboardService = injector.get(ISheetClipboardService)
  const systemClipboard = injector.get(IClipboardInterfaceService)
  const { copy, cut, legacyPaste } = clipboardService
  const { read } = systemClipboard
  // the copy under way, with its id; Ctrl+V brings what the clipboard held before it
  let writing: Promise<string | null> | undefined
  const lastId = () => clipboardService.copyContentCache().getLastCopyId()
  const write = (kind: 'copy' | 'cut', run: () => Promise<boolean>) => {
    const before = lastId()
    const done = materializeSelection(runtime, lazyWorkbookRef, setMessage, kind).then((outcome) =>
      outcome === 'grid' ? run() : outcome === 'done',
    )
    const id = done
      .then((ok) => (ok && lastId() !== before ? lastId() : null))
      .catch(() => null)
      .finally(() => {
        if (writing === id) writing = undefined
      })
    writing = id
    return done
  }
  clipboardService.copy = (...args) => write('copy', () => copy.apply(clipboardService, args))
  clipboardService.cut = () => write('cut', () => cut.call(clipboardService))
  clipboardService.legacyPaste = async (...args) => {
    const id = writing && (await writing)
    return id ? clipboardService.pasteByCopyId(id) : legacyPaste.apply(clipboardService, args)
  }
  systemClipboard.read = async () => {
    // Safari reads only inside the click itself, so nothing is awaited without a copy
    if (writing) await writing
    return read.call(systemClipboard)
  }
  return {
    dispose() {
      Object.assign(clipboardService, { copy, cut, legacyPaste })
      systemClipboard.read = read
    },
  }
}
