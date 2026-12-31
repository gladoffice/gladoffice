// SPDX-License-Identifier: Apache-2.0
// The open page: its columns, its footnotes, its floating tables, and when it turns
// (docs/spec/docs-page-pieces.md, The model)
import { FOOTNOTE_SEPARATOR_H } from '../line-metrics'
import type { BlockBox, PageSlice, SectionGeom, SliceOutputs } from '../pagination-types'
import type { ColEntry } from './balance'
import { heightOf, type Note } from './notes'
import { pageOutput, type SlicedPage, type TablePortion } from './page-output'
import type { SliceResume } from './sectioned'

/** What placing a block needs of the open column. */
export interface Column {
  /** its room for text above `morePx` of footnotes beside those the page has; below 0 where the
   *  page cannot begin such a note any more */
  room: (morePx?: number) => number
  fits: (h: number, morePx?: number) => boolean
  /** Puts `h` px of text there, whether they fit or not, and its footnotes at the foot of the
   *  page or behind those that wait for it. The last `spacePx` of the text are blank. */
  place: (h: number, notes?: Note[], spacePx?: number) => void
  /** Whether turning gives no more room: what does not fit here fits nowhere. */
  stuck: () => boolean
  /** The room of the page that opens when this one turns, at flow Y `y` if not before the block;
   *  `notes`: beside a footnote. */
  fresh: (notes?: boolean, y?: number) => number
  turn: (y: number, headerH?: number, headerTop?: number) => void
  /** The next `h` px were found to have room together. */
  keep: (h: number) => void
  /** Before a row of a table: the row to go on with, an earlier one where a page is laid out again,
   *  or none of this table. A table without this is laid out again from its first row. */
  beforeRow?: (row: RowState, notesPx: number) => RowState | undefined
}

/** A table before its row `ri`. */
export interface RowState {
  ri: number
  /** flow Y of the row */
  rowCursor: number
  placedHeader: boolean
  /** the last row of a kept run that was asked for together */
  chainUntil: number
  /** whether the header may still leave the page with the first row below it, by `dropHeader` */
  retractable: boolean
  dropHeader: () => void
}

export type Pages = ReturnType<typeof openPages>

export function openPages(
  blocks: BlockBox[],
  geoms: SectionGeom[],
  first: number,
  out?: SliceOutputs,
  resume?: SliceResume,
) {
  const geomOf = (section: number) => geoms[Math.max(0, Math.min(section, geoms.length - 1))]
  const colsOf = (section: number) => Math.max(1, geomOf(section).cols ?? 1)
  const pages: SlicedPage[] = []
  const lastPage = () => pages[pages.length - 1]
  const lastRegion = () => lastPage().regions.at(-1)!
  /** flow Y where a section began below the top of a page it does not own: its later pages are
   *  not its "first page" (Word ties titlePg to the page a section starts on, and that page keeps
   *  the host section's header/footer) */
  const midPageStart = new Map<number, number>()
  /** by page, the room kept for footnotes marked in a later column than the first */
  const reserves: number[] = []

  const s = {
    /** the section of the block being placed; the page belongs to the one it opened with */
    section: first,
    /** index of the block being placed */
    bi: 0,
    /** the height of all its footnotes, or its row's */
    blockNotesPx: 0,
    pageStart: 0,
    contentH: 1,
    /** all below: px down the page's text area */
    regionTop: 0,
    /** first block of the region: balancing walks from there */
    regionStartBi: 0,
    /** an explicit column break keeps the region from being balanced */
    regionBroke: false,
    colCount: 1,
    colIdx: 0,
    /** the height used in the open column, a repeated header with it */
    used: 0,
    /** how far down the column goes what was found to have room together */
    kept: 0,
    /** the most that a column of the region before it has used */
    deepest: 0,
    /** px down the page where the column's last floating block begins and ends: the next one hangs
     *  below it */
    stackTop: 0,
    stackBottom: 0,
    /** whether the column holds more than that header */
    touched: false,
    /** where the text of the page's columns ends, and where its floating tables do */
    textEnd: 0,
    tableEnd: 0,
    notesPx: 0,
    /** the footnotes that have not begun or not ended, in their order */
    waiting: [] as Note[],
    /** the room at the foot that a note marked in a later column was refused for want of */
    wanted: 0,
    /** floating tables of the pages before that reach below the open page's start */
    past: [] as TablePortion[],
    /** flow bottom of the page's boxes that no piece shows: a forced turn starts below them */
    boxBottom: 0,
    /** the same of a box that ran over the end of the page */
    spilledBox: 0,
    /** flow bottom of the page's last page-band float: CSS stacks the next one below it */
    pageBandBottom: 0,
    anyContent: false,
    /** the breaks behind the last block */
    pendingBreak: false,
    pendingForce: false,
    pendingExtraBreaks: 0,
    pendingColBreak: false,
  }

  // A document legitimately needs at most a few column turns per block (forced breaks, line/row
  // splits): far beyond that a placement loop has stopped converging. Everything then "fits" and
  // piles onto the current page instead of looping forever.
  const maxTurns = Math.max(65536, blocks.length * 8)
  let turns = 0
  let runaway = false

  const sepPx = () => geomOf(lastPage().section).noteSepPx ?? FOOTNOTE_SEPARATOR_H
  /** the foot of the page that `more` px of footnotes beside its own take */
  const footPx = (more: number) => {
    const px = s.notesPx + more
    return px > 0 ? px + sepPx() : 0
  }
  /** Each column of vertical text has its notes at its own end, as a page has. */
  const ownNotes = () => s.colCount > 1 && !!geomOf(lastPage().section).vertical
  /** Columns are filled one after the other, the notes stand below them all. */
  const reserve = () =>
    s.colCount > 1 && !blank() && !ownNotes() ? (reserves[pages.length - 1] ?? 0) : 0
  const room = (more = 0) => {
    if (more > 0) {
      const foot = footPx(more)
      if (s.waiting.length > 0 || Math.max(s.textEnd, s.tableEnd) + foot > s.contentH + 0.01) {
        s.wanted = footPx(heightOf(s.waiting) + Math.max(more, s.blockNotesPx))
        return -1
      }
    }
    const free = s.contentH - footPx(more) - s.regionTop - s.used
    const limit = s.contentH - reserve() - s.regionTop
    return Math.min(free, Math.max(limit, s.kept) - s.used)
  }
  const fits = (h: number, more = 0) => runaway || h <= room(more) + 0.01
  const blank = () => s.colIdx === 0 && s.regionTop <= 0.01 && !s.touched && s.notesPx <= 0.01

  /** Puts what waits at the foot of the page, as far as there is room below its text. */
  const pour = () => {
    const page = lastPage()
    while (s.waiting.length > 0) {
      const [note, ...behind] = s.waiting
      const { block, mark, fromPx = 0, height, lineEndsPx, onward } = note
      const free = s.contentH - Math.max(s.textEnd, s.tableEnd) - s.notesPx - sepPx()
      // a page with nothing else on it takes at least a line
      const bare = s.textEnd <= 0.01 && s.tableEnd <= 0.01 && s.notesPx <= 0.01
      const end = fromPx + height
      let toPx = end
      if (height > free + 0.5) {
        const ends = lineEndsPx?.filter((at) => at > fromPx + 0.5 && at < end - 0.5) ?? []
        toPx = ends.filter((at) => at - fromPx <= free + 0.5).at(-1) ?? fromPx
        if (toPx <= fromPx && bare) toPx = ends[0] ?? end
        s.wanted = footPx(heightOf(s.waiting))
      }
      if (toPx <= fromPx) return
      const band = ownNotes() && s.colIdx ? { band: s.colIdx } : {}
      page.notes.push({ block, mark, fromPx, toPx, ...(onward ? { onward } : {}), ...band })
      s.notesPx += toPx - fromPx
      s.waiting = toPx < end ? [{ ...note, fromPx: toPx, height: end - toPx }, ...behind] : behind
      if (toPx < end) return
    }
  }

  const place = (h: number, notes?: Note[], spacePx = 0) => {
    const { tableRows, lineLeadPx = 0 } = blocks[s.bi] ?? {}
    s.wanted = 0
    s.used += h
    s.touched = true
    s.anyContent = true
    // the page's last line only needs its single-spacing extent (Word)
    if (h > spacePx + 0.01)
      s.textEnd = Math.max(s.textEnd, s.regionTop + s.used - spacePx - (tableRows ? 0 : lineLeadPx))
    if (!notes?.length) return
    s.waiting = [...s.waiting, ...notes]
    pour()
  }

  const pushColumn = (y: number, headerH: number, headerTop: number) => {
    if (++turns > maxTurns && !runaway) {
      runaway = true
      console.warn(
        `[pagination] column-turn limit ${maxTurns} exceeded at y=${y}; placing remaining content without page breaks`,
      )
    }
    lastRegion().entries.push({
      y,
      ...(headerH > 0 ? { repeatHeader: { top: headerTop, height: headerH } } : {}),
    })
    s.deepest = Math.max(s.deepest, s.used)
    s.used = headerH
    s.kept = 0
    s.stackTop = s.regionTop
    s.stackBottom = s.regionTop
    s.touched = false
    if (headerH > 0) s.textEnd = Math.max(s.textEnd, s.regionTop + headerH)
  }
  /** Opens a region at `regionTop`, with the columns of its section. */
  const openRegion = (y: number, section: number, headerH = 0, headerTop = 0) => {
    s.colCount = colsOf(section)
    s.colIdx = 0
    s.regionStartBi = s.bi
    s.regionBroke = false
    lastPage().regions.push({
      top: s.regionTop,
      height: Math.max(s.contentH - s.regionTop, 1),
      section,
      cols: s.colCount,
      entries: [],
    })
    pushColumn(y, headerH, headerTop)
    s.deepest = 0
  }

  /** The parts of floating tables that the closing page shows apart from its text: those that end
   *  below it, and those behind a cut or elsewhere than in the flow. The text's windows leave such
   *  a table out, so every part of it on the page is a piece. */
  const closePage = (end: number) => {
    const page = lastPage()
    if (!page) return
    const entries = page.regions.flatMap((region) => region.entries)
    const endOf = (entry: ColEntry) => entries[entries.indexOf(entry) + 1]?.y ?? end
    // balancing gives a region new columns
    for (const portion of page.portions)
      if (!entries.includes(portion.entry))
        portion.entry = entries.filter(({ y }) => y <= portion.from + 0.5).at(-1) ?? entries[0]
    const apart = page.portions.filter((p) => p.apart || p.to > endOf(p.entry) + 0.5)
    const hides = new Set([...s.past, ...apart].map(({ block }) => block))
    page.hides = [...hides]
    s.past = [...s.past, ...page.portions].filter(({ to }) => to > end + 0.5)
    page.portions = page.portions.filter(({ block }) => hides.has(block))
  }
  /** A block of a section other than the page's opens that section's first page, which has its own
   *  header, unless the section began further up on this page. */
  const pageRoom = (y: number, section: number, before = lastPage()?.section) => {
    const { contentHeight, firstContentHeight } = geomOf(section)
    const continued = (midPageStart.get(section) ?? Infinity) < y - 0.5
    const isFirst =
      !continued && (before === undefined ? (resume?.firstOfSection ?? true) : before !== section)
    return {
      continued,
      height: Math.max((isFirst ? firstContentHeight : undefined) ?? contentHeight, 1),
    }
  }
  const noNotesYet = () => {
    Object.assign(s, { textEnd: 0, tableEnd: 0, notesPx: 0, wanted: 0 })
    s.waiting = s.waiting.map((note) => ({ ...note, onward: true as const }))
  }
  const openPage = (y: number, section: number, headerH = 0, headerTop = 0) => {
    // the next page starts below a box that ran over the end of this one, or the
    // preview's window would cut the box and draw it again
    y = Math.max(y, s.spilledBox)
    s.spilledBox = 0
    closePage(y)
    const { continued, height } = pageRoom(y, section)
    if (!continued) midPageStart.delete(section)
    s.pageStart = y
    s.contentH = height
    pages.push({
      section,
      regions: [],
      notes: [],
      portions: [],
      hides: [],
      ...(continued ? { continued: true } : {}),
    })
    Object.assign(s, { regionTop: 0, boxBottom: 0, pageBandBottom: 0 })
    noNotesYet()
    openRegion(y, section, headerH, headerTop)
    pour()
  }

  /** Everything as it is now; the function it gives goes back there, as often as it is called. */
  const save = () => {
    const state = { ...s }
    const count = pages.length
    const copy = (page: SlicedPage): SlicedPage => ({
      ...page,
      regions: page.regions.map((region) => ({ ...region, entries: [...region.entries] })),
      notes: [...page.notes],
      portions: page.portions.map((portion) => ({ ...portion })),
    })
    const page = copy(lastPage())
    const begun = new Map(midPageStart)
    const patches = Object.values(out ?? {}).filter((list) => Array.isArray(list)) as unknown[][]
    const lengths = patches.map((list) => list.length)
    return () => {
      Object.assign(s, state)
      pages.length = count
      pages[count - 1] = copy(page)
      midPageStart.clear()
      begun.forEach((y, section) => midPageStart.set(section, y))
      patches.forEach((list, i) => (list.length = lengths[i]))
    }
  }
  /** as the state was before the block, or the row, that turned to the open page */
  type Before = { restore: () => void; bi: number; row?: RowState; page?: Before }
  let beforePage: Before | undefined
  let beforeBlock: Before | undefined
  let again: Before | undefined
  /** the row a table goes on with */
  let within: RowState | undefined
  const goBack = ({ restore, bi, row, page }: Before) => {
    restore()
    beforePage = page
    again = undefined
    within = row
    return bi
  }

  const nextColumn = (y: number, headerH = 0, headerTop = 0) => {
    const own = ownNotes()
    s.colIdx += 1
    if (own) noNotesYet()
    pushColumn(y, headerH, headerTop)
    if (own) pour()
  }
  /** Places the rest of the notes behind the text, which ends at flow Y `y`. */
  const endNotes = (y: number) => {
    while (s.waiting.length > 0 && !runaway)
      if (ownNotes() && s.colIdx + 1 < s.colCount) nextColumn(y)
      else openPage(y, lastPage().section)
  }
  const startPage = (y: number, section: number, headerH = 0, headerTop = 0) => {
    // a footnote marked in a later column found the ones before it full to the foot
    const index = pages.length - 1
    if (
      index >= 0 &&
      s.colCount > 1 &&
      !ownNotes() &&
      !again &&
      beforePage &&
      turns < maxTurns / 2
    ) {
      const kept = Math.min(s.wanted, s.contentH / 2)
      if (kept > (reserves[index] ?? 0) + 0.5) {
        reserves[index] = kept
        again = beforePage
      }
    }
    if (!again) beforePage = beforeBlock
    // a section's footnotes end before another one's page
    if (lastPage() && lastPage().section !== section) endNotes(y)
    openPage(y, section, headerH, headerTop)
  }
  const newColumn = (y: number, section: number, headerH = 0, headerTop = 0) => {
    if (s.colIdx + 1 >= s.colCount) return startPage(y, section, headerH, headerTop)
    nextColumn(y, headerH, headerTop)
  }
  const fresh = (notes = false, y = blocks[s.bi]?.top ?? s.pageStart) => {
    const { height } = pageRoom(y, s.section)
    return height - (notes ? sepPx() : 0)
  }

  /** px down the page of flow Y `y` in the open column */
  const pageY = (y: number) => {
    const entry = lastRegion().entries.at(-1)!
    return s.regionTop + (entry.repeatHeader?.height ?? 0) + y - entry.y
  }

  /** flow Y where the text before block `bi` ends */
  const textBottom = (bi: number) => {
    while (blocks[--bi]?.floated);
    const text = blocks[bi]
    return text ? text.top + text.height - (text.footnoteExtraPx ?? 0) : 0
  }
  /** flow Y of block `bi` or, further up, of the text that goes on beside or below it, wherever an
   *  earlier pass moved it behind the parts of a split table; never above the open column */
  const textTop = (bi: number) => {
    let i = bi + 1
    while (blocks[i]?.floated) i++
    const next = blocks[i]
    const top = next ? next.top - (next.carryAppliedPx ?? 0) : textBottom(bi)
    return Math.max(Math.min(blocks[bi].top, top), lastRegion().entries.at(-1)!.y)
  }

  const startOf = (page: SlicedPage) => page.regions[0].entries[0].y
  /** whether a page before the open one shows the flow from `top` to `bottom` whole, and in it the
   *  table before block `bi` */
  const passed = (bi: number, top: number, bottom: number) => {
    let i = pages.length - 1
    while (i > 0 && top < startOf(pages[i]) - 0.01) i--
    if (i === pages.length - 1 || pages[i].hides.includes(bi - 1)) return false
    return bottom <= startOf(pages[i + 1]) + 0.01
  }

  if (resume?.continued) midPageStart.set(resume.section, -Infinity)
  openPage(resume?.y ?? 0, first)

  return {
    s,
    pages,
    lastPage,
    lastRegion,
    geomOf,
    colsOf,
    room,
    fits,
    place,
    blank,
    fresh,
    // a footnote without room beside the columns or a table before has it on the next page
    stuck: () =>
      !s.touched &&
      (s.wanted > 0
        ? (ownNotes() ? s.notesPx <= 0.01 : blank()) && s.tableEnd <= 0.01
        : blank() || room() >= fresh(false, lastRegion().entries.at(-1)!.y) - 0.01),
    keep: (h: number) => {
      s.kept = s.used + h
    },
    startPage,
    newColumn,
    openRegion,
    save,
    isRunaway: () => runaway,
    /** where a forced turn at `y` starts: never above what the page shows, or its own start */
    breakY: (y: number) => Math.max(y, s.boxBottom, s.pageStart),
    pageY,
    textTop,
    passed,
    /** the height of the region above the footnotes */
    limit: () => s.contentH - footPx(0) - s.regionTop,
    /** the open page holds a floating table or picture */
    holdsFloat: () => lastPage().portions.length > 0,
    sectionBeginsAt: (section: number, y: number) => midPageStart.set(section, y),
    /** Closes a region whose columns end at `bottom`, all of them. */
    closeRegion: (bottom: number) => {
      s.regionTop = bottom
      s.textEnd = bottom
    },
    /** px down the page of floating block `bi`, as CSS stacks it: not above the end of the text
     *  before it, and below the last floating block unless it has room beside that one. What was
     *  placed says so, not where an earlier pass had put the block. */
    floatY: (bi: number) => {
      let before = bi - 1
      while (before >= 0 && !blocks[before].floated) before--
      const { top = 0, height = 0, footnoteExtraPx = 0, dyAppliedPx = 0 } = blocks[before] ?? {}
      const beside = blocks[bi].top < top + dyAppliedPx + height - footnoteExtraPx - 0.5
      return Math.max(s.regionTop + s.used, beside ? s.stackTop : s.stackBottom)
    },
    /** The endnotes begin below the text of the open column and its floating tables. */
    endnotesFrom: (spacePx: number) => {
      const below = s.stackBottom - s.regionTop
      if (below > s.used) s.touched = true
      s.used = Math.max(s.used, below)
      lastRegion().entries.at(-1)!.endnotesY = s.used + spacePx
    },
    /** Tells the page of a part of a floating table. */
    stands: (portion: Omit<TablePortion, 'entry'>) => {
      lastPage().portions.push({ ...portion, entry: lastRegion().entries.at(-1)! })
      s.stackTop = portion.y
      s.stackBottom = Math.max(s.stackBottom, portion.y + portion.to - portion.from)
      s.tableEnd = Math.max(s.tableEnd, s.stackBottom)
    },
    /** The repeated header of the open column belongs to a floating table: the text beside it
     *  begins at the top. */
    dropHeader: () => {
      const { entries } = lastRegion()
      const old = entries.at(-1)!
      const entry = { y: old.y }
      entries[entries.length - 1] = entry
      for (const portion of lastPage().portions) if (portion.entry === old) portion.entry = entry
    },
    /** Before block `bi`: the block to go on with, an earlier one where a page is laid out again
     *  with more room at its foot. */
    nextBlock: (bi: number) => {
      within = undefined
      if (again) bi = goBack(again)
      s.bi = bi
      if (bi < blocks.length) {
        const block = blocks[bi]
        s.blockNotesPx = block.footnoteExtraPx ?? 0
        if (s.colCount > 1 || colsOf(block.section ?? s.section) > 1)
          beforeBlock = { restore: save(), bi, page: beforePage }
        beforePage ??= beforeBlock
      }
      return bi
    },
    /** set where the block is a table that goes on in the middle */
    within: () => within,
    beforeRow: (row: RowState, notesPx: number) => {
      if (again) {
        if (again.bi !== s.bi || !again.row) return undefined
        goBack(again)
        row = within!
      }
      s.blockNotesPx = notesPx
      if (s.colCount > 1) beforeBlock = { restore: save(), bi: s.bi, row, page: beforePage }
      return row
    },
    /** The pages, the last one closed at flow Y `end`. */
    finish: (end: number): PageSlice[] => {
      // a table an earlier page showed may reach below the last line
      if (s.past.length > 0 && blocks.some(({ floated }) => !floated))
        end = Math.max(s.pageStart, textBottom(blocks.length))
      endNotes(end)
      closePage(end)
      // a table beside one that is cut stands on a later page than in the flow
      pages.forEach(({ portions }, i) => {
        for (const { block, from } of portions)
          for (let j = i; j > 0 && from < startOf(pages[j]) - 0.5; j--)
            if (!pages[j - 1].hides.includes(block)) pages[j - 1].hides.push(block)
      })
      return pageOutput(pages, end, resume?.block)
    },
  }
}
