// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { BlockBox, RowCellBox, RowSplitRule, TableRowBox } from '../pagination-types'
import { heightOf, leastOf, ownHeight, rowNotes, type Note, type RowNote } from './notes'
import type { Column, RowState } from './pages'

/**
 * Word-style split of a multi-cell row: each cell breaks at its own line
 * boundary (widow/orphan: a cut leaves >= 2 lines of a paragraph on each side;
 * the widow rule carries lines over, the orphan rule moves the paragraph
 * whole), the fragment fills the page and every cell's
 * continuation lines start flush at the next page's top. `room(notesPx)` is
 * what the open page has for text above so many px more of footnotes, and
 * `turn(placed, notes, y)` places the finished fragment with the notes its lines
 * mark and opens the next page at row-relative `y`. Rules (row-relative `from`) tell the preview, per
 * fragment, how to translate/clip each cell's children. 'nofit' when no cell
 * fits a line on this page (the caller may retry on a fresh page); null when
 * the split does not converge (legacy path).
 */
/** the row box below its lowest glyph band (line-box leading, grid strut, cell
 *  margin, border): every fragment carries it below its last line, so a fit
 *  test or a demand for a fragment must charge it on top of the glyph bottom */
function rowBottomPad(row: TableRowBox): number {
  const naturalH = ownHeight(row)
  const lastBottom = (c: RowCellBox) => (c.lines.length ? c.lines[c.lines.length - 1][1] : 0)
  return Math.max(0, naturalH - Math.max(0, ...rowOwnCells(row).map(lastBottom)))
}

/** the row's cells cut to the lines that start inside the row: a vertically merged
 *  cell opening here runs on through the rows below, and those lines are placed
 *  with the rows they lie in (Word breaks a vMerge group between its rows) */
function rowOwnCells(row: TableRowBox): RowCellBox[] {
  const naturalH = ownHeight(row)
  return (row.cells ?? []).map((c) => {
    let n = c.lines.length
    while (n > 0 && c.lines[n - 1][0] >= naturalH - 0.5) n--
    return n === c.lines.length
      ? c
      : {
          ...c,
          lines: c.lines.slice(0, n),
          childOf: c.childOf.slice(0, n),
          paraOf: c.paraOf.slice(0, n),
        }
  })
}

export function planRowSplit(
  row: TableRowBox,
  notes: RowNote[],
  room: (notesPx: number) => number,
  contentH: number,
  turn: (placed: number, notes: Note[], y: number) => void,
  /** whether another page has no more room than the open one */
  stuck: () => boolean,
  widow = true,
): { lastFragment: number; notes: Note[]; target: number; rules: RowSplitRule[] } | 'nofit' | null {
  const cells = rowOwnCells(row)
  const next = cells.map(() => 0)
  let waiting = notes
  // a mark in none of the row's own lines (a merged cell's) goes by its place in the row
  const extentOf = (n: RowNote): [number, number] =>
    n.line === undefined || n.line >= cells[n.cell!].lines.length
      ? [n.y, n.y]
      : [
          lineTop(cells[n.cell!], n.line) + dy[n.cell!],
          cells[n.cell!].lines[n.line][1] + dy[n.cell!],
        ]
  /** how far down the page the fragment from `y` may reach with the notes its lines mark */
  const reach = (y: number): number => {
    let px = 0
    const ends = waiting.map((n) => extentOf(n)[1])
    for (const end of [...ends].sort((a, b) => a - b)) {
      const bottom = end - y + padB
      if (bottom > room(px) + 0.5) break
      // the notes of all cells down to this line, in the order they stand in
      const own = waiting.filter((_, i) => ends[i] <= end + 0.5)
      // up to all but the line that marks it
      if (bottom > room(leastOf(own)) + 0.5) return Math.min(room(px), Math.max(bottom - 1, 0))
      px = heightOf(own)
      // its note goes on on the next page: the line is the page's last
      if (bottom > room(px) + 0.5) return bottom
    }
    return room(px)
  }
  const dy = cells.map(() => 0)
  const rules: RowSplitRule[] = []
  const lastBottom = (c: RowCellBox) => (c.lines.length ? c.lines[c.lines.length - 1][1] : 0)
  // clip-path insets are border-box relative: without measured boxes the ink
  // extents stand in (synthetic rows tile lines edge to edge)
  const childTop = (c: RowCellBox, ch: number) =>
    c.childBox?.[ch]?.[0] ??
    Math.min(...c.lines.filter((_, i) => c.childOf[i] === ch).map((l) => l[0]))
  const childBottom = (c: RowCellBox, ch: number) =>
    c.childBox?.[ch]?.[1] ??
    Math.max(...c.lines.filter((_, i) => c.childOf[i] === ch).map((l) => l[1]))
  // Word breaks between line boxes; the ink bands leave the leading around
  // them, so the boundary before line i is the middle of the gap above it (a
  // paragraph's first line starts at its box top)
  const lineTop = (c: RowCellBox, i: number) =>
    i > 0 && c.childOf[i - 1] === c.childOf[i]
      ? (c.lines[i - 1][1] + c.lines[i][0]) / 2
      : Math.min(c.lines[i][0], childTop(c, c.childOf[i]))
  const naturalH = ownHeight(row)
  const padB = rowBottomPad(row)
  let y = 0
  let avail = reach(0)
  for (let frag = 0; frag < 256; frag++) {
    let progressed = false
    let held = false
    const rawIdx = [...next]
    const cutIdx = cells.map((c, k) => {
      const j = next[k]
      let fit = j
      // a fragment carries the row's bottom margin below its last line (Word
      // probe: 4 lines that fit with only the margin over the edge split 2+2)
      for (let i = j; i < c.lines.length; i++) {
        if (c.lines[i][1] + dy[k] - y + padB <= avail + 0.5) fit = i + 1
        else break
      }
      rawIdx[k] = fit
      // widow/orphan control inside cells is Word 2013+ layout only: legacy
      // mode cuts a cell paragraph after any line (probe 2026-09-17: 4+1, 1+1)
      if (widow && fit < c.lines.length && fit > j && c.paraOf[fit - 1] === c.paraOf[fit]) {
        const p = c.paraOf[fit]
        let start = fit
        while (start > 0 && c.paraOf[start - 1] === p) start--
        let end = fit
        while (end < c.lines.length && c.paraOf[end] === p) end++
        if (end - fit < 2) fit = end - 2
        if (start >= j && fit - start < 2) fit = start
      }
      if (fit > j) progressed = true
      else if (rawIdx[k] > j) held = true
      return fit
    })
    // a row splits only when every cell fits or breaks legally: a cell whose
    // fitting lines are all held back by the widow rule makes Word move the
    // row whole (probe 2026-09-17: 3-line cell with 2 lines of room), unless
    // the page is already fresh
    if (frag === 0 && held && !stuck()) return 'nofit'
    if (!progressed) {
      if (frag === 0 && !stuck()) return 'nofit'
      // the end of a note takes the page: its lines go one further
      if (!stuck()) {
        turn(0, [], y)
        avail = reach(y)
        continue
      }
      // no page holds more: the lines the widow rule held back, or one line per pending cell
      if (held) cutIdx.splice(0, cutIdx.length, ...rawIdx)
      else {
        cells.forEach((c, k) => {
          if (next[k] >= c.lines.length) return
          cutIdx[k] = next[k] + 1
          avail = Math.max(avail, c.lines[next[k]][1] + dy[k] - y + padB)
        })
      }
    }
    const allDone = cutIdx.every((f, k) => f >= cells[k].lines.length)
    // the whole row box fits (lines and bottom margin): no split at all
    if (allDone && frag === 0) return { lastFragment: naturalH, notes, target: naturalH, rules: [] }
    let target = 0
    if (allDone) {
      target = Math.max(0, ...cells.map((c, k) => lastBottom(c) + dy[k])) + padB
      if (row.minHPx !== undefined) target = Math.max(target, y + Math.min(row.minHPx, contentH))
      target = Math.max(target, naturalH)
    }
    // this fragment's lines sit at its top (top-aligned; a middle/bottom cell
    // landing whole is aligned within the fragment); lines shown on other pages
    // are clipped off the crossing children and later children are hidden
    cells.forEach((c, k) => {
      const start = next[k]
      const end = cutIdx[k]
      const from = y
      if (c.lines.length === 0) return
      // a cell finished on an earlier page: its canvas-aligned content must not show here
      if (start >= c.lines.length) {
        rules.push({ from, cell: k, child: 0, tail: true, hide: true })
        return
      }
      if (start > 0 && c.alignDy > 0.5)
        rules.push({ from, cell: k, child: 0, tail: true, dy: -c.alignDy })
      let d = dy[k] - c.alignDy
      if (start === 0 && end >= c.lines.length) {
        const bottom = allDone ? target - padB : y + avail
        d += c.alignFrac * Math.max(0, bottom - (lastBottom(c) + dy[k]))
      }
      const first = c.childOf[start]
      if (Math.abs(d) > 0.05) rules.push({ from, cell: k, child: first, tail: true, dy: d })
      const clipTop =
        start > 0 && c.childOf[start - 1] === first
          ? lineTop(c, start) - childTop(c, first)
          : undefined
      if (end >= c.lines.length) {
        if (clipTop !== undefined) rules.push({ from, cell: k, child: first, clipTop })
        return
      }
      const last = c.childOf[end]
      if (end > 0 && c.childOf[end - 1] === last) {
        const clipBottom = childBottom(c, last) - lineTop(c, end)
        if (last === first && clipTop !== undefined)
          rules.push({ from, cell: k, child: last, clipTop, clipBottom })
        else {
          if (clipTop !== undefined) rules.push({ from, cell: k, child: first, clipTop })
          rules.push({ from, cell: k, child: last, clipBottom })
        }
        rules.push({ from, cell: k, child: last + 1, tail: true, hide: true })
      } else {
        if (clipTop !== undefined) rules.push({ from, cell: k, child: first, clipTop })
        rules.push({ from, cell: k, child: last, tail: true, hide: true })
      }
    })
    if (allDone) return { lastFragment: target - y, notes: waiting, target, rules }
    const placed = waiting.filter((n) =>
      n.line === undefined || n.line >= cells[n.cell!].lines.length
        ? n.y < y + avail
        : n.line < cutIdx[n.cell!],
    )
    waiting = waiting.filter((n) => !placed.includes(n))
    cells.forEach((c, k) => {
      const fit = cutIdx[k]
      next[k] = fit
      if (fit < c.lines.length) dy[k] = y + avail - lineTop(c, fit)
    })
    y += avail
    turn(avail, placed, y)
    avail = reach(y)
  }
  return null
}

/**
 * Place a table (row-level page breaking).
 */
/** the shortest fragment a row can leave on a page (row-relative px): with cells
 *  (and a cell split path), the lowest cell cut that is legal under the widow rule
 *  (two lines of an opening paragraph, or that paragraph whole when it is shorter
 *  than four lines); else the first cut point; an unsplittable row demands its
 *  full height, a declared-height row at least its page-capped minimum */
function firstLegalCut(
  row: TableRowBox,
  widow: boolean,
  contentH: number,
  cellSplit: boolean,
): number {
  const minH = Math.min(row.minHPx ?? 0, contentH)
  if (row.cantSplit) return row.height
  if (!row.cells?.length || !cellSplit) return Math.max(row.cutYs?.[0] ?? row.height, minH)
  let cut = 0
  for (const c of rowOwnCells(row)) {
    if (c.lines.length === 0) continue
    let n = 0
    while (n < c.lines.length && c.paraOf[n] === c.paraOf[0]) n++
    const keep = !widow ? 1 : n >= 4 ? 2 : n
    cut = Math.max(cut, c.lines[keep - 1][1])
  }
  return Math.max(Math.min(cut + rowBottomPad(row), row.height), minH)
}

/** px of footnotes that the first `cut` px of a row bring along */
function headNotesPx(row: TableRowBox, notes: RowNote[], cut: number): number {
  const own = notes.filter(({ y }) => y < cut)
  const last = own.at(-1)
  const bottom = last?.line === undefined ? row.height : row.cells![last.cell!].lines[last.line][1]
  return bottom + rowBottomPad(row) >= cut - 0.5 ? leastOf(own) : heightOf(own)
}

/** height a floating table needs on its first page: the leading header rows
 *  plus the first body row (a header block taller than the page cannot stay
 *  together, so only the first row counts) */
export function floatLeadHeight(rows: TableRowBox[], contentH: number): number {
  let h = 0
  let i = 0
  for (; i < rows.length && rows[i].isHeader; i++) h += rows[i].height
  if (h > contentH + 0.01) return rows[0].height
  while (i < rows.length && rows[i].vMergeContinue) i++
  return h + (rows[i]?.height ?? 0)
}

export function placeTable(
  col: Column,
  block: BlockBox,
  index: number,
  measured: TableRowBox[],
  vertical: boolean,
  /** takes back what was placed since it was called */
  save: () => () => void,
  onRowFill?: (row: number, targetPx: number, extraPx?: number) => void,
  onRowSplit?: (row: number, rules: RowSplitRule[]) => void,
  /** the row to go on with */
  within?: RowState,
): void {
  const { room, fits, place, stuck } = col
  // decided from the rows' own heights: what an earlier pass answered would change this one's
  // answer, and the passes would never agree
  const rows = measured.map((row) =>
    row.splitExtra ? { ...row, height: ownHeight(row), splitExtra: undefined } : row,
  )
  let rowCursor = block.top
  /** the page after this one, which the next row may open */
  const contentH = () => col.fresh(false, rowCursor)
  const remain = () => Math.max(room(), 0)
  const marks = rowNotes(block, index, measured)
  /** what an empty page has for text above so many px of notes */
  const freshH = (notesPx: number) => col.fresh(notesPx > 0, rowCursor) - notesPx
  // find header rows (the first N consecutive isHeader rows); a header block
  // taller than a full page doesn't repeat (Word probe 2026-08-16: a block at
  // 94% of the page still repeats on every page, so the gate is the full
  // content height, not half of it)
  let headerHeight = 0
  let leadHeaderRows = 0
  for (const r of rows) {
    if (!r.isHeader) break
    headerHeight += r.height
    leadHeaderRows++
  }
  const headerBlockH = headerHeight
  // headerRows drives per-page repetition only; push-whole protection keeps
  // using leadHeaderRows — Word never splits a tblHeader row even when the
  // header block is too tall to repeat
  let headerRows = leadHeaderRows
  if (headerHeight > contentH()) {
    headerHeight = 0
    headerRows = 0
  }

  // Word 2013+ layout (compatibilityMode >= 15): a multirow tblHeader block
  // that doesn't fit the remaining space starts the table on a fresh page —
  // even when the block exceeds a full page (probe 2026-08-16, tdf88496 F30/F31;
  // legacy mode instead splits the header block in place)
  while (
    !within &&
    block.modernTableHeaders &&
    leadHeaderRows > 0 &&
    !stuck() &&
    headerBlockH > remain()
  )
    col.turn(block.top)

  let placedHeader = false
  // Word 2013+ layout: a tblHeader block is never left alone at a page bottom —
  // when the first body row has to turn the page, the header goes with it
  // (probe 2026-09-17; legacy mode leaves the header and repeats it). The
  // header rows placed on the table's opening page are retracted and the
  // table restarts on the fresh page.
  let firstBodyRow = leadHeaderRows
  while (firstBodyRow < rows.length && rows[firstBodyRow].vMergeContinue) firstBodyRow++
  // everything placed before the first body row turns the page stands on the opening page
  let dropHeader = save()
  let chainUntil = -1
  let retractable =
    !!block.modernTableHeaders && leadHeaderRows > 0 && headerBlockH <= contentH() && !stuck()
  /** Goes on at `y` on a new page, below the header where `need` px have room there with it. */
  const turnTo = (y: number, repeatH: number, need: number, notesPx: number) => {
    retractable = false
    col.turn(y, repeatH + need <= freshH(notesPx) + 0.01 ? repeatH : 0, block.top)
  }
  /** the least of a row that a page takes: a line of the lowest first ones, or all of it */
  const headOf = (row: TableRowBox) =>
    Math.min(
      // a row higher than a page is cut wherever that ends
      row.height > contentH() ? contentH() - headerHeight : row.height,
      row.cutYs?.[0] ?? row.height,
      row.cells && onRowSplit
        ? Math.max(0, ...row.cells.map(({ lines }) => lines[0]?.[1] ?? 0)) + rowBottomPad(row)
        : row.height,
    )
  const done = (ri: number) => {
    rowCursor += measured[ri].height
    if (rows[ri].isHeader && ri < headerRows) placedHeader = true
  }
  /** Turns before row `ri`, for the loop to ask of the new page what it asked of this one: gives
   *  the row before the one to go on with. */
  const rowAfterTurn = (ri: number, repeatH: number, need = headOf(rows[ri])): number => {
    if (retractable && ri === firstBodyRow) {
      retractable = false
      dropHeader()
      chainUntil = -1
      placedHeader = false
      rowCursor = block.top
      col.turn(block.top)
      return -1
    }
    turnTo(rowCursor, repeatH, need, leastOf(marks[ri]))
    return ri - 1
  }

  for (let ri = within?.ri ?? 0; ri < rows.length; ri++) {
    if (col.beforeRow) {
      const now = { ri, rowCursor, placedHeader, chainUntil, retractable, dropHeader }
      const at = col.beforeRow(within ?? now, heightOf(marks[ri]))
      if (!at) return
      within = undefined
      ;({ ri, rowCursor, placedHeader, chainUntil, retractable, dropHeader } = at)
    }
    const row = rows[ri]

    if (row.vMergeContinue) {
      rowCursor += measured[ri].height
      continue
    }

    // table broken onto a new page: repeat headers only if they already appeared on a prior page (reserve header space at page top)
    const repeatH = placedHeader && ri >= headerRows ? headerHeight : 0
    const notes = marks[ri]

    // keepNext rows chain to the next row (probe 2026-09-17: one keepNext
    // paragraph in any cell; the chain needs the anchor row's first segment,
    // or the whole anchor when it cannot split). A chain taller than a page
    // is placed normally, like a paragraph chain that cannot be honored.
    if (row.keepNext && ri > chainUntil) {
      let k = ri
      let need = 0
      for (; k < rows.length && rows[k].keepNext; k++) need += rows[k].height
      chainUntil = k - 1
      const anchor = rows[k]
      const cut = !anchor
        ? 0
        : k < leadHeaderRows
          ? anchor.height
          : firstLegalCut(anchor, block.modernTableHeaders === true, contentH(), !!onRowSplit)
      need += cut
      // below a line whose note goes on nothing has room
      const notesPx =
        heightOf(marks.slice(ri, k).flat()) + (anchor ? headNotesPx(anchor, marks[k], cut) : 0)
      if (fits(need, notesPx)) col.keep(need)
      else if (!stuck() && need + repeatH <= freshH(notesPx) + 0.01) {
        chainUntil = ri - 1
        ri = rowAfterTurn(ri, repeatH)
        continue
      }
    }

    if (!fits(row.height, leastOf(notes))) {
      const contentEnd =
        row.contentBottom !== undefined ? Math.min(row.contentBottom, row.height) : row.height
      // in-row page break (Word default): without cantSplit and with safe cut points,
      // place segment by segment at the cut points. If the first segment doesn't fit,
      // turn the page first (equivalent to pushing the whole row)
      // Word probe (2026-08-13): a plain first row has no special rule — it splits
      // like any row. Only tblHeader/cantSplit rows push whole. Over-page header/
      // cantSplit rows Word overflow-clips instead; we split them (DOM clipping is
      // costly) — a deliberate deviation.
      // Declared atLeast height is reserved space, not breakable content: when
      // the declared minimum overflows the page remainder, Word starts the row
      // on a fresh page instead of splitting into the remainder (near-empty
      // TOC pages, prod100r3/50; Word probe 2026-08-23). Rows taller than a
      // full page still split afterwards — from the fresh page.
      const keepWhole = vertical
        ? row.height <= contentH() - repeatH + 0.01
        : (row.cantSplit || (row.isHeader && ri < leadHeaderRows)) &&
          row.height <= contentH() + 0.01
      const higher = row.height > contentH() + 0.01
      const cuts = row.cutYs ?? []
      const splits = !!row.cells && !!onRowSplit
      // what is kept whole is cut all the same where no page holds it: the first can be lower
      // than the later ones
      const pushes =
        keepWhole ||
        (!vertical && (row.minHPx ?? 0) > remain() + 0.01) ||
        (!higher && !cuts.length && !splits)
      const nextHolds = row.height <= freshH(leastOf(notes)) + 0.01
      // an empty first page too low for it stays empty
      if (pushes && (!stuck() || (nextHolds && !fits(row.height)))) {
        ri = rowAfterTurn(ri, repeatH, nextHolds ? row.height : undefined)
        continue
      }
      // Vertical notes follow the mark's measured offset, so their cells break together where the
      // lines of all cells leave an edge often enough.
      const edges = [0, ...(row.cutYs ?? []), row.height]
      const together =
        vertical &&
        notes.length > 0 &&
        edges.every((y, i) => !i || y - edges[i - 1]! <= col.fresh(true, rowCursor) - repeatH)
      if (row.cells && onRowSplit && !together) {
        const turn = (placed: number, marked: Note[], y: number) => {
          place(placed, marked)
          turnTo(rowCursor + y, repeatH, lineNeed, 0)
        }
        const lineNeed = Math.max(0, ...row.cells.flatMap((c) => c.lines.map(([a, b]) => b - a)))
        const widow = block.modernTableHeaders === true
        const plan = planRowSplit(row, notes, room, contentH(), turn, stuck, widow)
        if (plan === 'nofit' && !stuck()) {
          ri = rowAfterTurn(ri, repeatH)
          continue
        }
        if (plan && plan !== 'nofit') {
          place(plan.lastFragment, plan.notes)
          if (plan.target > row.height + 0.5) onRowFill?.(ri, plan.target, plan.target - row.height)
          if (plan.rules.length > 0)
            onRowSplit(
              ri,
              plan.rules.map((r) => ({ ...r, from: r.from + rowCursor })),
            )
          done(ri)
          continue
        }
      }
      let segTurns = 0
      let lastTurnPrev = 0
      const segNotes = (from: number, to: number) =>
        notes.filter(({ y }) => y >= from && (y < to || to >= contentEnd))
      const placeSegments = (bounds: number[]) => {
        let prev = 0
        for (const cut of bounds) {
          const seg = cut - prev
          if (seg <= 0.5) continue
          const marked = () => segNotes(prev, cut)
          const turnHere = () => {
            turnTo(
              rowCursor + prev,
              repeatH,
              Math.min(cut - prev, contentH() - repeatH),
              leastOf(marked()),
            )
            segTurns++
            lastTurnPrev = prev
          }
          while (!fits(cut - prev, leastOf(marked())) && !stuck()) turnHere()
          // higher than an empty page: cut where the page ends
          while (!fits(cut - prev, leastOf(marked())) && cut - prev > remain() && remain() >= 1) {
            const [first] = marked()
            const above = room(leastOf(marked()))
            const part = above >= 1 && first && first.y < prev + above ? above : remain()
            place(part, segNotes(prev, prev + part))
            prev += part
            turnHere()
          }
          place(cut - prev, marked())
          prev = cut
        }
        return prev
      }
      // the first segment not fitting is a whole push of the row's head: under
      // the header rule it takes the header block along
      const firstSegment = (bounds: number[]) => bounds.find((c) => c > 0.5) ?? 0
      const headTurns = (bounds: number[]) =>
        (!vertical || retractable) &&
        !fits(firstSegment(bounds), leastOf(segNotes(0, firstSegment(bounds)))) &&
        !stuck()
      // Word probe 2026-08-27 (kr_fill_repro): when a declared-height (atLeast
      // trHeight) row splits across pages, the continuation fragment honors the
      // full declared height again as its own minimum — Word lays the row out
      // afresh on the new page with the same trPr. Stretch the bookkeeping and
      // report the row's target total so the DOM tr can be patched to match.
      // The target derives from the content bands (decoration-independent) and
      // is re-emitted on every measure: a previously patched row keeps its
      // decoration instead of oscillating with an edge-triggered report.
      const continuationFill = () => {
        if (segTurns === 0 || row.minHPx === undefined || !onRowFill) return
        const want = Math.min(row.minHPx, contentH())
        const contentB = Math.min(row.contentBottom ?? row.height, row.height)
        const target = lastTurnPrev + Math.max(contentB - lastTurnPrev, want)
        const extra = target - row.height
        if (extra > 0.5) place(Math.min(extra, remain()), undefined, extra)
        // report the content-derived target as-is: it never undercuts the row's
        // own declared-height style (target >= the declared minimum by
        // construction), and a stale taller patch shrinks back after edits
        onRowFill(ri, target)
      }
      // Only rows taller than a page get their declared-height fill clipped to the
      // page remainder (Word truncates over-tall rows within the page). Page-sized
      // rows keep the fill glued to the last segment: a clipped fill would desync
      // bookkeeping from DOM height, leaking shading/empty rows past the page edge.
      const filled = !vertical && (higher || !cuts.length) ? contentEnd : row.height
      if (!vertical || cuts.length > 0) {
        // Natural inter-band cuts are preferred; a segment higher than a page (a fixed-height
        // row with one text band) is cut where each page ends.
        const bounds = [...cuts.filter((c) => c < filled - 0.01), filled]
        if (headTurns(bounds)) {
          ri = rowAfterTurn(ri, repeatH)
          continue
        }
        const fill = row.height - placeSegments(bounds)
        if (fill > 0.5) place(Math.min(fill, remain()), undefined, fill)
        if (!vertical) continuationFill()
        done(ri)
        continue
      }
    }
    place(row.height, notes)
    done(ri)
  }
}
