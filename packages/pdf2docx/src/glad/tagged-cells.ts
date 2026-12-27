// SPDX-License-Identifier: Apache-2.0
import type { PdfiumModule } from '../extract/pdfium'
import type { PdfChar } from '../ir'
import type { UnitRow } from '../analyze/units'
import { rectUnionAll } from '../geometry'

// Excel puts each cell's marked content under a paragraph inside the TD.
export function tagColumns(m: PdfiumModule, tree: number, columns: Map<number, number>) {
  const buf = m._malloc(6)
  const visit = (element: number, index: number, column?: number) => {
    if (!element) return
    const size = m._FPDF_StructElement_GetType(element, buf, 6)
    if (size === 6) {
      const type = new TextDecoder('utf-16le').decode(m.HEAPU8.subarray(buf, buf + 4))
      if (type === 'TD' || type === 'TH') column = index
    }
    for (let i = 0; i < m._FPDF_StructElement_CountChildren(element); i++) {
      const child = m._FPDF_StructElement_GetChildAtIndex(element, i)
      if (child) visit(child, i, column)
      else if (column !== undefined) {
        const id = m._FPDF_StructElement_GetChildMarkedContentID(element, i)
        if (id >= 0) columns.set(id, column)
      }
    }
  }
  for (let i = 0; i < m._FPDF_StructTree_CountChildren(tree); i++)
    visit(m._FPDF_StructTree_GetChildAtIndex(tree, i), i)
  m._free(buf)
}

// A header can bridge the body's gutters. Keep the detected rows and use the
// authored cells only where the tags account for the whole grid.
export function taggedCells(rows: UnitRow[]) {
  const cells: PdfChar[][][] = []
  for (const row of rows) {
    const line: PdfChar[][] = []
    for (const unit of row.units) {
      for (const ch of unit.chars) {
        if (ch.tableColumn === undefined) {
          if (!ch.isGenerated) return
          line.at(-1)?.push(ch)
        } else {
          if (ch.tableColumn > line.length || ch.tableColumn < line.length - 1) return
          ;(line[ch.tableColumn] ??= []).push(ch)
        }
      }
    }
    if (cells.length && line.length !== cells[0]!.length) return
    cells.push(line)
  }
  const columns = cells[0]!.map((_, i) => {
    const box = rectUnionAll(cells.flatMap((row) => row[i]!.map((ch) => ch.box)))
    return { lo: box.x0, hi: box.x1 }
  })
  return { cells, columns }
}
