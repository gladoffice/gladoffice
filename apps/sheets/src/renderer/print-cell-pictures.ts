// SPDX-License-Identifier: Apache-2.0
// Pictures that are the content of a cell, on paper (docs/spec/editors/spreadsheet.md, Drawings
// in cells): in the table's own cells, so that they repeat with title rows and are cut as the
// cells are.
import { escapeMarkup } from '@gladoffice/platform/escape'
import { mediaDataUrl } from './media-data-url'
import { round } from './print-header-footer'
import type { PrintWorksheet } from './print-html'
import { finitePt, linesBetween, type ShownLines } from './print-lines'
import type { LazyWorkbookState } from './univer-state'
import { loadWorkbookVisuals, mayHaveCellPictures } from './visuals-loader'

export interface PrintCellPicture {
  readonly row: number
  readonly column: number
  /// a data: URL; null when its bytes cannot be read
  readonly url: string | null
}

/// The pictures the sheet's cells show now, with their bytes.
export async function readCellPictures(
  state: LazyWorkbookState | null,
  sheetId: string,
): Promise<PrintCellPicture[]> {
  if (!state || !mayHaveCellPictures(state)) return []
  const { cellImagesNow } = await loadWorkbookVisuals()
  const { sessionId } = state.file
  return Promise.all(
    cellImagesNow(state, sheetId).map(async ({ id, row, column, url }) => {
      if (url) return { row, column, url }
      try {
        const media = await window.desktopApi.readWorkbookMedia({ sessionId, visualId: id })
        return { row, column, url: await mediaDataUrl(media) }
      } catch (reason: unknown) {
        console.warn(`picture of a cell unavailable (${id})`, reason)
        return { row, column, url: null }
      }
    }),
  )
}

/// A row's height on paper, in pt: at least a line of small text.
export const rowHeightPt = (worksheet: PrintWorksheet, row: number) =>
  Math.max(finitePt(worksheet.getRowHeight(row), 20) * 0.75, 10)

/// The box of a cell's picture from the corner of the printed cell, in pt: the whole merge
/// without its hidden lines, so that a print area or a title row cuts it as the grid's edge does.
export function pictureBox(
  worksheet: PrintWorksheet,
  shown: ShownLines,
  printed: { row: number; column: number },
  cell: { row: number; column: number; endRow?: number; endColumn?: number },
) {
  const width = (from: number, to: number) =>
    linesBetween(from, to, shown.column)
      .map((column) => finitePt(worksheet.getColumnWidth(column), 64) * 0.75)
      .reduce((sum, size) => sum + size, 0)
  const height = (from: number, to: number) =>
    linesBetween(from, to, shown.row)
      .map((row) => rowHeightPt(worksheet, row))
      .reduce((sum, size) => sum + size, 0)
  return {
    left: -width(cell.column, printed.column - 1),
    top: -height(cell.row, printed.row - 1),
    width: width(cell.column, cell.endColumn ?? cell.column),
    height: height(cell.row, cell.endRow ?? cell.row),
  }
}

/// A picture in its cell as the grid shows it (.xlsx-cell-image in styles.css): in the middle,
/// smaller to fit but never larger than it is.
export function cellPictureHtml(url: string, box: ReturnType<typeof pictureBox>): string {
  const place = Object.entries(box).map(([side, size]) => `${side}:${round(size)}pt`)
  return (
    `<div style="position:absolute;${place.join(';')};display:flex;align-items:center;justify-content:center">` +
    `<img src="${escapeMarkup(url)}" alt="" style="max-width:100%;max-height:100%;object-fit:contain"></div>`
  )
}
