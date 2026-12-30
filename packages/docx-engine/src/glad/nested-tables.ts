// SPDX-License-Identifier: Apache-2.0
// The tables directly inside a table: where they stand in its XML, and what settling makes of them.
import { splitXmlChildren, xmlSegments } from '../generate'
import { sdtRanges } from '../parse-sdt'
import type { RevisionXmlMode } from '../revision-xml'
import { settleInBody } from './changes-outside'

/** the tables directly inside what is open at `from`; one in a text box is the box's, and one
 * without cells is not read */
export function nestedSegments(xml: string, from: number) {
  const boxes = xmlSegments(xml, 'w:txbxContent', from, xml.length)
  const tables = xmlSegments(xml, 'w:tbl', from, xml.length).filter(
    ({ start, end }) =>
      !boxes.some((box) => box.start < start && end < box.end) &&
      /<w:tc[\s>]/.test(xml.slice(start, end)),
  )
  const controls = sdtRanges(xml).reverse()
  return tables.map(({ start, end }) => {
    for (const { openStart, openEnd, closeStart, closeEnd } of controls) {
      if (openEnd > start || closeStart < end) continue
      if (xml.slice(openEnd, start).trim() || xml.slice(end, closeStart).trim()) continue
      start = openStart
      end = closeEnd
    }
    return { start, end }
  })
}
const inTable = (xml: string) => nestedSegments(xml, xml.indexOf('<w:tbl') + '<w:tbl'.length)

/** their bytes, in order, including a control that taking out the table would empty */
export const nestedTableXmls = (xml: string) =>
  inTable(xml).map(({ start, end }) => xml.slice(start, end))

const TABLE = /<glad:tbl n="(\d+)"\/>/
/**
 * The cell after an `edit` of what stands beside its nested tables, which goes round them. Null
 * where one would be lost, or not stand after as many paragraphs as `anchors` says.
 */
export function besideNested(
  tcXml: string,
  edit: (bare: string) => string | null,
  anchors?: readonly number[],
): string | null {
  const tables = nestedSegments(tcXml, tcXml.indexOf('>') + 1)
  if (!tables.length) return null
  const bare = tables.reduceRight(
    (xml, { start, end }, n) => `${xml.slice(0, start)}<glad:tbl n="${n}"/>${xml.slice(end)}`,
    tcXml,
  )
  // text and the number of a table, in turn
  const parts = edit(bare)?.split(TABLE)
  if (parts?.length !== tables.length * 2 + 1) return null
  let before = ''
  const isInPlace = tables.every((_, n) => {
    before += parts[n * 2]!
    const count = xmlSegments(before, 'w:p', 0, before.length).length
    return parts[n * 2 + 1] === String(n) && (!anchors || anchors[n] === count)
  })
  if (!isInPlace) return null
  const tail = parts.at(-1)!
  // Word asks for a paragraph after the last table
  if (!/<w:p[\s/>]/.test(tail)) parts[parts.length - 1] = tail.replace(/<\/w:tc>$/, '<w:p/></w:tc>')
  return parts
    .map((part, i) => (i % 2 ? tcXml.slice(tables[+part]!.start, tables[+part]!.end) : part))
    .join('')
}

/** what a cell holds with `tables` put in, each after so many (`at`) of its paragraphs and tables,
 *  and after the controls that end there */
export function withTables(content: string, tables: readonly { at: number; xml: string }[]) {
  const held = nestedSegments(content, 0)
  const paragraphs = xmlSegments(content, 'w:p', 0, content.length)
  const items = [
    ...held,
    ...paragraphs.filter((p) => !held.some(({ start, end }) => start < p.start && p.end < end)),
  ].sort((a, b) => a.start - b.start)
  const out = tables.reduceRight((xml, table) => {
    let at = items[table.at - 1]?.end ?? 0
    if (at) at += /^(?:\s*<\/w:sdtContent>\s*<\/w:sdt>)*/.exec(content.slice(at))![0].length
    return xml.slice(0, at) + table.xml + xml.slice(at)
  }, content)
  return out.endsWith('</w:tbl>') ? `${out}<w:p/>` : out
}

/** the ends in `xml` of a bookmark, comment or permission whose other end stands outside it */
export function strayEnds(xml: string): string {
  const ends = [...xml.matchAll(/<w:(bookmark|commentRange|perm)(?:Start|End)\b[^>]*\/>/g)].map(
    ([tag, kind]) => ({ tag, of: `${kind} ${/ w:id="([^"]*)"/.exec(tag)?.[1]}` }),
  )
  return ends
    .filter(({ of }) => ends.filter((end) => end.of === of).length === 1)
    .map(({ tag }) => tag)
    .join('')
}

const NAME = / glad="(\d+) (\d+) (\d+)"/
/** a cell the reader folds into the one before it */
const FOLDED = /^<w:tc(?: [^>]*)?>\s*<w:tcPr>(?:(?!<\/w:tcPr>)[^])*<w:hMerge(?! w:val="restart")/

/** the cells of a table or a row, as the reader counts them */
export const cellsOf = (table: string, from = 0, to = table.length) =>
  xmlSegments(table, 'w:tc', from, to).filter(
    ({ start, end }, i) => !i || !FOLDED.test(table.slice(start, end)),
  )

/** per row, what each of its cells holds after its properties; a row without cells is not read */
export const tableCellContents = (table: string): string[][] =>
  xmlSegments(table, 'w:tr', 0, table.length)
    .map(({ start, end }) => {
      const row = table.slice(start, end)
      return cellsOf(row).map((cell) => {
        const inner = row.slice(row.indexOf('>', cell.start) + 1, cell.end - '</w:tc>'.length)
        const [first] = splitXmlChildren(inner)
        return first?.name === 'w:tcPr'
          ? inner.slice(inner.indexOf(first.xml) + first.xml.length)
          : inner
      })
    })
    .filter((cells) => cells.length > 0)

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
