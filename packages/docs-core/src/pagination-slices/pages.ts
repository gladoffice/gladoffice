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
  /** The room of the page that opens when this one turns; `notes`: beside a footnote. */
  fresh: (notes?: boolean) => number
  turn: (y: number, headerH?: number, headerTop?: number) => void
  /** The next `h` px were found to have room together. */
  keep: (h: number) => void
  /** What was placed is `px` higher than measured: all below it in the column comes to stand so
   *  much further down. */
  moves: (px: number) => void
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
    /** the height of all its footnotes */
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
    /** how much further down than measured the end of the column comes to stand */
    moved: 0,
    /** the same of what hangs below the last floating block */
    stackMoved: 0,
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
    /** how much higher than in the flow the page's floating tables stand: one that hangs below
     *  a table of a page before has nothing above it here */
    floatLift: 0,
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
  /** Columns are filled one after the other, the notes stand below them all. */
  const reserve = () => (s.colCount > 1 && !blank() ? (reserves[pages.length - 1] ?? 0) : 0)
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
      page.notes.push({ block, mark, fromPx, toPx, ...(onward ? { onward } : {}) })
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
      s.textEnd = Math.max(
        s.textEnd,
        s.regionTop + s.used - spacePx - (tableRows ? 0 : lineLeadPx),
      )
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
    s.used = headerH
    s.kept = 0
    s.stackMoved -= s.moved
    s.moved = 0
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
  }

  /** The parts of floating tables that the closing page shows apart from its text: those that end
   *  below it, and those behind a cut or elsewhere than in the flow. The text's windows leave such a table out, so every part
   *  of it on the page is a piece. */
  const closePage = (end: number) => {
    const page = lastPage()
    if (!page) return
    const entries = page.regions.flatMap((region) => region.entries)
    const endOf = (entry: ColEntry) => entries[entries.indexOf(entry) + 1]?.y ?? end
    // balancing gives a region new columns
    for (const portion of page.portions)
      if (!entries.includes(portion.entry))
        portion.entry = entries.findLast(({ y }) => y <= portion.from + 0.5) ?? entries[0]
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
    Object.assign(s, { regionTop: 0, textEnd: 0, tableEnd: 0, notesPx: 0, wanted: 0 })
    Object.assign(s, { floatLift: 0, boxBottom: 0, pageBandBottom: 0 })
    s.waiting = s.waiting.map((note) => ({ ...note, onward: true }))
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
  /** as the state was before the block that turned to the open page */
  type Before = { restore: () => void; bi: number; page?: Before }
  let beforePage: Before | undefined
  let beforeBlock: Before | undefined
  let again: Before | undefined

  const startPage = (y: number, section: number, headerH = 0, headerTop = 0) => {
    // a footnote marked in a later column found the ones before it full to the foot
    const index = pages.length - 1
    if (index >= 0 && s.colCount > 1 && !again && beforePage) {
      const kept = Math.min(s.wanted, s.contentH / 2)
      if (kept > (reserves[index] ?? 0) + 0.5) {
        reserves[index] = kept
        again = beforePage
      }
    }
    if (!again) beforePage = beforeBlock
    // a section's footnotes end before another one's page
    while (s.waiting.length > 0 && lastPage() && lastPage().section !== section && !runaway)
      openPage(y, lastPage().section)
    openPage(y, section, headerH, headerTop)
  }
  const newColumn = (y: number, section: number, headerH = 0, headerTop = 0) => {
    if (s.colIdx + 1 >= s.colCount) return startPage(y, section, headerH, headerTop)
    s.colIdx += 1
    pushColumn(y, headerH, headerTop)
  }
  const fresh = (notes = false) => {
    const { height } = pageRoom(blocks[s.bi]?.top ?? s.pageStart, s.section)
    return height - (notes ? sepPx() : 0)
  }

  /** px down the page of flow Y `y` in the open column */
  const pageY = (y: number, moved = s.moved) => {
    const entry = lastRegion().entries.at(-1)!
    return s.regionTop + (entry.repeatHeader?.height ?? 0) + moved + y - entry.y
  }

  /** flow Y where the text before block `bi` ends */
  const textBottom = (bi: number) => {
    while (blocks[--bi]?.floated);
    const text = blocks[bi]
    return text ? text.top + text.height - (text.footnoteExtraPx ?? 0) : 0
  }
  /** flow Y of the text that goes on beside or below block `bi`, wherever an earlier pass moved
   *  it behind the parts of a split table */
  const textTop = (bi: number) => {
    let i = bi + 1
    while (blocks[i]?.floated) i++
    const next = blocks[i]
    const top = next ? next.top - (next.carryAppliedPx ?? 0) : textBottom(bi)
    return Math.max(top, lastRegion().entries.at(-1)!.y)
  }

  /** a floating block hangs below the one before or stands beside the text */
  const floatMoved = (bi: number) => {
    const { top } = blocks[bi]
    return top > Math.max(textBottom(bi), lastRegion().entries.at(-1)!.y) + 0.5 ? s.stackMoved : s.moved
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
      (s.wanted > 0 ? blank() && s.tableEnd <= 0.01 : blank() || room() >= fresh() - 0.01),
    keep: (h: number) => {
      s.kept = s.used + h
    },
    moves: (px: number) => {
      s.moved += px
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
    /** Floating block `bi` stands, `dy` px below its place in the flow. */
    shifted: (bi: number, dy: number) => {
      s.stackMoved = floatMoved(bi) + dy - (blocks[bi].dyAppliedPx ?? 0)
    },
    /** Text begins behind floating tables: beside the last part of a split one, whatever an
     *  earlier pass said. */
    goOn: (bi: number) => {
      s.moved += textTop(bi - 1) - blocks[bi].top
    },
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
    /** px down the page of floating block `bi` */
    floatY: (bi: number) => {
      const { top } = blocks[bi]
      const next = textTop(bi)
      const y = pageY(top, floatMoved(bi))
      const textY = Math.min(top, next)
      const entry = lastRegion().entries.at(-1)!
      const left = [...s.past, ...lastPage().portions.filter((p) => p.entry !== entry)]
      const above = Math.max(...left.map(({ to }) => to))
      if (above > textY + s.moved && top + floatMoved(bi) >= above - 0.5) s.floatLift ||= above - textY - s.moved
      return Math.max(pageY(textY), y - s.floatLift)
    },
    /** Tells the page of a part of a floating table. */
    stands: (portion: Omit<TablePortion, 'entry'>) => {
      lastPage().portions.push({ ...portion, entry: lastRegion().entries.at(-1)! })
      s.tableEnd = Math.max(s.tableEnd, portion.y + portion.to - portion.from)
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
      if (again) {
        bi = again.bi
        again.restore()
        beforePage = again.page
        again = undefined
      }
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
    /** The pages, the last one closed at flow Y `end`. */
    finish: (end: number): PageSlice[] => {
      // a table an earlier page showed may reach below the last line
      const text = s.past.length > 0 && blocks.findLast(({ floated }) => !floated)
      if (text) end = Math.max(s.pageStart, text.top + text.height - (text.footnoteExtraPx ?? 0))
      while (s.waiting.length > 0 && !runaway) openPage(end, lastPage().section)
      closePage(end)
      return pageOutput(pages, end, resume?.block)
    },
  }
}
