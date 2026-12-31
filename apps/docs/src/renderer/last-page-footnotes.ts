// SPDX-License-Identifier: Apache-2.0
import { GAP_BAND } from '@gladoffice/docs-core/editor/pagination-gaps'
import type { SectionInfo, SectionSettings } from '@gladoffice/docx-engine'
import {
  effectiveBottomPx,
  effectiveTopPx,
  verticalNotesBox,
  verticalNotePlacement,
  pageNumbers,
  sectionBidi,
  sectionColGeom,
  sectionFirstPages,
  type PageNoteItem,
  type PageSlice,
  type SectionHfHeights,
} from '@gladoffice/docs-core/pagination'
import { FOOTNOTE_SEPARATOR_H } from '@gladoffice/docs-core/line-metrics'
import { pageMargins } from '@gladoffice/docs-core/page-margins'
import { twipsToPx } from './units'

/** The last page's footnote area on the canvas (px of the unzoomed `.page-wrap`). */
export interface FootnoteArea {
  top: number
  left: number
  width: number
  /** of notes in vertical text */
  height?: number
  separator?: boolean
  items: PageNoteItem[]
}

/**
 * Word keeps footnotes inside the text area, at its bottom: the separator row and the
 * entries end at the bottom margin line. The other pages draw theirs in the page gap
 * (pagination-print-gaps.ts); the last page has no gap below it, so its area is placed
 * here, from the page's paper top (docs/spec/docs-word-fidelity.md, section 5).
 */
export function lastPageFootnoteArea(input: {
  items: PageNoteItem[]
  /** the last page's paper top */
  paperTop: number
  pageHeightPx: number
  /** effective bottom margin (a tall footer pushes it up) */
  marginBottomPx: number
  /** body column left edge and width */
  left: number
  width: number
}): FootnoteArea | null {
  const { items } = input
  if (items.length === 0) return null
  const height = items.reduce((sum, n) => sum + n.height, 0) + FOOTNOTE_SEPARATOR_H
  return {
    top: input.paperTop + input.pageHeightPx - input.marginBottomPx - height,
    left: input.left,
    width: input.width,
    items,
  }
}

/**
 * lastPageFootnoteArea from the pagination pass: the last slice's notes, its section's
 * bottom margin (first-page footer when the section starts there) and body column.
 * `paperTop`/`paperLeft` are the last page's paper origin in `.page-wrap` px.
 */
interface CanvasNotes {
  pageNotes: PageNoteItem[][]
  textEnds: number[]
  slices: PageSlice[]
  secList: SectionInfo[] | null
  section: SectionSettings
  hfHs: SectionHfHeights[] | null
  singleHfPx: SectionHfHeights
  mirrorMargins: boolean
  paperTop: number
  paperLeft: number
}
export function lastPageFootnoteAreaOf(input: CanvasNotes): FootnoteArea | null {
  const k = input.slices.length - 1
  const items = input.pageNotes[k] ?? []
  if (k < 0 || items.length === 0) return null
  const si = input.slices[k].section
  const set = input.secList?.[si]?.settings ?? input.section
  const hf = input.hfHs?.[si] ?? input.singleHfPx
  const footerPx = sectionFirstPages(input.slices)[k]
    ? (hf.firstFooterPx ?? hf.footerPx)
    : hf.footerPx
  const pageNo = input.secList ? pageNumbers(input.slices, input.secList)[k] : k + 1
  const left = input.paperLeft + twipsToPx(pageMargins(set, pageNo, input.mirrorMargins).left)
  const width = twipsToPx(set.pageWidth - set.marginLeft - set.marginRight)
  const { flow } = items[0]
  if (flow) {
    const thickness = items.reduce((sum, n) => sum + n.height, 0) + FOOTNOTE_SEPARATOR_H
    const top = input.paperTop + effectiveTopPx(set, hf.headerPx)
    const page = { left, top, fill: width }
    const from = verticalNotePlacement(thickness, input.textEnds[k], input.slices[k], width).top
    return { ...verticalNotesBox(flow, page, from, thickness), items }
  }
  return lastPageFootnoteArea({
    items,
    paperTop: input.paperTop,
    pageHeightPx: twipsToPx(set.pageHeight),
    marginBottomPx: effectiveBottomPx(set, footerPx),
    left,
    width,
  })
}

/** What of the endnotes, `top` down the flow, stands between `start` and `end` there: the slicer
 *  cut them at their lines, and this cuts them in the same places. */
export function endnoteRows(
  items: PageNoteItem[],
  top: number,
  slice: Pick<PageSlice, 'start' | 'end'>,
) {
  return items.flatMap((item, i) => {
    const height = (i === 0 ? FOOTNOTE_SEPARATOR_H : 0) + item.height
    const start = top
    top += height
    if (start >= slice.end - 0.5 || top <= slice.start + 0.5) return []
    const withSeparator = i === 0 && start >= slice.start - 0.5
    if (start >= slice.start - 0.5 && top <= slice.end + 0.5)
      return [{ item, top: start, height, withSeparator }]
    const fromPx = Math.max(0, slice.start - (top - item.height))
    const part = Math.min(top, slice.end) - Math.max(start, slice.start)
    return [
      {
        item: { ...item, fromPx, height: part - (withSeparator ? FOOTNOTE_SEPARATOR_H : 0) },
        top: Math.max(start, slice.start),
        height: part,
        withSeparator,
      },
    ]
  })
}

/** The parts of a page's endnotes by the column they stand in: `top` and `left` px into the page's
 *  text area, or below its first line on a page without columns. */
export function endnoteColumns(
  items: PageNoteItem[],
  start: number,
  slice: PageSlice,
  sections: SectionInfo[],
) {
  type Window = Pick<PageSlice, 'start' | 'end' | 'repeatHeader' | 'endnotesY'>
  const place = (window: Window, top = 0) => {
    const rows = endnoteRows(items, start, window)
    // their place in the flow is another one where a floating table moved or was cut
    const inFlow = (window.repeatHeader?.height ?? 0) + (rows[0]?.top ?? 0) - window.start
    return { rows, top: top + (window.endnotesY ?? inFlow) }
  }
  type Part = ReturnType<typeof place> & { left: number; width?: number }
  const parts: Part[] = slice.regions?.flatMap((region): Part[] => {
    const section = sections[region.section]
    if (!section) return region.columns.map((col) => ({ ...place(col, region.top), left: 0 }))
    const { cols, widths, gaps } = sectionColGeom(section)
    const fill = [...widths, ...gaps].reduce((sum, w) => sum + w, 0)
    let x = 0
    return region.columns.map((column, c) => {
      const width = cols > 1 ? widths[c] : fill
      const left = sectionBidi(section) ? fill - x - width : x
      x += width + (gaps[c] ?? 0)
      return { ...place(column, region.top), left, width }
    })
  }) ?? [{ ...place(slice), left: 0 }]
  return parts.filter(({ rows }) => rows.length > 0)
}

export function verticalEndnoteAreas(
  input: CanvasNotes,
  items: PageNoteItem[],
  start: number,
): FootnoteArea[] {
  const { slices, secList, mirrorMargins } = input
  const numbers = secList && pageNumbers(slices, secList)
  const first = sectionFirstPages(slices)
  return slices.flatMap((slice, k) => {
    if (slice.end <= start) return []
    const rows = endnoteRows(items, start, slice)
    if (!rows.length) return []
    const set = secList?.[slice.section]?.settings ?? input.section
    const hf = input.hfHs?.[slice.section] ?? input.singleHfPx
    const left =
      input.paperLeft + twipsToPx(pageMargins(set, numbers?.[k] ?? k + 1, mirrorMargins).left)
    const fill = twipsToPx(set.pageWidth - set.marginLeft - set.marginRight)
    const paper = input.paperTop - (slices.length - 1 - k) * (twipsToPx(set.pageHeight) + GAP_BAND)
    const top =
      paper + effectiveTopPx(set, first[k] ? (hf.firstHeaderPx ?? hf.headerPx) : hf.headerPx)
    const notes = input.pageNotes[k]
    const h = notes?.length ? notes.reduce((sum, n) => sum + n.height, FOOTNOTE_SEPARATOR_H) : 0
    const from =
      (slice.repeatHeader?.height ?? 0) +
      rows[0].top -
      slice.start +
      verticalNotePlacement(h, input.textEnds[k], slice, fill).endnoteShift
    const width = rows.reduce((sum, row) => sum + row.height, 0)
    return [
      {
        ...verticalNotesBox(items[0].flow!, { left, top, fill }, from, width),
        items: rows.map((row) => row.item),
        separator: rows[0].withSeparator,
      },
    ]
  })
}
