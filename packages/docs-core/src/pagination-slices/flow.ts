// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { FOOTNOTE_SEPARATOR_H } from '../line-metrics'
import type { BlockBox, PageSlice, SectionGeom, SliceOutputs } from '../pagination-types'
import { balanceEqual, balanceUnequal } from './balance'
import { pageOutput, type SlicedPage } from './page-output'
import { BAND_KEEP_MIN_H, type SliceResume } from './sectioned'
import { floatLeadHeight, _placeTable } from './place-table'
import {
  type ParaView,
  _placeParaBlock,
  _hardCutLines,
  noteBandHeights,
  noteRunsOn,
} from './place-para'

/**
 * F2: line-level page splitting + Word pagination constraint solving (incl. column flow).
 *
 * Coordinates:
 *   - block.top: absolute Y in the content flow (px)
 *   - pageStart: starting Y of the current page in the content flow
 *   - usedInCol: height already placed in the current column (single-column doc = height used on the page)
 *   - fits(h): usedInCol + h <= colH + 0.01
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
  const geomOf = (s: number) => geoms[Math.max(0, Math.min(s, geoms.length - 1))]
  const colsOf = (s: number) => Math.max(1, geomOf(s).cols ?? 1)
  const sepOf = (s: number) => geomOf(s).noteSepPx ?? FOOTNOTE_SEPARATOR_H
  const emptySectionClaimsPage = (s: number) => {
    // only true page starts keep a blank page for an empty preceding section;
    // a promoted nextColumn (single-column, n#750255) or a continuous size
    // change absorbs it (Word skips the blank first page there)
    const st = geomOf(s).startType
    return (
      (st === undefined || st === 'nextPage' || st === 'evenPage' || st === 'oddPage') &&
      !sectionHasBlocks.has(s - 1)
    )
  }
  // block-less leading sections hold page 1 when any true page start follows
  // them before the first content (a continuous section in between keeps
  // flowing on that page; fdo81380)
  const leadingPageStart = () => {
    for (let s = 1; s <= firstSection; s++) if (emptySectionClaimsPage(s)) return true
    return false
  }
  const initSection = resume ? resume.section : leadingPageStart() ? 0 : firstSection

  const pages: SlicedPage[] = []
  // flow Y where a section began below the top of a page it does not own: its
  // later pages are not its "first page" (Word ties titlePg to the page a
  // section starts on, and that page keeps the host section's header/footer)
  const midPageStart = new Map<number, number>()

  let pageStart = 0 // starting Y of the current page (absolute)
  let curSection = initSection
  let contentH = Math.max(geomOf(curSection).contentHeight, 1)
  let regionTop = 0 // current region top (relative to page content-area top)
  let colCount = 1 // column count of the current region
  let colH = contentH // column height of the current region
  let colIdx = 0 // current column index
  let usedInCol = 0 // height used in the current column
  let pendingBreak = false
  let pendingForce = false
  let pendingExtraBreaks = 0
  let pendingColBreak = false
  const queueBreakAfter = (b: BlockBox) => {
    if (!b.breakAfter) return
    pendingBreak = true
    if (b.breakForce) pendingForce = true
    pendingExtraBreaks = b.extraBreaksAfter ?? 0
  }
  // Word draws one footnote separator per page, not per referencing paragraph:
  // the first footnote-bearing block on a page shrinks the page's usable height
  // by the separator; carried to the next page when that block turns the page
  let pageNoteSepPx = 0
  // flow-coord bottom of the current page's floated blocks: floats consume no
  // column height, but a section/page break right after one must not cut into
  // its band — the closing page keeps the float visible and the next page
  // starts below it (a landscape form built as one page-filling positioned
  // table otherwise collapses to a sliver, prod100r2/109)
  let pageFloatBottom = 0
  // flow-coord bottom of the current page's last page-band float: CSS stacks a
  // column-wide float below the previous one, so the next band's shift counts
  // from there rather than from its anchor line
  let pageBandBottom = 0
  // clamp to pageStart too: startPage resets the float bottom, so a second
  // forced start in the same iteration (crossed empty sections, double breaks)
  // must not reopen above the already-clamped previous start (inverted slice)
  const breakY = (y: number) => Math.max(y, pageFloatBottom, pageStart)
  // bandKeep overflow bottom, consumed by the next startPage (see there)
  let pendingBandBottom = 0
  let curBlockNotes = false

  // Safety net: a document legitimately needs at most a few column turns per
  // block (forced breaks, line/row splits) — far beyond that means a placement
  // loop stopped converging. Degrade by treating everything as fitting (the
  // rest piles onto the current page, with a warning) instead of looping forever.
  const maxColumnTurns = Math.max(65536, blocks.length * 8)
  let columnTurns = 0
  let runaway = false

  // first block index of the current region (balancing walks this range for line boundaries)
  let regionStartBi = 0
  // an explicit column break inside the region disqualifies it from balancing
  // ("any effective page breaks stop the balancing act"); natural overflow turns
  // are re-distributed by the balance pass
  let regionBroke = false
  // main-loop block index, visible to the region closures for regionStartBi bookkeeping
  let curBi = 0

  const pushColumn = (y: number, headerH = 0, headerTop = 0) => {
    if (++columnTurns > maxColumnTurns && !runaway) {
      runaway = true
      console.warn(
        `[pagination] column-turn limit ${maxColumnTurns} exceeded at y=${y}; placing remaining content without page breaks`,
      )
    }
    const page = pages[pages.length - 1]
    page.regions[page.regions.length - 1].entries.push({
      y,
      ...(headerH > 0 ? { repeatHeader: { top: headerTop, height: headerH } } : {}),
    })
    usedInCol = headerH
  }
  // open a new region at the current page's regionTop (column count/height per section)
  const openRegion = (y: number, section: number, headerH = 0, headerTop = 0) => {
    colCount = colsOf(section)
    colH = Math.max(contentH - regionTop, 1)
    colIdx = 0
    regionStartBi = curBi
    regionBroke = false
    pages[pages.length - 1].regions.push({
      top: regionTop,
      height: colH,
      section,
      cols: colCount,
      entries: [],
    })
    pushColumn(y, headerH, headerTop)
  }
  // what a note longer than its page still needs (docs-vertical-text.md, Footnotes)
  let [noteRest, noteLinePx] = [0, 0]
  const cutNotes = (overPx: number) => {
    pages[pages.length - 1].noteOverPx = overPx
    noteRest = overPx + noteLinePx
  }
  // the page begins with the end of a note: a whole block without room beside it goes one further
  let besideNote = false
  /** Gives the rest of a note pages of its own; its end stays for the next page of `section`. */
  const runNotesOn = (y: number, section?: number, headerH = 0) => {
    while (noteRest > 0) {
      const own = pages[pages.length - 1].section
      const room = geomOf(own).contentHeight - sepOf(own)
      if (noteRest + headerH <= room && section === own) return
      openPage(y, own)
      // a page too small for two of its lines takes it all
      if (noteRest <= Math.max(room, 2 * noteLinePx)) noteRest = 0
      else cutNotes(noteRest - room)
    }
  }
  const startPage = (y: number, section: number, headerH = 0, headerTop = 0) => {
    runNotesOn(y, section, headerH)
    openPage(y, section, headerH, headerTop)
    besideNote = noteRest > 0
    if (!besideNote) return
    usedInCol += noteRest
    pageNoteSepPx = sepOf(section)
    noteRest = 0
  }
  const openPage = (y: number, section: number, headerH = 0, headerTop = 0) => {
    // a bandKeep block overflowed the closing page: the next page starts below
    // the true box bottom, or the preview window would cut the box and re-pin it
    if (pendingBandBottom > 0) {
      y = Math.max(y, pendingBandBottom)
      pendingBandBottom = 0
    }
    pageStart = y
    regionTop = 0
    // the section's first page renders the titlePg header/footer variant, so it
    // gets its own capacity (same "first page" rule as sectionFirstPages)
    const continued = (midPageStart.get(section) ?? Infinity) < y - 0.5
    if (!continued) midPageStart.delete(section)
    const firstOfSection =
      !continued &&
      (pages.length === 0
        ? (resume?.firstOfSection ?? true)
        : pages[pages.length - 1].section !== section)
    const g = geomOf(section)
    contentH = Math.max((firstOfSection ? g.firstContentHeight : undefined) ?? g.contentHeight, 1)
    pages.push({ section, regions: [], ...(continued ? { continued: true } : {}) })
    openRegion(y, section, headerH, headerTop)
    pageNoteSepPx = curBlockNotes ? sepOf(section) : 0
    pageFloatBottom = 0
    pageBandBottom = 0
  }
  // advance on overflow: change column if not the last, turn the page on the last (headerH/headerTop: table header repeated at column top after a table break)
  const newColumn = (y: number, section: number, headerH = 0, headerTop = 0) => {
    if (colIdx + 1 < colCount) {
      colIdx += 1
      pushColumn(y, headerH, headerTop)
    } else {
      startPage(y, section, headerH, headerTop)
    }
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
    const page = pages[pages.length - 1]
    const region = page.regions[page.regions.length - 1]
    if (region.cols <= 1 || regionBroke || runaway) return null
    const startY = region.entries[0]?.y
    if (startY === undefined || region.entries[0].repeatHeader) return null
    const colWs = geomOf(region.section).colWidths
    if (colWs && colWs.length === region.cols)
      return balanceUnequal(region, endBi, endY, colWs, blocks, regionStartBi, out)
    return balanceEqual(region, startY, endBi, endY, blocks, regionStartBi)
  }

  // usable column capacity: the page's footnote separator strip is not placeable
  const capColH = () => colH - pageNoteSepPx
  // capacity of a fresh page for the CURRENT block: the separator only follows
  // blocks that carry footnotes (empty-page / one-page-height checks). A block
  // of a section other than the page's owner would open that section's first
  // page (startPage: firstContentHeight when titlePg shortens it) unless the
  // section already began above it on this page (startPage: continued)
  const freshColH = () => {
    const g = geomOf(curSection)
    const continued = (midPageStart.get(curSection) ?? Infinity) < blocks[curBi].top - 0.5
    const fresh =
      pages[pages.length - 1]?.section === curSection
        ? colH
        : Math.max((continued ? undefined : g.firstContentHeight) ?? g.contentHeight, 1)
    return fresh - (curBlockNotes ? sepOf(curSection) : 0)
  }
  // whether height h fits in the current column (runaway degrade: everything fits)
  const fits = (h: number): boolean => runaway || usedInCol + h <= capColH() + 0.01
  // whether the current column is empty (just changed columns or at column top)
  const colEmpty = () => usedInCol <= 0.01
  // whether the current page is entirely blank (guards forced breaks against empty pages)
  const pageBlank = () => colIdx === 0 && regionTop <= 0.01 && usedInCol <= 0.01
  // place height h (unconditional accumulation)
  let anyContent = false
  const place = (h: number, notes = 0) => {
    usedInCol += h + notes
    anyContent = true
    const block = blocks[curBi]
    // behind a cut note only the space below its block, which may hang over the page's end
    if (!block?.noteLinePx || noteRest > 0) return
    const over = usedInCol - capColH()
    if (over > (block.lineLeadPx ?? 0) + 0.5 && (notes || noteRunsOn(block, freshColH()))) {
      noteLinePx = block.noteLinePx
      cutNotes(over)
      usedInCol = capColH()
    }
  }

  // A paragraph's lines in the current column. Unequal columns: a paragraph
  // measured wider than the column it is placed in (laid out for another
  // column, or as the head/tail split of the last pass) takes more lines here;
  // its lines at this width come from a ColWrapTable (requested when missing),
  // so the cut does not depend on the width the DOM happens to have.
  const colView = (b: BlockBox): ParaView => {
    const ws = colCount > 1 ? geomOf(curSection).colWidths : undefined
    const w = ws?.[colIdx]
    const dom = { block: b, lineBoxes: b.lineBoxes?.length ? b.lineBoxes : null }
    if (!ws || w === undefined || b.widthPx === undefined || b.widthPx <= w + 0.5 || !dom.lineBoxes)
      return dom
    const t = b.colWraps?.find((x) => Math.abs(x.headWidthPx - w) < 0.5)
    if (!t) {
      const req = { blockTop: b.top, headWidthPx: w, tailWidthPx: ws[(colIdx + 1) % ws.length] }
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

  if (resume?.continued) midPageStart.set(resume.section, -Infinity)
  startPage(resume?.y ?? 0, initSection)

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

  // ── Main loop ───────────────────────────────────────────────────────────────
  // page/margin-anchored Y target (content coords) on the page the block
  // lands on, and as a shift below its flow position (pageRelVyPx blocks)
  const pageRelTarget = (b: BlockBox): number => {
    const topPx = geomOf(curSection).topPx ?? 0
    const pageRel = b.pageRelVAnchor === 'page'
    const spanH = pageRel ? (geomOf(curSection).pageHeightPx ?? topPx + contentH) : contentH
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
  // single-column pages: the float's measured top is where CSS puts it
  // (below an earlier float it stacked under); the virtual flow position
  // stands in where columns make the DOM column-agnostic
  const pageRelShift = (b: BlockBox): number =>
    pageRelTarget(b) - (colCount === 1 ? b.top - pageStart : regionTop + usedInCol)

  for (let bi = 0; bi < blocks.length; bi++) {
    const block = blocks[bi]
    curBi = bi
    curBlockNotes = (block.footnoteExtraPx ?? 0) > 0
    if (curBlockNotes) pageNoteSepPx = sepOf(block.section ?? curSection)

    // section change
    const bSection = block.section ?? curSection
    if (bSection !== curSection) {
      // the section break paragraph's mark moved past its trailing page break: that
      // page closes the old section, blank (Word); a pending break is that same turn
      const markTurn = !!geomOf(bSection).markPageBefore && geomOf(bSection).forceBreak
      if (markTurn) {
        startPage(breakY(block.top), curSection)
        pendingBreak = false
        pendingForce = false
      }
      // sections crossed without any measured block (a lone sectPr paragraph
      // renders as a zero-height chip) still claim their own page in Word:
      // break once per crossed next-page boundary
      let claimed = false
      for (let s = curSection + 1; s < bSection; s++) {
        const gs = geomOf(s)
        if (gs.forceBreak && (block.top > pageStart || emptySectionClaimsPage(s))) {
          startPage(breakY(block.top), s)
          claimed = true
        }
      }
      const g = geomOf(bSection)
      const newCols = colsOf(bSection)
      curSection = bSection
      // a page is laid out with the geometry of the section it begins in (Word,
      // prod-sas 043/087): a section change mid-page keeps the page's capacity
      // (contentH only moves in startPage); a section starting on a blank page
      // that overflow opened (not one an empty section claimed, nor one already
      // holding the previous section's float) takes it over
      if (g.forceBreak && (markTurn || block.top > pageStart || emptySectionClaimsPage(bSection))) {
        startPage(breakY(block.top), bSection)
      } else if (pageBlank() && !claimed && pageFloatBottom <= 0) {
        const page = pages[pages.length - 1]
        page.section = bSection
        delete page.continued
        page.regions.pop()
        contentH = Math.max(g.firstContentHeight ?? g.contentHeight, 1)
        openRegion(block.top, bSection)
      } else if (newCols !== colCount || (colCount > 1 && !g.colBreakStart && !g.forceBreak)) {
        // continuous section closing a multi-column region (a column-count change,
        // or the same columns again — the "balance columns" idiom): balance the
        // closed region (Word), then open a new region in the remaining page
        // height; if the page is used up, turn the page. An unbalanced region ends at its
        // tallest column's content, NOT the full column height: a short
        // letterhead row split by an explicit column break must not eat the
        // page (prod100r3/45 lost its whole first page to a 2-line region) —
        // natural overflow still yields a full first-column segment.
        const balancedH = tryBalanceRegion(bi, block.top)
        const entries = pages[pages.length - 1].regions.at(-1)?.entries ?? []
        const segMax = entries.length
          ? Math.max(
              ...entries.map(
                (e, i) => (i + 1 < entries.length ? entries[i + 1].y : block.top) - e.y,
              ),
            )
          : usedInCol
        const regionBottom = regionTop + (balancedH ?? Math.min(Math.max(segMax, 0), colH))
        if (regionBottom >= contentH - 1) {
          startPage(block.top, bSection)
        } else {
          if (!g.forceBreak) midPageStart.set(bSection, block.top)
          regionTop = regionBottom
          openRegion(block.top, bSection)
        }
      } else {
        // single column kept, or nextColumn into a same-count section: the flow
        // continues in the current region, advancing one column at the boundary (no-op at a column top)
        if (!g.forceBreak) midPageStart.set(bSection, block.top)
        if (g.colBreakStart && !colEmpty()) {
          regionBroke = true
          newColumn(block.top, bSection)
        }
      }
    }

    // pageBreakBefore (highest priority: force a new page before this block; mid-column breaks also turn the page directly)
    // a pending w:br plus this block's own leading w:br are two distinct break
    // characters: both turn the page, leaving a deliberate blank sheet between
    const doubleBreak = pendingBreak && block.breakBeforeBr && !pageBlank()
    if (doubleBreak) startPage(breakY(block.top), curSection)
    // a leading w:br on the document's first content still breaks (Word keeps the
    // blank first page); breaks landing on a later blank page stay suppressed
    if (
      (pendingBreak || block.breakBefore) &&
      (doubleBreak ||
        pendingForce ||
        !pageBlank() ||
        (block.breakBeforeBr && !anyContent && pages.length === 1 && !resume))
    ) {
      startPage(breakY(block.top), curSection)
    }
    // further break characters in either run always turn the page (Word keeps
    // one blank sheet per extra break, e.g. two Ctrl+Enter in a row)
    const extraBreaks = pendingExtraBreaks + (block.extraBreaksBefore ?? 0)
    for (let k = 0; k < extraBreaks; k++) startPage(breakY(block.top), curSection)
    pendingBreak = false
    pendingForce = false
    pendingExtraBreaks = 0
    // column break: change column (turn the page on the last column); no-op at column top
    if ((pendingColBreak || block.colBreakBefore) && !colEmpty()) {
      regionBroke = true
      newColumn(block.top, curSection)
    }
    pendingColBreak = false
    // an explicit column break inside the paragraph (innerColBreaks)
    const colTurn = (y: number, section: number) => {
      regionBroke = true
      newColumn(y, section)
    }

    // overflow advancement for this block: a non-reflowable block (table/textbox)
    // never advances into a column narrower than itself — Word turns the page
    // instead (explicit column breaks above are honored regardless)
    const advance =
      block.fixedWidthPx === undefined
        ? newColumn
        : (y: number, section: number, headerH = 0, headerTop = 0) => {
            const ws = geomOf(section).colWidths
            if (
              colIdx + 1 < colCount &&
              ws &&
              (ws[colIdx + 1] ?? Infinity) < block.fixedWidthPx! - 0.5
            ) {
              startPage(y, section, headerH, headerTop)
            } else {
              newColumn(y, section, headerH, headerTop)
            }
          }

    // CSS-floated block (wrapped image / w:tblpPr table): following block boxes
    // stack ignoring it (only their line boxes shorten), so it consumes no column
    // height — counting it would double-book the overlap and break pages early
    // A floating table that does not fit splits at row boundaries (Word); only
    // a row taller than a page defeats that: report the table for in-flow
    // rendering, where the row itself page-breaks (a zero-height float would
    // clip everything past the first page).
    let flowing = false
    if (block.floatTable && out?.floatFlows) {
      const rows = block.tableRows
      flowing =
        block.height > contentH + 0.01 &&
        !!rows?.length &&
        rows.some((r) => !r.vMergeContinue && r.height > contentH + 0.01)
      if (flowing) out.floatFlows.push({ blockTop: block.top })
    }

    // page-relative top-and-bottom drawing: the float inside the anchor
    // paragraph moves to the box's page Y on the page the paragraph lands on,
    // the paragraph itself flows like any other block. A float only pushes the
    // text after it: a box above its anchor would cover the lines before the
    // anchor, so it stays at the anchor line (like a page-anchored table),
    // except below nothing but blank lines, where it may hang up to the page top.
    if (block.pageBand && block.pageRelVyPx !== undefined && !block.floated) {
      if (!fits(block.height) && !colEmpty()) advance(block.top, curSection)
      const bandH = block.pageBandHeightPx ?? 0
      // where the float sits unshifted: its anchor line, or below the page's
      // previous band float (page-relative content coords)
      const start = () =>
        Math.max(
          (colCount === 1 ? block.top - pageStart : regionTop + usedInCol) +
            (block.pageBandOffsetPx ?? 0),
          pageBandBottom - pageStart,
        )
      // nothing on the page above the anchor a hanging box could cover: empty
      // paragraphs and the zero-height carriers of floating pictures only
      const blankAbove = () => {
        for (let j = bi - 1; j >= 0 && blocks[j].top >= pageStart - 0.5; j--) {
          const b = blocks[j]
          if (!b.emptyPara && !b.floated && b.height >= 2) return false
        }
        return true
      }
      const shift = () => {
        const from = start()
        const dy = pageRelTarget(block) - from
        if (dy >= 0) return dy
        const topPx = geomOf(curSection).topPx ?? 0
        const floor = block.pageRelVAnchor === 'page' ? -topPx - from : -from
        return pageBlank() || blankAbove() ? Math.max(dy, floor) : 0
      }
      let dy = shift()
      // kept where it sits, the box must fit the rest of the page, or the
      // anchor and its box move on together (a float past the page bottom
      // would push the next page's text down instead)
      if (dy === 0 && !colEmpty() && start() + bandH > colH + 0.01) {
        advance(block.top, curSection)
        dy = shift()
      }
      pageBandBottom = pageStart + start() + dy + bandH
      out?.floatVShifts?.push({ blockTop: block.top, dyPx: dy })
      place(block.height)
      queueBreakAfter(block)
      if (block.colBreakAfter) pendingColBreak = true
      continue
    }

    if (block.floated) {
      // whole-row cuts only: an in-row cut would leave the continuation where
      // it is in the DOM, and the wrapping text follows the real box
      const splitRows =
        block.floatTable && !flowing && block.tableRows?.length
          ? block.tableRows.map(
              ({ height, cantSplit, isHeader, vMergeContinue, minHPx, notesPx }) => ({
                height,
                cantSplit,
                isHeader,
                vMergeContinue,
                minHPx,
                notesPx,
              }),
            )
          : undefined
      // the table opens on the next page when not even its first row (with the
      // leading header rows) fits the remainder
      const leadH = splitRows ? floatLeadHeight(splitRows, contentH) : block.height
      if (!fits(leadH) && !colEmpty()) advance(block.top, curSection)
      // page/margin-anchored w:tblpY: shift the float to its target Y on the
      // page it lands on. Never up past content already placed (flow position
      // is the floor, like the X clamp keeping floats on the page) — except at
      // a page top, where the table may hang into the top margin like Word's
      // page-anchored cover blocks. A table about to flow gets no shift: the
      // flowed pass could not strip it and would not re-run.
      let floatDy = 0
      if (block.pageRelVyPx !== undefined && !flowing) {
        const topPx = geomOf(curSection).topPx ?? 0
        const flowY = colCount === 1 ? block.top - pageStart : regionTop + usedInCol
        floatDy = pageRelShift(block)
        if (floatDy < 0) {
          const pageRel = block.pageRelVAnchor === 'page'
          floatDy = pageBlank() ? Math.max(floatDy, pageRel ? -topPx - flowY : -flowY) : 0
        }
        out?.floatVShifts?.push({ blockTop: block.top, dyPx: floatDy })
      }
      pageFloatBottom = Math.max(pageFloatBottom, block.top + floatDy + block.height)
      if (splitRows && !fits(floatDy + block.height)) {
        // Word: the portions before the last page fill their pages alone (the anchor paragraph moves
        // with the last one), so they charge the column like in-flow rows; the last portion is the
        // float proper and charges nothing: the wrapping text beside it carries the extent
        const used0 = usedInCol
        place(floatDy)
        const cutYs: number[] = []
        _placeTable(
          { ...block, top: block.top + floatDy },
          splitRows,
          !!geomOf(curSection).vertical,
          freshColH(),
          fits,
          place,
          () => Math.max(capColH() - usedInCol, 0),
          colEmpty,
          (y, section, headerH = 0) => {
            advance(y, section, headerH, block.top)
            cutYs.push(y)
          },
          curSection,
        )
        if (cutYs.length > 0) place(-usedInCol)
        else place(used0 - usedInCol)
        // the page turns reset the float bottom: the last portion still reaches
        // the table's bottom on the closing page
        pageFloatBottom = Math.max(pageFloatBottom, block.top + floatDy + block.height)
        // a turn at the table's own top is the whole-table push above, not a split
        const cuts = cutYs.filter((y) => y > block.top + floatDy + 0.5)
        if (cuts.length > 0) {
          out?.floatSplits?.push({
            blockTop: block.top,
            dyPx: floatDy,
            cutYs: cuts,
            carryPx: cuts[cuts.length - 1] - block.top,
          })
        }
      } else {
        place(0)
      }
      queueBreakAfter(block)
      if (block.colBreakAfter) pendingColBreak = true
      continue
    }

    // column-spanning wrap band (anchored box): Word keeps the box on its
    // anchor's page and lets it overflow the bottom margin. Fill the rest of
    // the column instead of pushing the whole band — unless not even the
    // anchor line fits, which moves the anchor (and its box) like Word.
    if (block.bandKeep && !fits(block.height)) {
      if (!fits(BAND_KEEP_MIN_H) && !colEmpty()) advance(block.top, curSection)
      const bandBottom = Math.max(block.top + block.height, block.floatBottom ?? 0)
      pageFloatBottom = Math.max(pageFloatBottom, bandBottom)
      if (!fits(block.height)) pendingBandBottom = Math.max(pendingBandBottom, bandBottom)
      place(Math.min(block.height, Math.max(capColH() - usedInCol, 0)))
      queueBreakAfter(block)
      if (block.colBreakAfter) pendingColBreak = true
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
      if (!fits(block.breakOnlyLineH) && !pageBlank()) startPage(block.top, curSection)
      place(block.height)
      queueBreakAfter(block)
      if (block.colBreakAfter) pendingColBreak = true
      continue
    }

    // a lifted table (negative text-relative w:tblpY) starts above the previous
    // block's bottom, so hand the overlap back: the column is charged only the
    // flow the table really advances. At the top of a page whose start lies
    // below the table's visual top, the part above the start hangs into the top
    // margin (free as in Word, no further than the margin); a page opened at the
    // table's own top holds the whole table in its content box
    if (block.liftPx) {
      if (!colEmpty()) place(-block.liftPx)
      else if (
        colIdx === 0 &&
        regionTop <= 0.01 &&
        block.top < pageStart &&
        block.top + block.liftPx >= pageStart
      ) {
        // the same window applyLiftTops opens: the hang is at most the lift
        const hang = pageStart - block.top
        place(-Math.min(hang, geomOf(curSection).topPx ?? hang))
      }
    }

    // ── Tables: row-level page breaking ────────────────────────────────────
    if (block.tableRows && block.tableRows.length > 0) {
      const chargedNotes = _placeTable(
        block,
        block.tableRows,
        !!geomOf(curSection).vertical,
        freshColH(),
        fits,
        place,
        () => Math.max(capColH() - usedInCol, 0),
        colEmpty,
        advance,
        curSection,
        out?.rowFills
          ? (row, targetPx, extraPx) =>
              out.rowFills!.push({
                blockTop: block.top,
                row,
                targetPx,
                ...(extraPx ? { extraPx } : {}),
              })
          : undefined,
        out?.rowSplits
          ? (row, rules) => out.rowSplits!.push({ blockTop: block.top, row, rules })
          : undefined,
        () => besideNote,
      )
      if (block.spaceAfterPx) place(block.spaceAfterPx) // space after the table (may overflow into the bottom margin)
      // in-table footnote refs: the reservation (in the block height) still
      // consumes capacity — the part not already charged to the rows' pages
      const restNotes = (block.footnoteExtraPx ?? 0) - chargedNotes
      if (restNotes > 0) place(restNotes)
      queueBreakAfter(block)
      if (block.colBreakAfter) pendingColBreak = true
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
      while (!keptWithPrev && !colEmpty() && !fits(block.height - (block.spaceAfterPx ?? 0)))
        advance(block.top, curSection)
      out?.oversizeClips?.push({
        blockTop: block.top,
        clipPx: Math.max(capColH() - usedInCol, 1),
      })
      place(block.height)
      queueBreakAfter(block)
      if (block.colBreakAfter) pendingColBreak = true
      continue
    }

    // ── Paragraph line-level placement ────────────────────────────────────
    const lineBoxes = block.lineBoxes
    const hasLines = lineBoxes && lineBoxes.length > 0
    const spaceBeforePx = block.spaceBeforePx ?? 0
    const spaceAfterPx = block.spaceAfterPx ?? 0

    const placeParagraph = () => {
      // The first of consecutive empty paragraphs needs its full box above the notes.
      if (
        pageNoteSepPx > 0 &&
        block.emptyPara &&
        blocks[bi + 1]?.emptyPara &&
        !hasLines &&
        !colEmpty() &&
        block.height <= freshColH() &&
        !fits(block.height)
      ) {
        advance(block.top, curSection)
      }
      const view = colView(block)
      _placeParaBlock(
        view.block,
        view.lineBoxes,
        spaceBeforePx,
        spaceAfterPx,
        freshColH(),
        fits,
        place,
        colEmpty,
        advance,
        curSection,
        colCount > 1,
        (y, section) => startPage(breakY(y), section),
        () => colView(block),
        colTurn,
      )
      queueBreakAfter(block)
      if (block.colBreakAfter) pendingColBreak = true
    }

    // keepNext chain (a keepNext on the document's last block has no anchor — plain placement)
    // checked before keepLines: Word heading styles carry both, and the chain decides the page push
    // a forced break inside the paragraph overrides keepNext/keepLines (Word
    // turns the page there regardless), so such blocks take plain placement
    const innerBroken = (b: BlockBox) =>
      (b.innerBreaks?.length ?? 0) > 0 || (b.innerColBreaks?.length ?? 0) > 0
    if (block.keepNext && !innerBroken(block) && chainStart[bi] === bi && bi < blocks.length - 1) {
      // chain tail: the last keepNext=true block (excluding the anchor block)
      let chainEnd = bi
      while (chainEnd < blocks.length - 1 && blocks[chainEnd].keepNext) chainEnd++
      // chainEnd is now the first non-keepNext block (the anchor)
      // the chain tail is chainEnd-1 (the last keepNext block), while chainEnd is the anchor (next paragraph)
      // the loop stops at length-1, so if the chain tail is at document end, chainEnd = length-1
      // chainEnd now points at the first non-keepNext block (the anchor), e.g. block[56]
      // the actual keepNext chain is bi..chainEnd-1; the anchor is chainEnd
      const lastKeepNextIdx = chainEnd - 1 // last keepNext block

      // a pageBreakBefore inside the chain truncates it (highest priority); so
      // does a forced section start: a keepNext on the previous section's last
      // paragraph cannot pull the next section back onto its page (Word)
      const forcedSectStart = (k: number) => {
        const sec = blocks[k]?.section ?? 0
        return k > 0 && sec !== (blocks[k - 1].section ?? sec) && !!geomOf(sec).forceBreak
      }
      // a trailing w:br on a chain block ends the chain the same way (Word turns
      // the page there, so the block cannot keep with the next one)
      // compute the chain height (keepNext blocks) + the anchor's demand
      let chainH = 0
      let effectiveChainEnd = lastKeepNextIdx
      for (let k = bi; k <= lastKeepNextIdx; k++) {
        if (k > bi && (blocks[k].breakBefore || innerBroken(blocks[k]) || forcedSectStart(k))) {
          effectiveChainEnd = k - 1
          break
        }
        chainH += blocks[k].height
        curBlockNotes ||= !!blocks[k].footnoteExtraPx
        if (blocks[k].breakAfter) {
          effectiveChainEnd = k
          break
        }
      }
      // the keepNext blocks after the cut form their own chain
      if (effectiveChainEnd < lastKeepNextIdx)
        chainStart.fill(effectiveChainEnd + 1, effectiveChainEnd + 1, chainEnd + 1)
      // the anchor is the block after the (possibly truncated) chain; one that
      // breaks the page itself is handled independently
      const anchorIdx = effectiveChainEnd + 1
      const anchorBlock = blocks[anchorIdx]
      const anchorHasBreak =
        (anchorBlock?.breakBefore ?? false) ||
        forcedSectStart(anchorIdx) ||
        !!blocks[effectiveChainEnd].breakAfter

      const tailLead = blocks[effectiveChainEnd].lineLeadPx ?? 0
      const whole = chainH - tailLead <= freshColH()
      if (whole && curBlockNotes) pageNoteSepPx = sepOf(curSection)

      // anchor demand: the chain keeps only with the anchor's first line (first 2
      // with widow control on — Word's orphan minimum); the anchor is not part of
      // the atomic unit and flows normally after the chain. Exceptions: keepLines
      // anchors follow whole; table anchors count their first row (Word keeps the
      // heading with the table head, not the whole table)
      let anchorNeedH = 0
      if (!anchorHasBreak && anchorBlock) {
        const aLines = anchorBlock.lineBoxes
        if (anchorBlock.tableRows?.length) {
          const head = anchorBlock.tableRows[0]
          anchorNeedH = head.height + (head.notesPx ?? 0)
          // the head row's notes open the page's footnote area: the table will
          // charge that separator strip, so the chain must demand it too
          if (head.notesPx && !pageNoteSepPx) anchorNeedH += sepOf(curSection)
        } else if (anchorBlock.oversizeLineH !== undefined) {
          // an oversized anchor clips to whatever remains below the chain, so it
          // demands the rest of a fresh column: the chain pushes and the pair
          // shares the page (Word keeps the heading above the clipped picture).
          // The 0.5 keeps chainH + need inside the raw <= freshColH guard below.
          anchorNeedH = Math.max(freshColH() - chainH - 0.5, 0)
        } else if (anchorBlock.keepLines || !aLines?.length) {
          // a whole anchor (single-line ones' space after can spill) brings its notes,
          // and they open the page's footnote area
          anchorNeedH = anchorBlock.height - (anchorBlock.spaceAfterPx ?? 0)
          if (anchorBlock.footnoteExtraPx && !pageNoteSepPx) anchorNeedH += sepOf(curSection)
        } else {
          // _placeParaBlock's minimum: two lines, or all of a three-line paragraph,
          // whose 2 + 1 split widow control turns into a whole move
          const need =
            anchorBlock.widowControl === false ? 1 : aLines.length <= 3 ? aLines.length : 2
          anchorNeedH = anchorBlock.spaceBeforePx ?? 0
          // the notes those lines reference come along: without them the anchor fitted
          // here, then turned the page for its note and left the heading alone at the foot
          const bands = noteBandHeights(anchorBlock, aLines)
          let notesH = 0
          for (let li = 0; li < need; li++) {
            anchorNeedH += aLines[li].height
            notesH += bands?.[li]?.height ?? 0
          }
          if (notesH > 0) anchorNeedH += notesH + (pageNoteSepPx ? 0 : sepOf(curSection))
        }
      }
      const chainPlusAnchorH = chainH + anchorNeedH
      // whichever line ends the kept stack (anchor demand, else the chain tail)
      // may spill its leading; every guard below measures the stack that way
      const anchorLead =
        anchorNeedH > 0 &&
        !anchorBlock?.tableRows?.length &&
        anchorBlock?.oversizeLineH === undefined
          ? (anchorBlock?.lineLeadPx ?? 0)
          : 0
      const stackLead = anchorNeedH > 0 ? anchorLead : tailLead

      if (whole) {
        // whole chain (keepNext blocks) fits on a page: the chain + anchor demand
        // must share a page (keepNext semantics); if it doesn't fit, push the whole chain
        // to the next page (Word behavior; corpus 04 evidence: section 3.2 chain pushed).
        // Only abandon the constraint when chain + anchor demand can't fit even an
        // empty page (no solution; avoids infinite loops).
        // When no page can hold chain + anchor demand, the constraint is dropped,
        // but the chain blocks still place whole (a heading must not be cut)
        const stackH = chainPlusAnchorH - stackLead
        while (
          !colEmpty() &&
          ((!fits(stackH) && stackH <= freshColH()) || !fits(chainH - tailLead))
        )
          advance(block.top, curSection)
        // place chain head through chain tail (the keepNext blocks)
        for (let k = bi; k <= effectiveChainEnd; k++) place(blocks[k].height)
        bi = effectiveChainEnd
        queueBreakAfter(blocks[effectiveChainEnd])
        if (blocks[effectiveChainEnd].colBreakAfter) pendingColBreak = true
        continue
      }

      curBlockNotes = !!block.footnoteExtraPx
      // chain exceeds one page: Word moves its head to a fresh page whenever the page
      // already holds something, then breaks the chain where that page ends
      // (docs-word-fidelity.md 4, Rec2013_023 appendix B)
      if (!colEmpty()) advance(block.top, curSection)
      if (!block.keepLines) {
        // place the chain head block
        placeParagraph()
        continue
      }
      // keepLines head falls through to the keepLines branch (must not split)
    }

    // keepLines: the whole paragraph must stay on one page (one column in
    // multi-column layout). Like any paragraph, only its text must fit: the
    // trailing space-after may overflow into the bottom margin (Word probe
    // 2026-09-05, sas2 079 p5)
    if (block.keepLines && !innerBroken(block)) {
      const textH = block.height - spaceAfterPx - (block.lineLeadPx ?? 0)
      while (!fits(textH) && textH <= freshColH() && !colEmpty()) advance(block.top, curSection)
      if (!fits(textH)) {
        // paragraph exceeds one page: hard line-level cut (best effort)
        if (hasLines) {
          _hardCutLines(
            block,
            lineBoxes!,
            spaceBeforePx,
            spaceAfterPx,
            fits,
            place,
            colEmpty,
            advance,
            curSection,
          )
        } else {
          // no line data: hard pixel cuts consuming the remainder column by
          // column. (Retesting the full block height after each turn never
          // fits a block taller than one column and used to loop forever.)
          let offset = 0
          while (block.height - offset > capColH() - usedInCol + 0.01 && !runaway) {
            offset += Math.max(capColH() - usedInCol, 1)
            advance(block.top + Math.min(offset, block.height), curSection)
          }
          place(block.height - offset)
        }
      } else {
        place(block.height)
      }
      queueBreakAfter(block)
      if (block.colBreakAfter) pendingColBreak = true
      continue
    }

    // ordinary block (incl. mid/tail keepNext chain blocks; chain constraints were handled by the chain head)
    placeParagraph()
  }

  // a trailing page break keeps its deliberate blank last page (Word: the final
  // paragraph mark lands after the break; LO dropping it is tdf#99090); a trailing
  // column break advances the same way (new page when the last column is used)
  if (pendingBreak) {
    for (let k = 0; k <= pendingExtraBreaks; k++) startPage(Math.max(total, pageStart), curSection)
  } else if (pendingColBreak && !colEmpty()) {
    newColumn(Math.max(total, pageStart), curSection)
  }

  runNotesOn(Math.max(total, pageStart))
  return pageOutput(pages, Math.max(total, pageStart))
}
