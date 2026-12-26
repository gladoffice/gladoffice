// SPDX-License-Identifier: Apache-2.0
import type { SectionInfo, SectionSettings } from '@gladoffice/docx-engine'
import {
  effectiveBottomPx,
  effectiveTopPx,
  verticalNotesBox,
  verticalNotePlacement,
  pageNumbers,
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
export function lastPageFootnoteAreaOf(input: {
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
}): FootnoteArea | null {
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
