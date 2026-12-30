// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { BlockBox, LineBox } from '../pagination-types'
import { blockNotes, heightOf, leastOf, lineNotes, type Note } from './notes'

/** Whether `h` px of text and `notesPx` of footnotes more have room in the column. */
export type Fits = (h: number, notesPx?: number) => boolean
/** Puts `h` px of text into the column and its footnotes at the foot of the page, which the
 *  `spacePx` that end the text need not clear. */
export type Place = (h: number, notes?: Note[], spacePx?: number) => void

/**
 * Place a paragraph block (with widowControl).
 * With lineBoxes = null, degrades to F1 block-level placement.
 */
/** a paragraph as placed in one column: its height and line boxes at that column's width */
export type ParaView = { block: BlockBox; lineBoxes: LineBox[] | null }

export function _placeParaBlock(
  block: BlockBox,
  index: number,
  lineBoxes: LineBox[] | null,
  spaceBeforePx: number,
  spaceAfterPx: number,
  contentH: number,
  fits: Fits,
  place: Place,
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
      index,
      lineBoxes,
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
  const notes = blockNotes(block, index)
  const totalH = block.height
  const textH = totalH - heightOf(notes)
  // the page's last line only needs its single-spacing extent (Word)
  const lead = block.lineLeadPx ?? 0

  // whole paragraph fits: place directly. Trailing space doesn't consume
  // capacity (Word breaks by text only; it may overflow into the bottom margin)
  if (fits(textH - spaceAfterPx - lead, heightOf(notes))) {
    place(textH, notes, spaceAfterPx)
    return
  }

  // whole paragraph doesn't fit
  if (!lineBoxes || lineBoxes.length === 0) {
    // F1 block-level placement: push to the next page if it doesn't fit (when <= one page), otherwise F1-style hard cut
    if (totalH <= contentH) {
      // again where the new page begins with the rest of a note
      while (!pageEmpty() && !fits(textH - spaceAfterPx - lead, leastOf(notes)))
        newPage(block.top, curSection)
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
    place(textH, notes, spaceAfterPx)
    return
  }

  // line-level placement
  const nLines = lineBoxes.length
  const marked = lineNotes(notes, lineBoxes)

  if (totalH > contentH) {
    // Word's orphan minimum still gates the first cut of an over-page paragraph:
    // fewer than two lines fitting here start it on the next page (a photo pair
    // whose turned second picture fills a page moves as a whole); float-pushed
    // lead is not a line to keep
    if (block.widowControl !== false && nLines >= 2 && !pageEmpty() && !lineBoxes[0].lead) {
      const first = spaceBeforePx + lineBoxes[0].height + lineBoxes[1].height
      if (!fits(first - lead, heightOf(marked[0]) + leastOf(marked[1])))
        newPage(block.top, curSection)
    }
    // paragraph exceeds one page: hard line-level cut
    _hardCutLines(
      block,
      index,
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

  // The last line can share the page with just the start of its note.
  let sumH = spaceBeforePx
  let sumNotes = 0
  let splitLine = lineBoxes.findIndex((line, i) => {
    sumH += line.height
    if (!fits(sumH - lead, sumNotes + leastOf(marked[i]))) return true
    sumNotes += heightOf(marked[i])
    return false
  })

  // paragraph <= one page but doesn't fit on the current page: widow/orphan decision
  if (splitLine === -1) {
    // The trailing space may overflow into the bottom margin (corpus 14).
    place(textH, notes, spaceAfterPx)
    return
  }

  if (block.widowControl !== false && nLines >= 2) {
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
      const viewNotes = blockNotes(view.block, index)
      const viewH = view.block.height - heightOf(viewNotes)
      const least = viewH - spaceAfterPx - (view.block.lineLeadPx ?? 0)
      if ((multiCol ? pageEmpty() : !pageEmpty()) && !fits(least, heightOf(viewNotes))) {
        _placeParaBlock(
          view.block,
          index,
          view.lineBoxes,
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
      place(viewH, viewNotes, spaceAfterPx)
      return
    }
    place(textH, notes, spaceAfterPx)
  } else {
    // break the page before line splitLine (each line carries its notes)
    if (spaceBeforePx > 0) place(spaceBeforePx)
    for (let li = 0; li < splitLine; li++) place(lineBoxes[li].height, marked[li])
    // page break (line offsets are element-relative: they start after the space-before)
    newPage(block.top + spaceBeforePx + lineBoxes[splitLine].offsetInBlock, curSection)
    // place remaining lines on the new page
    for (let li = splitLine; li < nLines; li++) {
      const { height, offsetInBlock } = lineBoxes[li]
      // the new page may begin with the rest of a note
      if (!multiCol && !fits(height - lead, leastOf(marked[li])) && !pageEmpty())
        newPage(block.top + spaceBeforePx + offsetInBlock, curSection)
      place(height, marked[li])
    }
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
  index: number,
  lineBoxes: LineBox[] | null,
  spaceBeforePx: number,
  spaceAfterPx: number,
  contentH: number,
  fits: Fits,
  place: Place,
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
      ?.map((b, mark) => ({ ...b, mark, offset: b.offset - segStart }))
      .filter((b) => b.offset >= 0 && (last || b.offset < segEnd - segStart))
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
      place(seg.height - segNotes, blockNotes(seg, index))
      segStart = segEnd
      return
    }
    _placeParaBlock(
      seg,
      index,
      seg.lineBoxes ?? null,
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
  index: number,
  lineBoxes: LineBox[],
  spaceBeforePx: number,
  spaceAfterPx: number,
  fits: Fits,
  place: Place,
  pageEmpty: () => boolean,
  newPage: (y: number, section: number) => void,
  curSection: number,
) {
  const notes = blockNotes(block, index)
  const marked = lineNotes(notes, lineBoxes)
  if (spaceBeforePx > 0) {
    if (!fits(spaceBeforePx) && !pageEmpty()) {
      newPage(block.top, curSection)
    }
    place(spaceBeforePx)
  }
  for (let li = 0; li < lineBoxes.length; li++) {
    const { height, lead, offsetInBlock } = lineBoxes[li]
    // the next page may begin with the rest of a note, and be too full as well
    while (!lead && !fits(height - (block.lineLeadPx ?? 0), leastOf(marked[li])) && !pageEmpty())
      newPage(block.top + spaceBeforePx + offsetInBlock, curSection)
    place(height, marked[li])
  }
  if (spaceAfterPx > 0) {
    if (!fits(spaceAfterPx) && !pageEmpty()) {
      if (notes.length > 0) return
      newPage(block.top + block.height - spaceAfterPx, curSection)
    }
    place(spaceAfterPx)
  }
}
