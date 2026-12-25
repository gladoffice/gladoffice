// SPDX-License-Identifier: Apache-2.0
// Rows of a table, read and written from its model.
import { xmlSegments } from '../generate'
import type { TableCondFormat, TableModel, TableStyleDisplay } from '../types'
import { markerXml, type BlockRevisionMark } from './block-revision-xml'
import { firstElement } from './values'

/**
 * a table style for a row of this height: a row with its own w:trHeight takes no band
 * border, as its height already holds the rule in Word (docs-word-fidelity.md, Tables)
 */
export function bandsInRow(style: TableStyleDisplay, height: number | null | undefined) {
  if (height == null) return style
  const plain = (band?: TableCondFormat) => band && { ...band, borders: undefined }
  return { ...style, band1Horz: plain(style.band1Horz), band2Horz: plain(style.band2Horz) }
}

/** the original bytes of the rows an edit left alone (`TableModel.keepRows`), by row index */
export function keptRows(model: TableModel, originalTableXml?: string): (string | undefined)[] {
  if (!originalTableXml || !model.keepRows?.some((k) => k !== null)) return []
  const rows = xmlSegments(originalTableXml, 'w:tr', 0, originalTableXml.length)
  return model.keepRows.map((k) => {
    const seg = k === null ? undefined : rows[k]
    return seg && originalTableXml.slice(seg.start, seg.end)
  })
}

/** `xml`, the table `original` written again, with the bookmark ends that stood between its rows and
 * cells, by the same row; `settleMarkers` settles those whose other end went */
export function withBookmarksBetween(
  xml: string,
  original: string,
  keepRows: TableModel['keepRows'] = [],
): string {
  const rows = xmlSegments(xml, 'w:tr', 0, xml.length)
  const after = [rows[0]?.start ?? 0, ...rows.map(({ end }) => end)]
  const puts: { at: number; tag: string }[] = []
  let [count, depth, isInRow] = [0, 0, false]
  for (const [tag, close, name] of original.matchAll(
    /<(\/?)w:(tr|tc)(?=[\s>])|<w:bookmark(?:Start|End)\b[^>]*?\/>/g,
  ))
    if (name === 'tc') depth += close ? -1 : 1
    else if (name && !depth) [count, isInRow] = [count + +!!close, !close]
    else if (!name && !depth && !xml.includes(tag)) {
      // rows before it: an end between the cells of a row goes after that row
      const n = count + +(isInRow && tag.startsWith('<w:bookmarkEnd'))
      const near = keepRows.reduce<number>((at, k, i) => (k !== null && k < n ? i : at), -1)
      const moved = near < 0 ? n : n + near - keepRows[near]!
      puts.push({ at: after[Math.min(moved, rows.length)]!, tag })
    }
  return puts.reduceRight((out, { at, tag }) => out.slice(0, at) + tag + out.slice(at), xml)
}

/** the tracked marks of a row that has no `rawTrPrs`: one of a nested table that is generated */
export const rowMarks = (mark: BlockRevisionMark | null | undefined): string =>
  mark ? rowMarks(mark.over) + markerXml(mark) : ''

/** a table whose last row went with a settled revision goes too: Word reports one without rows */
export const withoutEmptiedTables = (xml: string): string =>
  xml.replace(/<w:tbl>(?:(?!<w:tr[\s>]|<w:tbl>)[\s\S])*?<\/w:tbl>/g, '')

/** a row's w:trPrChange: it holds an older w:trPr, which an edit of the row must not land in */
export const trPrChangeOf = (trPr: string) => firstElement(trPr, 'w:trPrChange')

/**
 * a row with fewer cells than the widest one ends early, as in Word: the missing end is grid
 * space like w:gridAfter, not a cell to add
 */
export function fillShortRows(rows: TableModel['rows']): void {
  const spans = rows.map((cells) => cells.reduce((sum, c) => sum + (c.colSpan ?? 1), 0))
  const widest = Math.max(...spans)
  rows.forEach((cells, i) => {
    const missing = widest - spans[i]!
    if (missing > 0)
      cells.push({ paras: [], gridGap: true, ...(missing > 1 ? { colSpan: missing } : {}) })
  })
}
