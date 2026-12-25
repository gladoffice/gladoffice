// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { BlockBox, LineBox } from '../pagination-types'

/**
 * Per-line footnote reservations: bandH[li] = note heights charged with line li
 * (the page holding a reference line hosts its note, like Word). Bands whose
 * markers were not resolved ride the last line. Null when the block has none.
 */
export function noteBandHeights(block: BlockBox, lineBoxes: LineBox[]): Float64Array | null {
  const fnExtra = block.footnoteExtraPx ?? 0
  if (fnExtra <= 0) return null
  const bands =
    block.noteBands && block.noteBands.length > 0
      ? block.noteBands
      : [{ offset: Infinity, height: fnExtra }]
  const bandH = new Float64Array(lineBoxes.length)
  for (const band of bands) {
    let li = lineBoxes.length - 1
    for (let k = 1; k < lineBoxes.length; k++) {
      if (band.offset < lineBoxes[k].offsetInBlock) {
        li = k - 1
        break
      }
    }
    bandH[li] += band.height
  }
  return bandH
}

/** Whether one of its lines or rows needs more with its notes than an empty page has. */
export function noteRunsOn(block: BlockBox, pagePx: number): boolean {
  if (block.tableRows) return block.tableRows.some((r) => r.height + (r.notesPx ?? 0) > pagePx)
  const lines = block.lineBoxes ?? []
  if (lines.length === 0) return block.height > pagePx
  const notes = noteBandHeights(block, lines)
  return lines.some((line, i) => line.height + (notes?.[i] ?? 0) > pagePx)
}

/**
 * Place a paragraph block (with widowControl).
 * With lineBoxes = null, degrades to F1 block-level placement.
 */
/** a paragraph as placed in one column: its height and line boxes at that column's width */
export type ParaView = { block: BlockBox; lineBoxes: LineBox[] | null }

export function _placeParaBlock(
  block: BlockBox,
  lineBoxes: LineBox[] | null,
  widowOn: boolean,
  spaceBeforePx: number,
  spaceAfterPx: number,
  contentH: number,
  fits: (h: number) => boolean,
  place: (h: number) => void,
  pageEmpty: () => boolean,
  newPage: (y: number, section: number) => void,
  curSection: number,
  multiCol = false,
  forcePage?: (y: number, section: number) => void,
  viewAt?: () => ParaView,
  forceCol?: (y: number, section: number) => void,
) {
  if (
    (block.innerBreaks?.length || block.innerColBreaks?.length) &&
    forcePage &&
    _placeBrokenPara(
      block,
      lineBoxes,
      widowOn,
      spaceBeforePx,
      spaceAfterPx,
      contentH,
      fits,
      place,
      pageEmpty,
      newPage,
      curSection,
      multiCol,
      forcePage,
      forceCol ?? forcePage,
    )
  )
    return
  const totalH = block.height
  // the page's last line only needs its single-spacing extent (Word)
  const lead = block.lineLeadPx ?? 0

  // whole paragraph (text + note reservation) fits: place directly. Trailing
  // space doesn't consume capacity (Word breaks by text only; it may overflow
  // into the bottom margin) — the note reservation is in the height, not here
  if (fits(totalH - spaceAfterPx - lead)) {
    place(totalH)
    return
  }

  // whole paragraph doesn't fit
  if (!lineBoxes || lineBoxes.length === 0) {
    // F1 block-level placement: push to the next page if it doesn't fit (when <= one page), otherwise F1-style hard cut
    if (totalH <= contentH) {
      // again where the new page begins with the rest of a note
      while (!pageEmpty() && !fits(totalH - spaceAfterPx - lead)) newPage(block.top, curSection)
    } else if (multiCol && !pageEmpty()) {
      // over-column block in a column region: single-column pages place it
      // directly and the NEXT block turns the page, but short columns can see
      // a run of such blocks — placed directly they'd all stack in one column
      // (never advancing) and overprint the footer. Start each from a fresh
      // column so the pile-up is bounded to one block per column.
      newPage(block.top, curSection)
    }
    // over one page with no line data: place directly and let the next block
    // trigger the page turn (F1 handles a big block the same way)
    place(totalH)
    return
  }

  // line-level placement
  const nLines = lineBoxes.length
  const bandH = noteBandHeights(block, lineBoxes)

  if (totalH > contentH) {
    // Word's orphan minimum still gates the first cut of an over-page paragraph:
    // fewer than two lines fitting here start it on the next page (a photo pair
    // whose turned second picture fills a page moves as a whole); float-pushed
    // lead is not a line to keep
    if (widowOn && nLines >= 2 && !pageEmpty() && !lineBoxes[0].lead) {
      let sumH = spaceBeforePx
      let fitting = 0
      for (; fitting < 2; fitting++) {
        sumH += lineBoxes[fitting].height + (bandH?.[fitting] ?? 0)
        if (!fits(sumH - lead)) break
      }
      if (fitting < 2) newPage(block.top, curSection)
    }
    // paragraph exceeds one page: hard line-level cut
    _hardCutLines(
      block,
      lineBoxes,
      spaceBeforePx,
      spaceAfterPx,
      fits,
      place,
      pageEmpty,
      newPage,
      curSection,
    )
    return
  }

  // paragraph <= one page but doesn't fit on the current page: widow/orphan decision
  // count how many lines fit on the current page (a line with a footnote ref
  // demands its note's page-bottom reservation along with the line itself)
  let splitLine = -1 // line break point (-1 = push the whole paragraph)

  if (widowOn && nLines >= 2) {
    let sumH = spaceBeforePx
    for (let li = 0; li < nLines; li++) {
      sumH += lineBoxes[li].height + (bandH?.[li] ?? 0)
      if (!fits(sumH - lead)) {
        splitLine = li // line li doesn't fit
        break
      }
    }
    if (splitLine === -1) {
      // only the trailing space overflows: the paragraph stays on this page and
      // the space overflows into the bottom margin (Word paginates by text only;
      // corpus 14 PDF measurement: end-of-page text stops at 758.9pt < bottom
      // bound 769.9, and the overflowing space-after doesn't push the paragraph)
      place(totalH)
      return
    }

    // widow/orphan adjustment: at least 2 lines at page bottom, at least 2 at page top
    // tailLines = lines on the current page, headLines = lines on the next page
    const tailLines = splitLine // splitLine lines stay on the current page (0..splitLine-1)
    // headLines = nLines - splitLine

    if (tailLines === 0) {
      // not even one line fits: push the whole paragraph
      splitLine = -1
    } else if (tailLines === 1) {
      // orphan at page bottom: drop one line (push line0 to the next page too)
      if (splitLine - 1 <= 0) {
        // nothing left after dropping: push the whole paragraph
        splitLine = -1
      } else {
        splitLine -= 1 // try tailLines = splitLine - 1
      }
    }

    if (splitLine > 0) {
      const newHead = nLines - splitLine
      if (newHead === 1) {
        // widow at page top: give up one line here so the next page gets 2 lines (Word)
        splitLine -= 1
        // fewer than 2 lines left at page bottom would be an orphan: push the whole paragraph
        if (splitLine < 2) splitLine = -1
      }
    }
  } else if (!widowOn) {
    // widowControl off: find the first line that doesn't fit
    let sumH = spaceBeforePx
    for (let li = 0; li < nLines; li++) {
      sumH += lineBoxes[li].height + (bandH?.[li] ?? 0)
      if (!fits(sumH - lead)) {
        splitLine = li
        break
      }
    }
    if (splitLine === -1) {
      // only the trailing space overflows (see the widow-control twin above)
      place(totalH)
      return
    }
  } else {
    // only 1 line: push the whole paragraph
    splitLine = -1
  }

  if (splitLine <= 0) {
    // push the whole paragraph to the next page
    if (!pageEmpty()) {
      newPage(block.top, curSection)
      // the next column of a region closing low on the page can be shorter than
      // the paragraph: place it again there, so it splits instead of running
      // past the column bottom (its lines would show on no page); and a new page
      // may begin with the rest of a note (flow.ts, startPage)
      const view = viewAt?.() ?? { block, lineBoxes }
      const viewH = view.block.height - spaceAfterPx - (view.block.lineLeadPx ?? 0)
      if ((multiCol ? pageEmpty() : !pageEmpty()) && !fits(viewH)) {
        _placeParaBlock(
          view.block,
          view.lineBoxes,
          widowOn,
          spaceBeforePx,
          spaceAfterPx,
          contentH,
          fits,
          place,
          pageEmpty,
          newPage,
          curSection,
          multiCol,
        )
        return
      }
      place(view.block.height)
      return
    }
    place(totalH)
  } else {
    // break the page before line splitLine (each line carries its notes' reservation)
    if (spaceBeforePx > 0) place(spaceBeforePx)
    for (let li = 0; li < splitLine; li++) place(lineBoxes[li].height + (bandH?.[li] ?? 0))
    // page break (line offsets are element-relative: they start after the space-before)
    newPage(block.top + spaceBeforePx + lineBoxes[splitLine].offsetInBlock, curSection)
    // place remaining lines on the new page
    for (let li = splitLine; li < nLines; li++) place(lineBoxes[li].height + (bandH?.[li] ?? 0))
    if (spaceAfterPx > 0) place(spaceAfterPx)
  }
}

/**
 * Mid-paragraph page breaks (w:br type=page with text on both sides): the text
 * before each break is placed like a paragraph of its own, the page turns at
 * the break's line, and the rest continues at the new page top (Word). Breaks
 * snap to the line box holding them so the segments tile the line list; the
 * first segment keeps the space-before, the last the space-after and notes.
 * Returns false when no break falls inside the text (plain placement applies).
 */
function _placeBrokenPara(
  block: BlockBox,
  lineBoxes: LineBox[] | null,
  widowOn: boolean,
  spaceBeforePx: number,
  spaceAfterPx: number,
  contentH: number,
  fits: (h: number) => boolean,
  place: (h: number) => void,
  pageEmpty: () => boolean,
  newPage: (y: number, section: number) => void,
  curSection: number,
  multiCol: boolean,
  forcePage: (y: number, section: number) => void,
  forceCol: (y: number, section: number) => void,
): boolean {
  const footnoteExtra = block.footnoteExtraPx ?? 0
  const textH = block.height - spaceBeforePx - spaceAfterPx - footnoteExtra
  const snap = (y: number): number => {
    const lb = lineBoxes?.find((l) => l.offsetInBlock <= y && y < l.offsetInBlock + l.height)
    return lb ? lb.offsetInBlock : y
  }
  const snapped = [...new Set((block.innerBreaks ?? []).map(snap))]
  // a column break's cut moves to the next column; a page break's at the same
  // line wins (it turns the page anyway)
  const colCuts = new Set(
    (block.innerColBreaks ?? []).map(snap).filter((y) => !snapped.includes(y)),
  )
  const cuts = [...snapped, ...colCuts]
    .filter((y) => y > 0.5 && y < textH - 0.5)
    .sort((a, b) => a - b)
  // a cut inside the first line box (a leading break line the sampler did not
  // see) still turns the page: before the whole block
  if (snapped.some((y) => y <= 0.5) && !pageEmpty()) forcePage(block.top, curSection)
  if (cuts.length === 0) return false
  let segStart = 0
  const turnAt = new Map(cuts.map((y, i) => [i + 1, colCuts.has(y) ? forceCol : forcePage]))
  cuts.push(textH)
  cuts.forEach((segEnd, i) => {
    const first = i === 0
    const last = i === cuts.length - 1
    const segLines = lineBoxes
      ?.filter((l) => l.offsetInBlock >= segStart - 0.5 && l.offsetInBlock < segEnd - 0.5)
      .map((l) => ({ offsetInBlock: l.offsetInBlock - segStart, height: l.height }))
    const bands = block.noteBands
      ?.filter((b) => b.offset >= segStart && (last || b.offset < segEnd))
      .map((b) => ({ offset: b.offset - segStart, height: b.height }))
    // the page-bottom note reservation rides with the referencing lines
    const segNotes = block.noteBands
      ? (bands ?? []).reduce((sum, b) => sum + b.height, 0)
      : last
        ? footnoteExtra
        : 0
    const sb = first ? spaceBeforePx : 0
    const sa = last ? spaceAfterPx : 0
    const seg: BlockBox = {
      ...block,
      top: block.top + (first ? 0 : spaceBeforePx + segStart),
      height: sb + (segEnd - segStart) + sa + segNotes,
      innerBreaks: undefined,
      innerColBreaks: undefined,
      lineBoxes: segLines?.length ? segLines : undefined,
      noteBands: bands?.length ? bands : undefined,
      footnoteExtraPx: segNotes || undefined,
    }
    if (!first && !pageEmpty()) turnAt.get(i)!(seg.top, curSection)
    // a leading break's own line stays below the text before it, fitting or not:
    // Word never opens a blank page for it (use_of_force_technical_report_fr p. 14)
    if (first && block.leadingBreakCut && !pageEmpty()) {
      place(seg.height)
      segStart = segEnd
      return
    }
    _placeParaBlock(
      seg,
      seg.lineBoxes ?? null,
      widowOn,
      sb,
      sa,
      contentH,
      fits,
      place,
      pageEmpty,
      newPage,
      curSection,
      multiCol,
    )
    segStart = segEnd
  })
  return true
}

/**
 * Hard-cut lines (best effort when the paragraph exceeds one page).
 */
export function _hardCutLines(
  block: BlockBox,
  lineBoxes: LineBox[],
  spaceBeforePx: number,
  spaceAfterPx: number,
  fits: (h: number) => boolean,
  place: (h: number) => void,
  pageEmpty: () => boolean,
  newPage: (y: number, section: number) => void,
  curSection: number,
) {
  const bandH = noteBandHeights(block, lineBoxes)
  const lead = block.lineLeadPx ?? 0
  if (spaceBeforePx > 0) {
    if (!fits(spaceBeforePx) && !pageEmpty()) {
      newPage(block.top, curSection)
    }
    place(spaceBeforePx)
  }
  for (let li = 0; li < lineBoxes.length; li++) {
    const lb = lineBoxes[li]
    const need = lb.height + (bandH?.[li] ?? 0)
    // the next page may begin with the rest of a note, and be too full as well
    while (!lb.lead && !fits(need - lead) && !pageEmpty()) {
      newPage(block.top + spaceBeforePx + lb.offsetInBlock, curSection)
    }
    place(need)
  }
  if (spaceAfterPx > 0) {
    if (!fits(spaceAfterPx) && !pageEmpty()) {
      if (block.noteLinePx) return
      // geometric end of the block's text (height also carries the footnote reservation)
      newPage(block.top + block.height - spaceAfterPx - (block.footnoteExtraPx ?? 0), curSection)
    }
    place(spaceAfterPx)
  }
}
