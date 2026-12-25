// SPDX-License-Identifier: Apache-2.0
// The tables directly inside a table: where they stand in its XML, and what settling makes of them.
import { xmlSegments } from '../generate'
import type { RevisionXmlMode } from '../revision-xml'
import { settleInBody } from './changes-outside'

/** the tables directly inside what is open at `from`; one in a text box is the box's */
export function nestedSegments(xml: string, from: number) {
  const boxes = xmlSegments(xml, 'w:txbxContent', from, xml.length)
  return xmlSegments(xml, 'w:tbl', from, xml.length).filter(
    ({ start, end }) => !boxes.some((box) => box.start < start && end < box.end),
  )
}

/** their bytes, in order */
export const nestedTableXmls = (xml: string): string[] =>
  inTable(xml).map(({ start, end }) => xml.slice(start, end))
const inTable = (xml: string) => nestedSegments(xml, xml.indexOf('<w:tbl') + '<w:tbl'.length)

const NAME = / glad="(\d+) (\d+) (\d+)"/
/** a cell the reader folds into the one before it */
const FOLDED = /^<w:tc(?: [^>]*)?>\s*<w:tcPr>(?:(?!<\/w:tcPr>)[^])*<w:hMerge(?! w:val="restart")/

const cellsOf = (table: string) =>
  xmlSegments(table, 'w:tc', '<w:tbl'.length, table.length).filter(
    ({ start, end }) => !FOLDED.test(table.slice(start, end)),
  )

/**
 * The nested tables of a table once it is settled, in order: which one each was, which of its cells
 * each cell was, and how many those were. Each cell is named before, and the engine's own settling
 * carries the names, so nothing here says what goes or moves (Shift cells down moves some).
 * Without a `mode` nothing is settled and each is what it was.
 */
export function settledNested(tableXml: string, mode: RevisionXmlMode | null) {
  // last first, so that the places before stay right
  const named = inTable(tableXml).reduceRight((whole, table, t) => {
    const cells = cellsOf(tableXml.slice(table.start, table.end))
    return cells.reduceRight((xml, { start }, c) => {
      const at = table.start + start + '<w:tc'.length
      return `${xml.slice(0, at)} glad="${t} ${c} ${cells.length}"${xml.slice(at)}`
    }, whole)
  }, tableXml)
  return nestedTableXmls(mode ? settleInBody(named, mode) : named).map((table) => {
    const names = cellsOf(table).map(({ start, end }) => NAME.exec(table.slice(start, end)))
    const [first] = names
    return {
      was: Number(first?.[1]),
      cells: names.map((m) => Number(m?.[2])),
      of: Number(first?.[3]),
    }
  })
}
