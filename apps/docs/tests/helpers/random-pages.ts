// SPDX-License-Identifier: Apache-2.0
// Laid-out documents without a browser, and what a reader would find wrong with their pages
// (docs/spec/docs-page-pieces.md, The property)
import { FOOTNOTE_SEPARATOR_H } from '@gladoffice/docs-core/line-metrics'
import {
  appendEndnotesBlock,
  computeSectionedSlicesF2,
  resumeAt,
  sectionFirstPages,
  sliceWithLineSplit,
  windowSelector,
  type BlockBox,
  type PageNoteItem,
  type PageSlice,
  type RowCellBox,
  type SectionGeom,
  type SliceOutputs,
  type TableRowBox,
} from '@gladoffice/docs-core/pagination'
import { endnoteColumns } from '../../src/renderer/last-page-footnotes'
import { splitCarries } from '../../src/renderer/pagination-block-patches'
import { bodyWindowHeight, tableWindows } from '../../src/renderer/pagination-preview-model'

const NOTE_LINE = 15

/** a footnote: which line, or which row (and which line of which cell), marks it */
export interface Mark {
  line: number
  height: number
  cell?: number
  cellLine?: number
}
export type Flags = Partial<
  Pick<
    BlockBox,
    | 'breakBefore'
    | 'breakAfter'
    | 'colBreakBefore'
    | 'keepNext'
    | 'keepLines'
    | 'widowControl'
    | 'spaceBeforePx'
    | 'spaceAfterPx'
    | 'emptyPara'
    | 'pageRelVyPx'
    | 'pageRelVAnchor'
    | 'modernTableHeaders'
  >
>
export type Row = Omit<TableRowBox, 'height'> & { height: number }
export interface Part {
  /** the heights of a paragraph's lines */
  lines?: number[]
  rows?: Row[]
  float?: boolean
  /** a floating table with room beside the one before it */
  beside?: boolean
  marks: Mark[]
  flags: Flags
  section: number
}
export interface Doc {
  parts: Part[]
  geoms: SectionGeom[]
  endnotes: number[]
}
interface Layout {
  doc: Doc
  blocks: BlockBox[]
  slices: PageSlice[]
  out: SliceOutputs
  total: number
  endnotes: { items: PageNoteItem[]; top: number } | null
}

const sum = (heights: number[]) => heights.reduce((all, height) => all + height, 0)
const noteLines = (height: number) =>
  Array.from({ length: Math.ceil(height / NOTE_LINE) - 1 }, (_, i) => (i + 1) * NOTE_LINE)
const newOutputs = (): SliceOutputs => ({
  rowFills: [],
  rowSplits: [],
  floatVShifts: [],
  floatFlows: [],
  floatSplits: [],
})

/** The flow as the canvas has it: text wraps beside a floating table, a later table stands below
 *  an earlier one, and the text after split ones moves down as far as the canvas moves it. Rows grow and text
 *  moves with what the slicer answers, until nothing changes. */
function layOut(
  doc: Doc,
  look?: (blocks: BlockBox[], slices: PageSlice[], out: SliceOutputs) => void,
): Layout | null {
  const state = doc.parts.map(() => ({
    carry: 0,
    dy: 0,
    flows: false,
    fills: new Map<number, [number, number]>(),
  }))
  for (let round = 0; round < 40; round++) {
    let flow = 0
    let floats = 0
    let lastFloat = 0
    let total = 0
    const blocks = doc.parts.map((part, i): BlockBox => {
      const { spaceBeforePx = 0, spaceAfterPx = 0 } = part.flags
      const rows = part.rows?.map((row, r) => {
        const [height, splitExtra] = state[i].fills.get(r) ?? [row.height, 0]
        return {
          ...row,
          height: Math.max(height, row.height),
          ...(splitExtra ? { splitExtra } : {}),
        }
      })
      const units = part.lines ?? rows!.map(({ height }) => height)
      const own = sum(units) + spaceBeforePx + spaceAfterPx
      const float = part.float && !state[i].flows
      if (!float) flow += state[i].carry
      const beside = part.beside && doc.parts[i - 1]?.float && !state[i - 1].flows
      const top = !float ? flow : beside ? lastFloat : Math.max(flow, floats)
      if (float) {
        lastFloat = top
        floats = Math.max(floats, top + state[i].dy + own)
      } else flow += own
      const carryAppliedPx = float ? 0 : state[i].carry
      total = Math.max(total, flow, floats)
      const notes = sum(part.marks.map(({ height }) => height))
      const lineTop = (line: number) => sum(units.slice(0, line))
      return {
        top,
        height: own + notes,
        section: part.section,
        ...part.flags,
        ...(part.lines && !part.flags.emptyPara
          ? { lineBoxes: units.map((height, l) => ({ offsetInBlock: lineTop(l), height })) }
          : {}),
        ...(rows ? { tableRows: rows } : {}),
        ...(part.float ? { floatTable: true } : {}),
        ...(float ? { floated: true } : {}),
        ...(carryAppliedPx ? { carryAppliedPx } : {}),
        ...(state[i].dy ? { dyAppliedPx: state[i].dy } : {}),
        ...(notes
          ? {
              footnoteExtraPx: notes,
              noteBands: part.marks.map(({ line, height, cell, cellLine }) => ({
                offset:
                  lineTop(line) +
                  2 +
                  (cell === undefined ? 0 : rows![line].cells![cell].lines[cellLine!][0]),
                height,
                lineEndsPx: noteLines(height),
                ...(cell === undefined ? {} : { at: { row: line, cell } }),
              })),
            }
          : {}),
      }
    })
    const items = doc.endnotes.map((height, no): PageNoteItem => ({
      no,
      id: String(no),
      text: '',
      height,
      lineEndsPx: noteLines(height),
    }))
    const end = appendEndnotesBlock(blocks, total, items, FOOTNOTE_SEPARATOR_H)
    total = end?.totalHeight ?? total
    const out = newOutputs()
    const slices = computeSectionedSlicesF2(blocks, doc.geoms, total, out)
    look?.(blocks, slices, out)
    let settled = true
    const answer = (i: number, key: 'carry' | 'dy', px: number) => {
      if (Math.abs(state[i][key] - px) > 0.5) settled = false
      state[i][key] = px
    }
    const tableAt = (top: number) => blocks.findIndex((b) => b.floatTable && b.top === top)
    const carries = splitCarries(blocks, out.floatSplits ?? [], tableAt)
    doc.parts.forEach((part, i) => {
      answer(i, 'carry', carries.get(i) ?? 0)
      const mine = <T extends { blockTop: number }>(patches: T[] = []) =>
        patches.filter(({ blockTop }) => blockTop === blocks[i].top)
      const flows = mine(out.floatFlows).length > 0
      if (flows !== state[i].flows) settled = false
      if (part.float && !state[i].flows) {
        answer(i, 'dy', (part.flags.pageRelVAnchor && mine(out.floatVShifts)[0]?.dyPx) || 0)
      } else if (part.rows) {
        const before = state[i].fills
        const fills = new Map(
          mine(out.rowFills).map(({ row, targetPx, extraPx = 0 }) => [
            row,
            [targetPx, extraPx] as [number, number],
          ]),
        )
        state[i].fills = fills
        part.rows.forEach(({ height }, r) => {
          const now = Math.max(fills.get(r)?.[0] ?? 0, height)
          if (Math.abs(now - Math.max(before.get(r)?.[0] ?? 0, height)) > 0.5) settled = false
        })
      }
      state[i].flows = flows
    })
    if (settled)
      return { doc, blocks, slices, out, total, endnotes: end && { items, top: end.top } }
  }
  return null
}

/** a stretch of the flow as a page draws it: `from` stands `y` px down the page */
interface Drawn {
  page: number
  col: number
  from: number
  to: number
  y: number
  /** one block alone, or the text without some */
  only?: number
  hides?: number[]
}

/** What the preview, print and PDF draw: PagePreview.svelte cuts with the same functions. */
function drawnOf({ slices, doc: { geoms } }: Layout): { windows: Drawn[]; caps: number[] } {
  const firsts = sectionFirstPages(slices)
  const caps = slices.map(({ section }, i) => {
    const { contentHeight, firstContentHeight } = geoms[section]
    return firsts[i] ? (firstContentHeight ?? contentHeight) : contentHeight
  })
  const windows = slices.flatMap((slice, page): Drawn[] => {
    const last = page === slices.length - 1
    const opts = { hasNotes: !!slice.notes?.length, seamExtend: 0 }
    const { hides } = slice
    const pieces = (tables: PageSlice['tables'], col: number, y = 0) =>
      (tables ?? []).flatMap((table) =>
        tableWindows(table)
          .slice(-1)
          .map(({ top }) => ({
            page,
            col,
            from: table.from,
            to: table.to,
            y: y + top,
            only: table.block,
          })),
      )
    if (!slice.regions) {
      const full = last
      const to = slice.start + bodyWindowHeight(slice, caps[page], { ...opts, full })
      return [
        { page, col: 0, from: slice.start, to, y: slice.repeatHeader?.height ?? 0, hides },
        ...pieces(slice.tables, 0),
      ]
    }
    let col = 0
    return slice.regions.flatMap((region, r) =>
      region.columns.flatMap((column, c) => {
        const full = last && r === slice.regions!.length - 1 && c === region.columns.length - 1
        const to = column.start + bodyWindowHeight(column, region.height, { ...opts, full })
        const y = region.top + (column.repeatHeader?.height ?? 0)
        col++
        return [
          { page, col, from: column.start, to, y, hides },
          ...pieces(column.tables, col, region.top),
        ]
      }),
    )
  })
  return { windows, caps }
}

/** what must not be cut, by where it stands in the flow */
interface Unit {
  block: number
  name: string
  top: number
  bottom: number
  /** the pages that may draw it, where a cut row moves it about */
  pages?: number[]
}

function unitsOf({ doc, blocks, slices, out }: Layout, pageOf: (y: number) => number): Unit[] {
  return doc.parts.flatMap((part, block): Unit[] => {
    const { spaceBeforePx = 0, emptyPara } = part.flags
    if (emptyPara) return []
    const dy = part.flags.pageRelVAnchor
      ? (out.floatVShifts!.find(({ blockTop }) => blockTop === blocks[block].top)?.dyPx ?? 0)
      : 0
    let y = blocks[block].top + dy + spaceBeforePx
    return (part.lines ?? part.rows!.map((_, r) => blocks[block].tableRows![r].height)).flatMap(
      (height, i): Unit[] => {
        const top = y
        y += height
        const { cells, cutYs = [] } = part.rows?.[i] ?? {}
        if (!cells) {
          const cuts = [0, ...cutYs, height]
          return cuts.slice(1).map((cut, c) => ({
            block,
            name: `${part.rows ? 'row' : 'line'} ${i}${cutYs.length ? `.${c}` : ''}`,
            top: top + cuts[c],
            bottom: top + cut,
          }))
        }
        const rules = out.rowSplits?.find(
          (s) => s.blockTop === blocks[block].top && s.row === i,
        )?.rules
        return cells.flatMap((cell, c) =>
          cell.lines.flatMap(([from, to], line): Unit[] => {
            const name = `row ${i} cell ${c} line ${line}`
            if (!rules) return [{ block, name, top: top + from, bottom: top + to }]
            const [first, last] = [cell.lines[0][0], cell.lines.at(-1)![1]]
            return [...new Set(rules.map((rule) => rule.from))].flatMap((at) => {
              // as a style sheet has it: all rules of the window, the last of a kind
              const window = windowSelector(slices, at)
              const own = rules
                .filter((r) => r.cell === c && r.child === 0)
                .filter((r) => windowSelector(slices, r.from) === window)
                .reverse()
              const clip = own.find((r) => r.clipTop !== undefined || r.clipBottom !== undefined)
              const { clipTop = 0, clipBottom = 0 } = clip ?? {}
              if (own.some(({ hide }) => hide)) return []
              if (from < first + clipTop - 1 || to > last - clipBottom + 1) return []
              const move = own.find(({ dy }) => dy !== undefined)?.dy ?? 0
              return [
                {
                  block,
                  name,
                  top: top + from + move,
                  bottom: top + to + move,
                  pages: [pageOf(at)],
                },
              ]
            })
          }),
        )
      },
    )
  })
}

/** Everything a reader would find wrong: what is lost, twice, cut, without room or out of order. */
function faultsOf(layout: Layout): string[] {
  const { doc, blocks, slices } = layout
  const faults: string[] = []
  const { windows, caps } = drawnOf(layout)
  const notesPx = slices.map(({ notes = [] }) => sum(notes.map((n) => n.toPx - n.fromPx)))
  const rooms = slices.map((slice, i) => {
    const sep = doc.geoms[slice.section].noteSepPx ?? FOOTNOTE_SEPARATOR_H
    return caps[i] - (notesPx[i] ? notesPx[i] + sep : 0)
  })
  // the text and its rows: windows of the flow do not overlap, so one page holds a cut's `from`
  const pageOf = (y: number) =>
    windows.find((w) => w.only === undefined && y + 0.5 >= w.from && y + 0.5 < w.to)?.page ?? -1
  const units = unitsOf(layout, pageOf)
  const filled = slices.map(() => 0)
  const names = (u: Unit) => `block ${u.block} ${u.name}`
  const placed = units.map((unit) => {
    const parts = windows.flatMap((w) => {
      if (w.only === undefined ? w.hides?.includes(unit.block) : w.only !== unit.block) return []
      if (unit.pages && !unit.pages.includes(w.page)) return []
      const from = Math.max(unit.top, w.from)
      const to = Math.min(unit.bottom, w.to)
      return to - from > 0.5 ? [{ ...w, from, to, y: w.y + from - w.from }] : []
    })
    const shown = sum(parts.map(({ from, to }) => to - from))
    const height = unit.bottom - unit.top
    if (Math.abs(shown - height) > 1) {
      const pages = parts.map(({ page }) => page).join()
      faults.push(`${names(unit)}: ${Math.round(shown)} of ${Math.round(height)} px, on [${pages}]`)
    }
    for (const { page, y, from, to } of parts) {
      const bottom = y + to - from
      // only what is higher than its page may leave it
      const over = bottom > rooms[page] + 1 && !(y < 1 && height > rooms[page])
      if (over)
        faults.push(`${names(unit)}: ${Math.round(bottom - rooms[page])} px below page ${page}`)
      filled[page] = Math.max(filled[page], bottom)
    }
    if (parts.length > 1 && parts.some(({ page }) => height <= caps[page]))
      faults.push(`${names(unit)}: cut in two`)
    return parts
  })
  // reading order, the floating tables apart
  let last: { page: number; col: number; y: number } | undefined
  units.forEach((unit, i) => {
    const part = doc.parts[unit.block]
    if (part.float || unit.name.includes('cell') || !placed[i][0]) return
    const { page, col, y } = placed[i][0]
    const back = last ? page - last.page || col - last.col || y - last.y : 0
    if (back < -0.5) faults.push(`${names(unit)}: before what precedes it`)
    const opens = !units[i - 1] || units[i - 1].block !== unit.block
    if (opens && part.flags.breakBefore && page === last?.page)
      faults.push(`${names(unit)}: its break turns no page`)
    last = { page, col, y }
  })
  slices.forEach((slice, page) => {
    const drawn = filled[page] > 0 || notesPx[page] > 0
    const end = layout.endnotes && slice.end > layout.endnotes.top + 0.5
    // an empty section has a page of its own, and so has a last page break
    const trailing = page === slices.length - 1 && doc.parts.at(-1)!.flags.breakAfter
    const empty = !doc.parts.some((part) => part.section === slice.section && !part.flags.emptyPara)
    const marks = blocks.some((b) => b.emptyPara && b.top >= slice.start - 0.5 && b.top < slice.end)
    // or it is too low for the row that begins the next one
    const waits = doc.parts.some(({ rows = [] }, block) =>
      rows.some(
        ({ height }, r) =>
          height + 30 > caps[page] &&
          units.some(
            (u, i) =>
              u.block === block && u.name.startsWith(`row ${r}`) && placed[i][0]?.page === page + 1,
          ),
      ),
    )
    if (!drawn && !end && !trailing && !empty && !marks && !waits)
      faults.push(`page ${page}: blank`)
  })
  faults.push(...noteFaults(layout, units, placed, rooms, filled), ...endnoteFaults(layout, rooms))
  faults.push(...keptFaults(layout, units, placed))
  return faults
}

function noteFaults(
  { doc, slices }: Layout,
  units: Unit[],
  placed: Drawn[][],
  rooms: number[],
  filled: number[],
): string[] {
  const faults: string[] = []
  let before = 0
  doc.parts.forEach((part, block) =>
    part.marks.forEach(({ line, height, cell, cellLine }, mark) => {
      const name = `note ${block}/${mark}`
      const pieces = slices.flatMap(({ notes = [] }, page) =>
        notes.filter((n) => n.block === block && n.mark === mark).map((n) => ({ ...n, page })),
      )
      let shown = 0
      for (const { fromPx, toPx, page } of pieces) {
        if (fromPx !== shown) faults.push(`${name}: goes on at ${fromPx}, not ${shown}`)
        if (toPx < height && !noteLines(height).includes(toPx))
          faults.push(`${name}: cut in a line`)
        if (toPx <= fromPx) faults.push(`${name}: an empty part on page ${page}`)
        shown = toPx
      }
      if (shown !== height) faults.push(`${name}: ${shown} of ${height} px`)
      const unit = cell === undefined ? `${part.rows ? 'row' : 'line'} ${line}` : ''
      const at = units.findIndex(
        (u) =>
          u.block === block &&
          (unit
            ? u.name === unit || u.name.startsWith(`${unit}.0`)
            : u.name === `row ${line} cell ${cell} line ${cellLine}`),
      )
      const own = placed[at]?.[0]?.page
      const first = pieces[0]
      if (first && own !== undefined && first.page !== own) {
        // it may only wait where not one of its lines had room
        // a cut row is filled up to the foot of its column
        const cut = cell === undefined ? 0 : (slices[own].physHeight ?? 0)
        const free = rooms[own] - Math.max(filled[own], cut)
        // the notes that its line, or its row down to that line, brings along
        const lineEnd = ({ cell: c = 0, cellLine = 0 }: Mark) =>
          part.rows?.[line].cells?.[c].lines[cellLine][1] ?? 0
        const mates = part.marks
          .filter((m) => m.line === line)
          .filter(
            (m) =>
              part.rows?.[line].cantSplit ||
              lineEnd(m) <= lineEnd({ line, height, cell, cellLine }),
          )
          .map((m) => m.height)
        const { contentHeight, firstContentHeight = contentHeight } = doc.geoms[part.section]
        const headers = sum(part.rows?.filter((r) => r.isHeader).map((r) => r.height) ?? [])
        const unitH = units[at].bottom - units[at].top + (cell === undefined ? 0 : 14)
        const need =
          unitH +
          (part.flags.spaceBeforePx ?? 0) +
          headers +
          sum(mates.slice(0, -1)) +
          Math.min(NOTE_LINE, mates.at(-1)!)
        const room = Math.min(contentHeight, firstContentHeight) - FOOTNOTE_SEPARATOR_H
        if (first.page < own || !first.onward)
          faults.push(`${name}: on page ${first.page}, not ${own}`)
        else if (need <= room)
          faults.push(`${name}: begins behind its mark, which had room with it on another page`)
        else if (free >= Math.min(NOTE_LINE, height) + FOOTNOTE_SEPARATOR_H + 6)
          faults.push(`${name}: page ${own} had ${Math.round(free)} px for it`)
      }
      if (part.float || cell !== undefined || !first) return
      if (first.page < before) faults.push(`${name}: before the note that precedes it`)
      before = pieces.at(-1)!.page
    }),
  )
  slices.forEach(({ notes = [] }, page) => {
    const onward = notes.map((n) => !!n.onward)
    if (onward.lastIndexOf(true) > onward.indexOf(false) && onward.includes(false))
      faults.push(`page ${page}: a note of its own above one that goes on`)
  })
  return faults
}

function endnoteFaults({ endnotes, slices }: Layout, rooms: number[]): string[] {
  if (!endnotes) return []
  const shown = new Map(endnotes.items.map(({ id }) => [id, 0]))
  const faults: string[] = []
  slices.forEach((slice, page) => {
    for (const { rows, top } of endnoteColumns(endnotes.items, endnotes.top, slice, [])) {
      let y = top
      const windows = slice.regions?.flatMap((region) =>
        region.columns.map((column) => ({ ...column, top: region.top })),
      ) ?? [{ ...slice, top: 0 }]
      const own = windows.find(({ start, end }) => rows[0].top >= start - 0.5 && rows[0].top < end)
      for (const table of own?.tables ?? [])
        if (y < own!.top + table.y + table.to - table.from - 1)
          faults.push(`endnote ${rows[0].item.id}: over a table on page ${page}`)
      for (const { item, height, withSeparator } of rows) {
        const from = item.fromPx ?? 0
        if (from !== shown.get(item.id))
          faults.push(`endnote ${item.id}: at ${from} on page ${page}`)
        shown.set(item.id, from + height - (withSeparator ? FOOTNOTE_SEPARATOR_H : 0))
        y += height
        if (y > rooms[page] + 1) faults.push(`endnote ${item.id}: below page ${page}`)
      }
    }
  })
  for (const { id, height } of endnotes.items)
    if (Math.abs(shown.get(id)! - height) > 0.5)
      faults.push(`endnote ${id}: ${shown.get(id)} of ${height} px`)
  return faults
}

/** Kept rows and paragraphs that one page would hold with all their notes stand on one. */
function keptFaults({ doc, blocks }: Layout, units: Unit[], placed: Drawn[][]): string[] {
  const faults: string[] = []
  const pagesOf = (block: number, unit: string) =>
    units.flatMap((u, i) =>
      u.block === block && (!unit || u.name.startsWith(`${unit} `) || u.name === unit)
        ? placed[i].map(({ page }) => page)
        : [],
    )
  const notesOf = (part: Part, from = 0, to = Infinity) =>
    sum(part.marks.filter(({ line }) => line >= from && line <= to).map(({ height }) => height))
  doc.parts.forEach((part, block) => {
    const rows = blocks[block].tableRows
    if (!rows || part.float) return
    const { contentHeight, firstContentHeight = contentHeight } = doc.geoms[part.section]
    const header = sum(rows.filter((r) => r.isHeader).map((r) => r.height))
    for (let first = 0; first < rows.length; first++) {
      let last = first
      while (rows[last]?.keepNext && last + 1 < rows.length) last++
      if (last === first) continue
      const need = sum(rows.slice(first, last + 1).map((r) => r.height)) + header
      const pages = new Set(
        [...rows.keys()]
          .slice(first, last)
          .flatMap((r) => pagesOf(block, `row ${r}`))
          .concat(pagesOf(block, `row ${last}`)[0] ?? []),
      )
      if (
        need + notesOf(part, first, last) + FOOTNOTE_SEPARATOR_H <= firstContentHeight &&
        pages.size > 1
      )
        faults.push(`block ${block} rows ${first} to ${last}: kept, but on [${[...pages]}]`)
      first = last
    }
  })
  return faults
}

/** The block with `count` lines or rows, as the canvas measures it after an edit. */
function edited(block: BlockBox, count: number): BlockBox {
  const units = block.lineBoxes ?? block.tableRows!
  const textH = (list: { height: number }[]) => sum(list.map(({ height }) => height))
  const own = Array.from({ length: count }, (_, i) => units[Math.min(i, units.length - 1)])
  const noteBands = block.noteBands?.filter(({ offset }) => offset < textH(own))
  const footnoteExtraPx = textH(noteBands ?? [])
  let y = 0
  return {
    ...block,
    height:
      block.height - (block.footnoteExtraPx ?? 0) + textH(own) - textH(units) + footnoteExtraPx,
    footnoteExtraPx,
    noteBands,
    ...(block.lineBoxes
      ? { lineBoxes: own.map(({ height }) => ({ height, offsetInBlock: (y += height) - height })) }
      : { tableRows: own as TableRowBox[] }),
  }
}

/** A pass that goes on behind the pages an edit leaves alone gives the pages of a whole one. */
function resumeFaults({ blocks, slices, doc, out, total }: Layout): string[] {
  for (let changed = blocks.length - 1; changed > 0; changed -= 1 + (blocks.length >> 3)) {
    const { floated, lineBoxes, tableRows } = blocks[changed]
    const at = resumeAt(slices, blocks, changed)
    if (!at || floated || !(lineBoxes ?? tableRows)) continue
    for (const count of [1, (lineBoxes ?? tableRows)!.length + 3]) {
      const own = edited(blocks[changed], count)
      const textH = (b: BlockBox) => b.height - (b.footnoteExtraPx ?? 0)
      const by = textH(own) - textH(blocks[changed])
      const now = blocks.map((b, i) =>
        i < changed ? b : i > changed ? { ...b, top: b.top + by } : own,
      )
      const pass = (resume?: Parameters<typeof sliceWithLineSplit>[6]) => {
        const outs = newOutputs()
        const pages = sliceWithLineSplit(now, doc.geoms, total + by, 1, undefined, outs, resume)
        const { rowSplits, floatSplits } = outs
        return [...pages, { rowSplits, floatSplits }].map((page) => JSON.stringify(page))
      }
      const whole = pass()
      const again = pass({ prevSlices: slices, prevOut: out, ...at })
      const page = again.findIndex((own, i) => own !== whole[i])
      if (page >= 0 || again.length !== whole.length)
        return [
          `block ${changed} with ${count} lines: a pass from page ${at.page} makes another page ${page}: ${again[page]}, not ${whole[page]}`,
        ]
    }
  }
  return []
}

/** mulberry32: the same documents in every run */
function random(seed: number) {
  let state = seed
  return (below: number) => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) % below
  }
}

/** a cell of paragraphs of one to seven lines */
function randomCell(rnd: (below: number) => number): RowCellBox {
  const pitch = 15 + rnd(12)
  const lead = rnd(10)
  const count = 1 + rnd(rnd(3) ? 6 : 45)
  return {
    lines: Array.from({ length: count }, (_, i): [number, number] => [
      lead + i * pitch,
      lead + (i + 1) * pitch,
    ]),
    childOf: Array(count).fill(0),
    paraOf: Array.from({ length: count }, (_, i) => Math.floor(i / 7)),
    alignDy: 0,
    alignFrac: 0,
  }
}

/** Paragraphs, tables, floating tables, columns, breaks and notes in all of them. */
export function randomDoc(seed: number): Doc {
  const rnd = random(seed)
  const odds = (one: number) => rnd(one) === 0
  const noteHeight = () => NOTE_LINE * (1 + rnd(odds(8) ? 50 : 6))
  const columns = odds(3)
  const page = 300 + 20 * rnd(16)
  const geoms = Array.from({ length: 1 + (odds(2) ? rnd(4) : 0) }, (_, s): SectionGeom => {
    const contentHeight = odds(2) ? page : 300 + 20 * rnd(16)
    return {
      contentHeight,
      forceBreak: s > 0 && odds(2),
      ...(odds(3) ? { firstContentHeight: contentHeight - 20 * rnd(8) } : {}),
      ...(columns && odds(2) ? { cols: 2 + rnd(2) } : {}),
    }
  })
  const notesFor = (units: number, often: number): Mark[] =>
    odds(often)
      ? Array.from({ length: 1 + rnd(3) }, () => ({ line: rnd(units), height: noteHeight() })).sort(
          (a, b) => a.line - b.line,
        )
      : []
  const text = (section: number): Part => {
    if (odds(12)) return { lines: [16 + rnd(16)], marks: [], flags: { emptyPara: true }, section }
    const pitch = 16 + rnd(16)
    const lines = Array<number>(1 + rnd(odds(6) ? 50 : 7)).fill(pitch)
    const flags: Flags = {
      ...(odds(14) ? { breakBefore: true } : {}),
      ...(odds(20) ? { breakAfter: true } : {}),
      ...(columns && odds(12) ? { colBreakBefore: true } : {}),
      ...(odds(6) && lines.length < 7 ? { keepNext: true } : {}),
      ...(odds(6) ? { keepLines: true } : {}),
      ...(odds(4) ? { widowControl: false } : {}),
      ...(odds(3) ? { spaceBeforePx: rnd(20) } : {}),
      ...(odds(3) ? { spaceAfterPx: rnd(20) } : {}),
    }
    return { lines, marks: notesFor(lines.length, 4), flags, section }
  }
  const table = (section: number, float: boolean): Part => {
    const cells = !float && odds(3)
    const headers = odds(2) ? rnd(3) : 0
    const rows = Array.from({ length: 1 + rnd(odds(3) ? 24 : 6) }, (_, r): Row => {
      const own = cells ? [randomCell(rnd), randomCell(rnd)] : undefined
      const natural = own && Math.max(...own.map((cell) => cell.lines.at(-1)![1])) + 4
      const height = natural ?? 20 + rnd(odds(10) ? 260 : 50)
      return {
        height,
        ...(own ? { cells: own } : {}),
        ...(r < headers && height < 90 ? { isHeader: true } : {}),
        ...(odds(6) ? { cantSplit: true } : {}),
        ...(odds(6) ? { keepNext: true } : {}),
        ...(!own && !float && height > 60 && odds(2)
          ? { cutYs: Array.from({ length: Math.floor(height / 24) }, (_, i) => (i + 1) * 22) }
          : {}),
      }
    })
    rows.forEach((row, r) => {
      if (r > 0 && !rows[r - 1].isHeader) delete row.isHeader
    })
    const marks = notesFor(rows.length, 2).map((mark): Mark => {
      const own = rows[mark.line].cells
      if (!own) return mark
      const cell = rnd(2)
      return { ...mark, cell, cellLine: rnd(own[cell].lines.length) }
    })
    marks.sort((a, b) => a.line - b.line || a.cell! - b.cell! || a.cellLine! - b.cellLine!)
    const flags: Flags = {
      ...(cells && odds(2) ? { modernTableHeaders: true } : {}),
      ...(float && odds(5) ? { pageRelVyPx: rnd(200), pageRelVAnchor: 'margin' } : {}),
      ...(!float && odds(6) ? { breakBefore: true } : {}),
    }
    const beside = float && !flags.pageRelVAnchor && odds(2)
    return { rows, float, ...(beside ? { beside } : {}), marks, flags, section }
  }
  const parts = geoms.flatMap((_, section) =>
    Array.from({ length: 1 + rnd(12) }, () => {
      const kind = rnd(10)
      return kind === 0 ? table(section, true) : kind < 3 ? table(section, false) : text(section)
    }),
  )
  const endnotes = odds(4) ? Array.from({ length: 1 + rnd(5) }, noteHeight) : []
  return { parts, geoms, endnotes }
}

/** All that is wrong with a document's pages. */
export function pageFaults(doc: Doc): string[] {
  const layout = layOut(doc)
  return layout ? [...faultsOf(layout), ...resumeFaults(layout)] : ['the layout does not settle']
}

/** The document without the parts, rows, lines and notes that do not matter to its fault. */
export function smallest(doc: Doc, faulty: (doc: Doc) => boolean): Doc {
  const without = <T>(list: T[], at: number) => list.filter((_, i) => i !== at)
  const shorter = (part: Part): Part[] => {
    const units = part.lines ?? part.rows!
    const cut = (at: number): Part => ({
      ...part,
      ...(part.lines ? { lines: without(part.lines, at) } : { rows: without(part.rows!, at) }),
      marks: part.marks
        .filter(({ line }) => line !== at)
        .map((mark) => ({ ...mark, line: mark.line - (mark.line > at ? 1 : 0) })),
    })
    return [
      ...(units.length > 1 ? units.map((_, at) => cut(at)) : []),
      ...part.marks.map((_, at) => ({ ...part, marks: without(part.marks, at) })),
      ...part.marks.flatMap((mark, at) =>
        mark.height > NOTE_LINE
          ? [
              {
                ...part,
                marks: part.marks.map((m, i) =>
                  i === at ? { ...m, height: m.height - NOTE_LINE } : m,
                ),
              },
            ]
          : [],
      ),
      ...Object.keys(part.flags).map((key) => ({
        ...part,
        flags: { ...part.flags, [key]: undefined },
      })),
    ]
  }
  const put = <T>(list: T[], at: number, own: T) => list.map((old, i) => (i === at ? own : old))
  for (let round = 0; round < 400; round++) {
    const next = [
      ...doc.parts.map((_, at) => ({ ...doc, parts: without(doc.parts, at) })),
      ...(doc.endnotes.length ? [{ ...doc, endnotes: doc.endnotes.slice(1) }] : []),
      ...doc.geoms.flatMap((geom, at) => [
        ...(geom.firstContentHeight === undefined
          ? []
          : [{ ...doc, geoms: put(doc.geoms, at, { ...geom, firstContentHeight: undefined }) }]),
        ...(geom.cols ? [{ ...doc, geoms: put(doc.geoms, at, { ...geom, cols: undefined }) }] : []),
      ]),
      ...doc.parts.flatMap((part, at) =>
        shorter(part).map((own) => ({ ...doc, parts: put(doc.parts, at, own) })),
      ),
    ].find((candidate) => candidate.parts.length > 0 && faulty(candidate))
    if (!next) return doc
    doc = next
  }
  return doc
}
