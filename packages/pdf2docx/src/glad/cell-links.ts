// SPDX-License-Identifier: Apache-2.0
import type { TextBlock } from '../ir'
import { cellRef, escapeXml, type SheetSpec } from '../rebuild-xlsx/workbook'

const OFFICE = 'http://schemas.openxmlformats.org'
/** Excel calls a file with a longer address damaged */
const MAX_ADDRESS = 2079

/** The places the text of a cell links to. */
export const linksOf = (blocks: TextBlock[]): string[] => [
  ...new Set(blocks.flatMap((b) => b.lines.flatMap((l) => l.spans.flatMap((s) => s.href ?? [])))),
]

/** Gives a sheet the first link of each cell; the note says how many links stay out. */
export function addLinks(sheet: SheetSpec, sheetOfPage: (page: number) => string | undefined) {
  let [xml, rels, out] = ['', '', 0]
  for (const [i, { row, col, links = [] }] of sheet.cells.entries()) {
    const href = links[0] ?? ''
    const page = /^#_pdfpage(\d+)$/.exec(href)
    const place = page && sheetOfPage(Number(page[1]))
    const site = href && !page && href.length <= MAX_ADDRESS
    out += links.length - (place || site ? 1 : 0)
    if (place) xml += `<hyperlink ref="${cellRef(row, col)}" location="'${place}'!A1"/>`
    if (!site) continue
    xml += `<hyperlink ref="${cellRef(row, col)}" r:id="rId${i}"/>`
    rels += `<Relationship Id="rId${i}" Type="${OFFICE}/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(href)}" TargetMode="External"/>`
  }
  if (xml) sheet.linksXml = `<hyperlinks>${xml}</hyperlinks>`
  if (rels)
    sheet.relsXml = `<Relationships xmlns="${OFFICE}/package/2006/relationships">${rels}</Relationships>`
  const why = `Excel holds one in a cell, of ${MAX_ADDRESS} characters at most`
  return out ? [`${sheet.name}: ${out} link(s) left out: ${why}`] : []
}
