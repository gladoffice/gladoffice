// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { BlockBox, PageSlice, SectionGeom, SliceOutputs } from '../pagination-types'
import { balanceEqual, balanceUnequal } from './balance'
import { BAND_KEEP_MIN_H, type SliceResume } from './sectioned'
import { chainDemand, innerBroken } from './keep-chain'
import { blockNotes, heightOf, leastOf } from './notes'
import { openPages, type Column } from './pages'
import { flowsInText, placeFloat } from './place-float'
import { placeTable } from './place-table'
import { type ParaView, hardCutLines, placePara } from './place-para'

/**
 * F2: line-level page splitting + Word pagination constraint solving (incl. column flow).
 *
 * Coordinates:
 *   - block.top: absolute Y in the content flow (px)
 *   - pageStart: starting Y of the current page in the content flow
 *   - used: text height already placed in the current column
 *   - fits(h, notes): the text and its footnotes have room (docs/spec/docs-page-pieces.md, The model)
 *
 * Columns (SectionGeom.cols>1): three levels, page → region → column. Each column
 * is a "mini page" (column height = content height − region top); overflow moves to
 * the next column, the last column turns the page; forced page breaks turn the page directly.
 * A continuous section changing column count opens a new region on the same page
 * (section capacity = columns × remaining height).
 *
 * Constraint priority: pageBreakBefore > keepNext chain > keepLines > widowControl
 */
export function computeSectionedSlicesF2(
  blocks: BlockBox[],
  geoms: SectionGeom[],
  totalHeight: number,
  out?: SliceOutputs,
  resume?: SliceResume,
): PageSlice[] {
  if (out?.rowFills) out.rowFills.length = 0
  if (out?.rowSplits) out.rowSplits.length = 0
  if (out?.floatVShifts) out.floatVShifts.length = 0
  if (out?.floatFlows) out.floatFlows.length = 0
  if (out?.floatSplits) out.floatSplits.length = 0
  if (out?.oversizeClips) out.oversizeClips.length = 0
  if (out?.colWrapRequests) out.colWrapRequests.length = 0
  const total = Math.max(totalHeight, 0)
  // sections whose every block collapsed to a zero-height chip (lone sectPr
  // paragraphs) never appear in the measured blocks; they still claim their
  // own (blank) pages ahead of true page starts
  const sectionHasBlocks = new Set<number>()
  for (const b of blocks) sectionHasBlocks.add(b.section ?? 0)
  const firstSection = blocks[0]?.section ?? 0
  if (geoms.length === 0 || geoms.every((g) => g.contentHeight <= 0)) {
    return [{ start: resume?.y ?? 0, end: total, section: firstSection }]
  }
  const emptySectionClaimsPage = (section: number) => {
    // only true page starts keep a blank page for an empty preceding section;
    // a promoted nextColumn (single-column, n#750255) or a continuous size
    // change absorbs it (Word skips the blank first page there)
    const st = geoms[Math.min(section, geoms.length - 1)].startType
    return (
      (st === undefined || st === 'nextPage' || st === 'evenPage' || st === 'oddPage') &&
      !sectionHasBlocks.has(section - 1)
    )
  }
  // block-less leading sections hold page 1 when any true page start follows
  // them before the first content (a continuous section in between keeps
  // flowing on that page; fdo81380)
  const leadingPageStart = () => {
    for (let s = 1; s <= firstSection; s++) if (emptySectionClaimsPage(s)) return true
    return false
  }
  const first = resume ? resume.section : leadingPageStart() ? 0 : firstSection
  const flow = openPages(blocks, geoms, first, out, resume)
  const { s, pages, geomOf, colsOf, room, fits, place, stuck, fresh, blank, breakY } = flow
  const startPage = (y: number, section = s.section) => flow.startPage(breakY(y), section)
  const newColumn = (y: number, headerH = 0, headerTop = 0) =>
    flow.newColumn(y, s.section, headerH, headerTop)

  const breaksAfter = (b: BlockBox) => {
    if (b.colBreakAfter) s.pendingColBreak = true
    if (!b.breakAfter) return
    s.pendingBreak = true
    if (b.breakForce) s.pendingForce = true
    s.pendingExtraBreaks = b.extraBreaksAfter ?? 0
  }

  /**
   * Word column balancing: a multi-column region closed mid-page by a continuous
   * column-count change redistributes its single-column content across the columns.
   * Word fills left to right at the smallest height that fits all columns.
   * Empty paragraph marks flow but don't count, and widow/orphan atomicity
   * keeps short paragraphs whole (trailing columns may stay empty). Explicit column
   * breaks disable it ("any effective page breaks stop the balancing act"), as do
   * tables (row structure, v1). Mutates the current region's entries/height;
   * returns the balanced region height, or null when not applicable.
   */
  const tryBalanceRegion = (endBi: number, endY: number): number | null => {
    const region = flow.lastRegion()
    if (region.cols <= 1 || s.regionBroke || flow.isRunaway()) return null
    const startY = region.entries[0]?.y
    if (startY === undefined || region.entries[0].repeatHeader) return null
    const colWs = geomOf(region.section).colWidths
    if (colWs && colWs.length === region.cols)
      return balanceUnequal(region, endBi, endY, colWs, blocks, s.regionStartBi, flow.limit(), out)
    return balanceEqual(region, startY, endBi, endY, blocks, s.regionStartBi, flow.limit())
  }

  // A paragraph's lines in the current column. Unequal columns: a paragraph
  // measured wider than the column it is placed in (laid out for another
  // column, or as the head/tail split of the last pass) takes more lines here;
  // its lines at this width come from a ColWrapTable (requested when missing),
  // so the cut does not depend on the width the DOM happens to have.
  const colView = (b: BlockBox): ParaView => {
    const ws = s.colCount > 1 ? geomOf(s.section).colWidths : undefined
    const w = ws?.[s.colIdx]
    const dom = { block: b, lineBoxes: b.lineBoxes?.length ? b.lineBoxes : null }
    if (!ws || w === undefined || b.widthPx === undefined || b.widthPx <= w + 0.5 || !dom.lineBoxes)
      return dom
    const t = b.colWraps?.find((x) => Math.abs(x.headWidthPx - w) < 0.5)
    if (!t) {
      const req = { blockTop: b.top, headWidthPx: w, tailWidthPx: ws[(s.colIdx + 1) % ws.length] }
      const reqs = out?.colWrapRequests
      if (reqs && !reqs.some((r) => r.blockTop === b.top && r.headWidthPx === w)) reqs.push(req)
      return dom
    }
    const lineBoxes = t.headH
      .slice(0, t.n)
      .map((o, m) => ({ offsetInBlock: o, height: t.headH[m + 1] - o }))
    const textBottom =
      b.domHeight ?? b.lineBoxes!.at(-1)!.offsetInBlock + b.lineBoxes!.at(-1)!.height
    return { block: { ...b, height: b.height - textBottom + t.headH[t.n] }, lineBoxes }
  }

  // precompute keepNext chains (runs of consecutive keepNext blocks; the last block closes the chain)
  // chainStart[i] = chain start index (-1 when not in a chain)
  const chainStart = new Int32Array(blocks.length).fill(-1)
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].keepNext) {
      let j = i
      while (j < blocks.length - 1 && blocks[j].keepNext) j++
      for (let k = i; k <= j; k++) chainStart[k] = i
      i = j
    }
  }

  // page/margin-anchored Y target (content coords) on the page the block
  // lands on (pageRelVyPx blocks)
  const pageRelTarget = (b: BlockBox): number => {
    const topPx = geomOf(s.section).topPx ?? 0
    const pageRel = b.pageRelVAnchor === 'page'
    const spanH = pageRel ? (geomOf(s.section).pageHeightPx ?? topPx + s.contentH) : s.contentH
    const spec = b.pageRelVSpec
    // a band aligns the float it moves, not its anchor paragraph
    const h = b.pageBand ? (b.pageBandHeightPx ?? b.height) : b.height
    const alignY =
      spec === 'bottom'
        ? spanH - h
        : spec === 'center'
          ? (spanH - h) / 2
          : spec === 'top'
            ? 0
            : b.pageRelVyPx!
    return pageRel ? alignY - topPx : alignY
  }

  // overflow advancement for a block: a non-reflowable block (table/textbox)
  // never advances into a column narrower than itself — Word turns the page
  // instead (explicit column breaks are honored regardless)
  const columnFor = (block: BlockBox): Column => ({
    room,
    fits,
    place,
    stuck,
    fresh,
    keep: flow.keep,
    beforeRow: flow.beforeRow,
    turn: (y, headerH, headerTop) => {
      const next = geomOf(s.section).colWidths?.[s.colIdx + 1] ?? Infinity
      if (s.colIdx + 1 < s.colCount && next < (block.fixedWidthPx ?? 0) - 0.5)
        flow.startPage(y, s.section, headerH, headerTop)
      else newColumn(y, headerH, headerTop)
    },
  })

  /** Tables: row-level page breaking. */
  const placeRows = (block: BlockBox, bi: number) => {
    placeTable(
      columnFor(block),
      block,
      bi,
      block.tableRows!,
      !!geomOf(s.section).vertical,
      flow.save,
      out?.rowFills &&
        ((row, targetPx, extraPx) =>
          out.rowFills!.push({
            blockTop: block.top,
            row,
            targetPx,
            ...(extraPx ? { extraPx } : {}),
          })),
      out?.rowSplits && ((row, rules) => out.rowSplits!.push({ blockTop: block.top, row, rules })),
      flow.within(),
    )
    // space after the table (may overflow into the bottom margin)
    if (block.spaceAfterPx) place(block.spaceAfterPx, undefined, block.spaceAfterPx)
    breaksAfter(block)
  }

  // ── Main loop ───────────────────────────────────────────────────────────────
  for (let bi = flow.nextBlock(0); bi < blocks.length; bi = flow.nextBlock(bi + 1)) {
    const block = blocks[bi]
    if (flow.within()) {
      placeRows(block, bi)
      continue
    }
    const notes = blockNotes(block, bi)
    /** the block without its footnotes */
    const blockH = block.height - heightOf(notes)
    // a table above may push a floating block down, not the text beside it
    const top = block.floated ? flow.textTop(bi) : block.top

    // section change
    const bSection = block.section ?? s.section
    if (bSection !== s.section) {
      // the section break paragraph's mark moved past its trailing page break: that
      // page closes the old section, blank (Word); a pending break is that same turn
      const markTurn = !!geomOf(bSection).markPageBefore && geomOf(bSection).forceBreak
      if (markTurn) {
        startPage(top)
        s.pendingBreak = false
        s.pendingForce = false
      }
      // sections crossed without any measured block (a lone sectPr paragraph
      // renders as a zero-height chip) still claim their own page in Word:
      // break once per crossed next-page boundary
      let claimed = false
      for (let k = s.section + 1; k < bSection; k++) {
        if (geomOf(k).forceBreak && (top > s.pageStart || emptySectionClaimsPage(k))) {
          startPage(top, k)
          claimed = true
        }
      }
      const g = geomOf(bSection)
      s.section = bSection
      // a page is laid out with the geometry of the section it begins in (Word,
      // prod-sas 043/087): a section change mid-page keeps the page's capacity
      // (contentH only moves in startPage); a section starting on a blank page
      // that overflow opened (not one an empty section claimed, nor one already
      // holding the previous section's float) takes it over
      if (
        g.forceBreak &&
        (markTurn || top > s.pageStart || flow.holdsFloat() || emptySectionClaimsPage(bSection))
      ) {
        startPage(top)
      } else if (blank() && !claimed && !flow.holdsFloat()) {
        const page = flow.lastPage()
        page.section = bSection
        delete page.continued
        page.regions.pop()
        s.contentH = Math.max(g.firstContentHeight ?? g.contentHeight, 1)
        flow.openRegion(top, bSection)
      } else if (
        colsOf(bSection) !== s.colCount ||
        (s.colCount > 1 && !g.colBreakStart && !g.forceBreak)
      ) {
        // continuous section closing a multi-column region (a column-count change,
        // or the same columns again — the "balance columns" idiom): balance the
        // closed region (Word), then open a new region in the remaining page
        // height; if the page is used up, turn the page. An unbalanced region ends at its
        // tallest column's content, NOT the full column height: a short
        // letterhead row split by an explicit column break must not eat the
        // page (prod100r3/45 lost its whole first page to a 2-line region) —
        // natural overflow still yields a full first-column segment.
        const balancedH = tryBalanceRegion(bi, top)
        const { height } = flow.lastRegion()
        const bottom = s.regionTop + (balancedH ?? Math.min(Math.max(s.deepest, s.used), height))
        flow.closeRegion(bottom)
        s.used = 0
        if (room() < 1 || s.waiting.length > 0) {
          startPage(top)
        } else {
          if (!g.forceBreak) flow.sectionBeginsAt(bSection, top)
          flow.openRegion(top, bSection)
        }
      } else {
        // single column kept, or nextColumn into a same-count section: the flow
        // continues in the current region, advancing one column at the boundary (no-op at a column top)
        if (!g.forceBreak) flow.sectionBeginsAt(bSection, top)
        if (g.colBreakStart && s.touched) {
          s.regionBroke = true
          newColumn(top)
        }
      }
    }

    // pageBreakBefore (highest priority: force a new page before this block; mid-column breaks also turn the page directly)
    // a pending w:br plus this block's own leading w:br are two distinct break
    // characters: both turn the page, leaving a deliberate blank sheet between
    const doubleBreak = s.pendingBreak && block.breakBeforeBr && !blank()
    if (doubleBreak) startPage(top)
    // a leading w:br on the document's first content still breaks (Word keeps the
    // blank first page); breaks landing on a later blank page stay suppressed
    if (
      (s.pendingBreak || block.breakBefore) &&
      (doubleBreak ||
        s.pendingForce ||
        !blank() ||
        (block.breakBeforeBr && !s.anyContent && pages.length === 1 && !resume))
    ) {
      startPage(top)
    }
    // further break characters in either run always turn the page (Word keeps
    // one blank sheet per extra break, e.g. two Ctrl+Enter in a row)
    const extraBreaks = s.pendingExtraBreaks + (block.extraBreaksBefore ?? 0)
    for (let k = 0; k < extraBreaks; k++) startPage(top)
    s.pendingBreak = false
    s.pendingForce = false
    s.pendingExtraBreaks = 0
    // column break: change column (turn the page on the last column); no-op at column top
    if ((s.pendingColBreak || block.colBreakBefore) && s.touched) {
      s.regionBroke = true
      newColumn(top)
    }
    s.pendingColBreak = false

    const col = columnFor(block)
    const { turn } = col
    const vertical = !!geomOf(s.section).vertical

    // page-relative top-and-bottom drawing: the float inside the anchor
    // paragraph moves to the box's page Y on the page the paragraph lands on,
    // the paragraph itself flows like any other block. A float only pushes the
    // text after it: a box above its anchor would cover the lines before the
    // anchor, so it stays at the anchor line (like a page-anchored table),
    // except below nothing but blank lines, where it may hang up to the page top.
    if (block.pageBand && block.pageRelVyPx !== undefined && !block.floated) {
      if (!fits(blockH, leastOf(notes)) && !stuck()) turn(block.top)
      const bandH = block.pageBandHeightPx ?? 0
      // where the float sits unshifted: its anchor line, or below the page's
      // previous band float (page-relative content coords)
      const start = () =>
        Math.max(
          (s.colCount === 1 ? block.top - s.pageStart : s.regionTop + s.used) +
            (block.pageBandOffsetPx ?? 0),
          s.pageBandBottom - s.pageStart,
        )
      // nothing on the page above the anchor a hanging box could cover: empty
      // paragraphs and the zero-height carriers of floating pictures only
      const blankAbove = () => {
        for (let j = bi - 1; j >= 0 && blocks[j].top >= s.pageStart - 0.5; j--) {
          const b = blocks[j]
          if (!b.emptyPara && !b.floated && b.height >= 2) return false
        }
        return true
      }
      const shift = () => {
        const from = start()
        const dy = pageRelTarget(block) - from
        if (dy >= 0) return dy
        const topPx = geomOf(s.section).topPx ?? 0
        const floor = block.pageRelVAnchor === 'page' ? -topPx - from : -from
        return blank() || blankAbove() ? Math.max(dy, floor) : 0
      }
      let dy = shift()
      // kept where it sits, the box must fit the rest of the page, or the
      // anchor and its box move on together (a float past the page bottom
      // would push the next page's text down instead)
      if (dy === 0 && !stuck() && start() + bandH > flow.lastRegion().height + 0.01) {
        turn(block.top)
        dy = shift()
      }
      s.pageBandBottom = s.pageStart + start() + dy + bandH
      out?.floatVShifts?.push({ blockTop: block.top, dyPx: dy })
      place(blockH, notes)
      breaksAfter(block)
      continue
    }

    if (flowsInText(block, geomOf(block.section ?? s.section).contentHeight))
      out?.floatFlows?.push({ blockTop: block.top })
    // CSS-floated block (wrapped image / w:tblpPr table): following block boxes
    // stack ignoring it (only their line boxes shorten), so it consumes no column
    // height — counting it would double-book the overlap and break pages early
    if (block.floated) {
      placeFloat(flow, col, block, bi, vertical, pageRelTarget, out)
      breaksAfter(block)
      continue
    }

    // column-spanning wrap band (anchored box): Word keeps the box on its
    // anchor's page and lets it overflow the bottom margin. Fill the rest of
    // the column instead of pushing the whole band — unless not even the
    // anchor line fits, which moves the anchor (and its box) like Word.
    if (block.bandKeep && !fits(blockH, heightOf(notes))) {
      if (!fits(BAND_KEEP_MIN_H) && !stuck()) turn(block.top)
      const bandBottom = Math.max(block.top + block.height, block.floatBottom ?? 0)
      s.boxBottom = Math.max(s.boxBottom, bandBottom)
      if (!fits(blockH, heightOf(notes))) s.spilledBox = Math.max(s.spilledBox, bandBottom)
      place(Math.min(blockH, Math.max(room(leastOf(notes)), 0)), notes)
      breaksAfter(block)
      continue
    }

    // break-only paragraph: Word places its break line like any other line — it
    // must fully fit below the preceding content (including that content's
    // space-after; nothing is handed back and nothing overflows the bottom
    // margin), else the whole line moves down and opens a deliberate blank page
    // (Word probe 20260901: an exact-12pt break line fits at exactly 12pt
    // remaining and blanks at 11pt; 13pt remaining minus an 8pt trailing
    // space-after still blanks). breakOnlyLineH already excludes the auto
    // line-spacing multiplier, the part Word never charges at the page bottom.
    if (block.breakOnlyLineH !== undefined) {
      const stays = geomOf(s.section).breakLineStays
      if (!stays && !fits(block.breakOnlyLineH) && !blank()) flow.startPage(block.top, s.section)
      place(blockH, notes)
      breaksAfter(block)
      continue
    }

    // a lifted table (negative text-relative w:tblpY) starts above the previous
    // block's bottom, so hand the overlap back: the column is charged only the
    // flow the table really advances. At the top of a page whose start lies
    // below the table's visual top, the part above the start hangs into the top
    // margin (free as in Word, no further than the margin); a page opened at the
    // table's own top holds the whole table in its content box
    if (block.liftPx) {
      if (s.touched) s.used -= block.liftPx
      else if (blank() && block.top < s.pageStart && block.top + block.liftPx >= s.pageStart) {
        // the same window applyLiftTops opens: the hang is at most the lift
        const hang = s.pageStart - block.top
        s.used -= Math.min(hang, geomOf(s.section).topPx ?? hang)
      }
    }

    if (block.tableRows?.length) {
      placeRows(block, bi)
      continue
    }

    // single line taller than its column (oversized inline picture): Word
    // starts it at a fresh column top and overflow-clips it at the column
    // bottom instead of flowing on; the renderer bakes the clip from
    // out.oversizeClips, so the measured height converges to the capacity
    if (block.oversizeLineH !== undefined) {
      // a keepNext chain placed just above must keep its anchor: stay and clip
      // into the remainder (the chain head already pushed the pair together)
      const keptWithPrev = bi > 0 && blocks[bi - 1].keepNext === true
      const textH = blockH - (block.spaceAfterPx ?? 0)
      while (!keptWithPrev && !stuck() && !fits(textH, leastOf(notes))) turn(block.top)
      out?.oversizeClips?.push({ blockTop: block.top, clipPx: Math.max(room(heightOf(notes)), 1) })
      place(blockH, notes)
      breaksAfter(block)
      continue
    }

    // ── Paragraph line-level placement ────────────────────────────────────
    const { lineBoxes, spaceAfterPx = 0 } = block
    const placeParagraph = (): boolean => {
      if (block.isEndnotes) flow.endnotesFrom(block.spaceBeforePx ?? 0)
      // The first of consecutive empty paragraphs needs its full box above the notes.
      if (
        s.notesPx > 0 &&
        block.emptyPara &&
        blocks[bi + 1]?.emptyPara &&
        !lineBoxes?.length &&
        !stuck() &&
        block.height <= fresh() &&
        !fits(block.height)
      )
        turn(block.top)
      const turned = placePara(
        col,
        block,
        bi,
        () => colView(block),
        s.colCount > 1,
        startPage,
        (y) => {
          s.regionBroke = true
          newColumn(y)
        },
      )
      if (!turned) breaksAfter(block)
      return turned
    }

    /** true when it only turned the page: what the block keeps with is asked again there */
    const placeText = (): boolean => {
      // keepNext chain (a keepNext on the document's last block has no anchor — plain placement)
      // checked before keepLines: Word heading styles carry both, and the chain decides the page push
      // what a page's end left of a chain that no page holds is a chain of its own
      const chainHead = chainStart[bi] === bi || !s.touched
      if (block.keepNext && !innerBroken(block) && chainHead && bi < blocks.length - 1) {
        const {
          chainEnd,
          lastIdx,
          chainH,
          kept,
          tailLead,
          anchorNeedH,
          anchorNotesPx,
          anchorBlock,
        } = chainDemand(blocks, bi, (section) => !!geomOf(section).forceBreak, fresh)
        // the keepNext blocks after a cut form their own chain
        if (lastIdx + 1 < chainEnd) chainStart.fill(lastIdx + 1, lastIdx + 1, chainEnd + 1)
        // whichever line ends the kept stack (anchor demand, else the chain tail)
        // may spill its leading; every guard below measures the stack that way
        const anchorLead =
          !anchorBlock?.tableRows?.length && anchorBlock?.oversizeLineH === undefined
            ? (anchorBlock?.lineLeadPx ?? 0)
            : 0
        const ownH = chainH - tailLead
        const ownNotesPx = leastOf(kept)
        // the chain + anchor demand must share a page (keepNext semantics); if it doesn't fit,
        // push the whole chain to the next page (Word behavior; corpus 04 evidence: section 3.2
        // chain pushed). When no page can hold both, the constraint is dropped, but the chain
        // blocks still place whole (a heading must not be cut). A footnote cut above the anchor
        // would fill the page before it.
        const stackH = anchorNeedH > 0 ? chainH + anchorNeedH - anchorLead : ownH
        const stackNotesPx = anchorNeedH > 0 ? heightOf(kept) + anchorNotesPx : ownNotesPx
        const onePage = stackH + stackNotesPx <= fresh(stackNotesPx > 0)
        if (ownH + ownNotesPx <= fresh(kept.length > 0))
          while (!stuck() && ((onePage && !fits(stackH, stackNotesPx)) || !fits(ownH, ownNotesPx)))
            turn(block.top)
        if (fits(ownH, ownNotesPx)) {
          if (fits(stackH, stackNotesPx)) flow.keep(stackH)
          place(chainH, kept, blocks[lastIdx].spaceAfterPx)
          bi = lastIdx
          breaksAfter(blocks[lastIdx])
          return false
        }

        // chain exceeds one page: Word moves its head to a fresh page whenever the page
        // already holds something, then breaks the chain where that page ends
        // (docs-word-fidelity.md 4, Rec2013_023 appendix B)
        if (!stuck()) turn(block.top)
        if (!block.keepLines) {
          return placeParagraph()
        }
        // keepLines head falls through to the keepLines branch (must not split)
      }

      // keepLines: the whole paragraph must stay on one page (one column in
      // multi-column layout). Like any paragraph, only its text must fit: the
      // trailing space-after may overflow into the bottom margin (Word probe
      // 2026-09-05, sas2 079 p5)
      if (block.keepLines && !innerBroken(block)) {
        const textH = blockH - spaceAfterPx - (block.lineLeadPx ?? 0)
        const least = leastOf(notes)
        if (textH + least <= fresh(notes.length > 0))
          while (!fits(textH, least) && !stuck()) turn(block.top)
        if (fits(textH, least)) {
          place(blockH, notes, spaceAfterPx)
        } else if (lineBoxes?.length) {
          // paragraph exceeds one page: hard line-level cut (best effort)
          hardCutLines(col, block, bi, lineBoxes)
        } else {
          // no line data: hard pixel cuts consuming the remainder column by
          // column. (Retesting the full block height after each turn never
          // fits a block taller than one column and used to loop forever.)
          let offset = 0
          while (blockH - offset > room() + 0.01 && !flow.isRunaway()) {
            offset += Math.max(room(), 1)
            turn(block.top + Math.min(offset, blockH))
          }
          place(blockH - offset, notes)
        }
        breaksAfter(block)
        return false
      }

      // ordinary block (incl. mid/tail keepNext chain blocks; chain constraints were handled by the chain head)
      return placeParagraph()
    }
    while (placeText());
  }

  // a trailing page break keeps its deliberate blank last page (Word: the final
  // paragraph mark lands after the break; LO dropping it is tdf#99090); a trailing
  // column break advances the same way (new page when the last column is used)
  const end = Math.max(total, s.pageStart)
  if (s.pendingBreak) for (let k = 0; k <= s.pendingExtraBreaks; k++) startPage(end)
  else if (s.pendingColBreak && s.touched) newColumn(end)
  return flow.finish(Math.max(total, s.pageStart))
}
