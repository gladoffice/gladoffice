// SPDX-License-Identifier: Apache-2.0
// Track Changes as a comparison (docs-word-fidelity.md, 10, Recording). The text of the body, and of
// each table cell, is a flow of inline content, paragraph marks (a paragraph's closing token) and
// whole blocks. What the edit's steps left of the old flow stays; what they took is put back struck,
// what they added is marked inserted.
import { Fragment, Slice, type Mark, type Node as PmNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { cellAround, colCount, TableMap } from '@tiptap/pm/tables'
import { ReplaceAroundStep, ReplaceStep, StepMap, Transform, type Step } from '@tiptap/pm/transform'
import { bookmarkNames } from './bookmarks'
import { formatXml } from './convert/generated-blocks'
import {
  formatSnapshot,
  isParagraph,
  isFromFile,
  joinedAnchors,
  markRevision,
  PARAGRAPH_ANCHORS,
  PARAGRAPH_FORMAT_FIELDS,
  PARAGRAPH_STRUCTURE_FIELDS,
  paragraphPropertiesChanged,
  paragraphSnapshot,
  takeRow,
  takesFormat,
  isIgnored,
  TRACK_IGNORE,
  withTrackMarker,
} from './revision-fields'
import { isBoxInText } from './run-picture'

export interface TrackedStep {
  step: Step
  docBefore: PmNode
  /** what it did is not marked again */
  ignored: boolean
}

export interface TrackedEdit {
  before: PmNode
  steps: TrackedStep[]
  /** an input method's: ProseMirror read the text again from the page, so equal text is the old */
  composed: boolean
}

export interface Reviewer {
  author: string
  date: string
}

interface Range {
  from: number
  to: number
}

/** a stretch of the old document that is still there, at `at` in the new one */
interface Kept {
  old: number
  at: number
  size: number
  /** found by its text: its formatting is what the page gave back */
  read?: boolean
}

interface Item {
  kind: 'inline' | 'mark' | 'block'
  /** the inline content or block itself; the paragraph a mark ends */
  node: PmNode
  pos: number
  size: number
  /** where the paragraph of a mark opens */
  opens: number
  /** its counterpart in the other flow */
  match?: Item
  /** an old mark or text of the author's own that is not settled: it was never in the document */
  own?: Item
  /** made by this edit */
  fresh?: boolean
  /** an own mark whose anchors went to the old one it was put in front of */
  bare?: boolean
}

interface Flow {
  /** the document, or a table cell */
  container: PmNode
  start: number
  from: number
  to: number
}

interface Row {
  node: PmNode
  pos: number
  match?: PmNode
  /** where the matched row stood */
  was?: number
}

/** a cell of the new table at `pos`, and what it was at `at`, null: its text is not compared */
interface Cell {
  old: PmNode | null
  at: number
  cell: PmNode
  pos: number
  /** the rows it no longer spans, as they are struck */
  lost: number
  /** the place it moved down from */
  home?: string
}

type Attrs = Record<string, unknown>

/** what belongs to a paragraph's mark, whatever a command makes of the paragraph */
const MARK_ATTRS = 'docxIndex sectionBreak paraMarkIns paraMarkDel pPrChange pPrRejected'.split(' ')
/** the properties a paragraph takes on when its end is joined to another's start */
const PROPERTIES = [...PARAGRAPH_FORMAT_FIELDS, ...PARAGRAPH_STRUCTURE_FIELDS]

/** a step that gives nodes other attributes or another type, and moves nothing */
function restyles(step: Step): boolean {
  if (step instanceof ReplaceAroundStep)
    return (
      step.gapFrom - step.from === step.insert &&
      step.to - step.gapTo === step.slice.size - step.insert
    )
  return false
}

/** a block put in its own place with other attributes, as a picture is that has no content; a text
 *  box among words too: Word tracks no change of a shape, and two of it would be two drawings */
function restylesBlock({ step, docBefore }: TrackedStep): boolean {
  if (!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false
  const [old, now] = [docBefore.nodeAt(step.from), step.slice.content.firstChild]
  return (
    !!old &&
    (old.isBlock || (isBoxInText(old) && !!now && isBoxInText(now))) &&
    old.nodeSize === step.to - step.from &&
    step.slice.content.childCount === 1 &&
    old.attrs.docxIndex === now!.attrs.docxIndex &&
    isParagraph(old) === isParagraph(now!) &&
    old.content.eq(now!.content)
  )
}

/**
 * A deletion of a cell's first paragraph takes the openings of the table, row and cell too, and puts
 * them in again (deleteRange): the step without them.
 */
export function withoutReopened(step: Step, doc: PmNode): Step {
  if (!(step instanceof ReplaceStep) || step.slice.openStart) return step
  let { from } = step
  let { content } = step.slice
  while (
    content.childCount === 1 &&
    doc.nodeAt(from)?.hasMarkup(content.firstChild!.type, content.firstChild!.attrs)
  ) {
    content = content.firstChild!.content
    from++
  }
  const reopened = !content.size && from - step.from === step.slice.openEnd && from <= step.to
  return reopened ? new ReplaceStep(from, step.to, Slice.empty) : step
}

/** false: a deletion from text into a table cell, out of one or between two, or a paste that splits
 *  the cell, which no revision holds */
export const recordable = (tr: Transaction): boolean =>
  isIgnored(tr) ||
  !tr.steps.some((taken, i) => {
    const doc = tr.docs[i]!
    const step = withoutReopened(taken, doc)
    if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep)) return false
    const from = doc.resolve(step.from)
    const cell = cellAround(from)
    if (cell && from.depth - step.slice.openStart <= cell.depth) return true
    const to = step instanceof ReplaceStep ? step.to : step.gapFrom
    // one token: a cell's own properties
    return to - step.from >= 2 && cell?.pos !== cellAround(doc.resolve(to))?.pos
  })

// prosemirror-tables pastes whole cells. On the same grid only their contents were replaced.
function cellMap({ step, docBefore, ignored }: TrackedStep) {
  if (ignored || !(step instanceof ReplaceStep) || step.slice.openStart) return
  const { content } = step.slice
  const from = docBefore.resolve(step.from)
  if (from.parent.type.spec.tableRole !== 'row') return
  const to = docBefore.resolve(step.to)
  if (!from.sameParent(to) || to.index() - from.index() !== content.childCount) return
  const ranges: number[] = []
  let at = step.from
  for (let i = 0; i < content.childCount; i++) {
    const old = from.parent.child(from.index() + i)
    ranges.push(at + 1, old.content.size, content.child(i).content.size)
    at += old.nodeSize
  }
  return new StepMap(ranges)
}

function keptBy(edit: TrackedEdit, after: PmNode) {
  // what is kept, before and after the place of the last step: a Replace All goes from hit to hit, and
  // none of its thousands of steps may move all the stretches behind it. The nearest are at the ends,
  // and those behind stand `shift` further than they say.
  const left: Kept[] = []
  const right: Kept[] = [{ old: 0, at: 0, size: edit.before.content.size }]
  let shift = 0
  /** the last stretch that opens before `at`, all those before it on the left */
  const upTo = (at: number): Kept | undefined => {
    while (right.length && right.at(-1)!.at + shift < at) {
      const range = right.pop()!
      left.push({ ...range, at: range.at + shift })
    }
    while (left.length && left.at(-1)!.at >= at) {
      const range = left.pop()!
      right.push({ ...range, at: range.at - shift })
    }
    return left.at(-1)
  }
  /** of the old document, what an ignored step took; of the new one, what it put in */
  const taken: Range[] = []
  let given: Range[] = []
  /** the old marks whose paragraphs the edit gave other properties itself, not by a join or a paste */
  const restyled = new Set<number>()
  for (const tracked of edit.steps) {
    if (restyles(tracked.step) || restylesBlock(tracked)) {
      const mark = (tracked.step as ReplaceAroundStep).to - 1
      const range = upTo(mark + 1)
      if (range && mark < range.at + range.size && !tracked.ignored)
        restyled.add(range.old + mark - range.at)
      continue
    }
    const map = cellMap(tracked) ?? tracked.step.getMap()
    given = given.map(({ from, to }) => ({ from: map.map(from, 1), to: map.map(to, -1) }))
    // a step's ranges come from the first to the last: `from` counts what those before it did
    map.forEach((start, end, from, newTo) => {
      const to = from + end - start
      if (tracked.ignored) given.push({ from, to: newTo })
      for (let range = upTo(to); range && range.at + range.size > from; range = left.at(-1)) {
        const { old, at, size } = range
        const [head, tail] = [Math.max(from - at, 0), Math.min(to - at, size)]
        if (tracked.ignored && head < tail) taken.push({ from: old + head, to: old + tail })
        left.pop()
        if (head) left.push({ old, at, size: head })
        // only the last can go on behind what was taken
        if (tail < size) right.push({ old: old + tail, at: to - shift, size: size - tail })
      }
      shift += newTo - to
    })
  }
  const kept = [...left, ...right.reverse().map((range) => ({ ...range, at: range.at + shift }))]
  return {
    kept: edit.composed ? readAgain(kept, edit.before, after) : kept,
    taken,
    given,
    restyled,
  }
}

/** The same text at both ends of a stretch that was replaced within one paragraph was read again. */
function readAgain(kept: Kept[], before: PmNode, after: PmNode): Kept[] {
  const out: Kept[] = []
  let [old, at] = [0, 0]
  const end = { old: before.content.size, at: after.content.size, size: 0 }
  for (const range of [...kept, end]) {
    const [was, is] = [flatText(before, old, range.old), flatText(after, at, range.at)]
    if (was && is) {
      const limit = Math.min(was.length, is.length)
      let head = 0
      while (head < limit && was[head] === is[head]) head++
      let tail = 0
      while (tail < limit - head && was.at(-1 - tail) === is.at(-1 - tail)) tail++
      if (head) out.push({ old, at, size: head, read: true })
      if (tail) out.push({ old: range.old - tail, at: range.at - tail, size: tail, read: true })
    }
    if (range.size) out.push(range)
    old = range.old + range.size
    at = range.at + range.size
  }
  return out
}

/** the text of a stretch within one paragraph, a character for each position; else null */
function flatText(doc: PmNode, from: number, to: number): string | null {
  if (from >= to) return null
  const $from = doc.resolve(from)
  if (!$from.parent.isTextblock || !$from.sameParent(doc.resolve(to))) return null
  const text = doc.textBetween(from, to, undefined, '\ufffc')
  return text.length === to - from ? text : null
}

/** The top-level blocks the edit touched, and the one before them, in both documents. */
function touched(before: PmNode, after: PmNode, kept: Kept[]): [Flow, Flow] | null {
  const start = before.content.findDiffStart(after.content)
  const end = before.content.findDiffEnd(after.content)
  if (start === null || !end) return null
  const [size, newSize] = [before.content.size, after.content.size]
  const [first, last] = [kept[0], kept.at(-1)]
  const lead = first && first.old === 0 && first.at === 0 ? first.size : 0
  const isTail = last && last.old + last.size === size && last.at + last.size === newSize
  const $from = before.resolve(Math.min(lead, start))
  const $to = before.resolve(size - Math.min(isTail ? last.size : 0, size - end.a))
  let from = $from.depth ? $from.before(1) : $from.pos
  from -= before.resolve(from).nodeBefore?.nodeSize ?? 0
  // and the one after them: text whose own mark went stands before what follows
  let to = Math.max($to.depth ? $to.after(1) : $to.pos, from)
  to += before.resolve(to).nodeAfter?.nodeSize ?? 0
  return [
    { container: before, start: 0, from, to },
    { container: after, start: 0, from, to: Math.max(from, newSize - (size - to)) },
  ]
}

function itemsOf({ container, start, from, to }: Flow): Item[] {
  const out: Item[] = []
  container.forEach((node, offset) => {
    const pos = start + offset
    if (pos < from || pos >= to) return
    if (!isParagraph(node)) {
      out.push({ kind: 'block', node, pos, size: node.nodeSize, opens: pos })
      return
    }
    node.forEach((child, at) =>
      out.push({
        kind: 'inline',
        node: child,
        pos: pos + 1 + at,
        size: child.nodeSize,
        opens: pos,
      }),
    )
    out.push({ kind: 'mark', node, pos: pos + node.nodeSize - 1, size: 1, opens: pos })
  })
  return out
}

/** `items` in their order, the texts parted at the places `at` */
function cut(items: Item[], at: number[]): Item[] {
  const places = [...new Set(at)].sort((a, b) => a - b)
  let next = 0
  return items.flatMap((item) => {
    if (!item.node.isText) return item
    const end = item.pos + item.size
    while (places[next]! <= item.pos) next++
    const inside: number[] = []
    while (places[next]! < end) inside.push(places[next++]!)
    if (!inside.length) return item
    return [item.pos, ...inside].map((pos, i) => {
      const size = (inside[i] ?? end) - pos
      return { ...item, pos, size, node: item.node.cut(pos - item.pos, pos - item.pos + size) }
    })
  })
}

const sameProperties = (a: PmNode, b: PmNode) => !paragraphPropertiesChanged(a, b)

/** Records `edit`, which led to `state`, as tracked changes; null: nothing to record. */
export function recordChanges(
  state: EditorState,
  edit: TrackedEdit,
  { author, date }: Reviewer,
): Transaction | null {
  const { kept, taken, given, restyled } = keptBy(edit, state.doc)
  const flows = touched(edit.before, state.doc, kept)
  if (!flows) return null
  const tr = state.tr.setMeta(TRACK_IGNORE, true)
  const { ins, del, rprChange, comment } = state.schema.marks
  const json = (more = {}) => JSON.stringify({ author, date, ...more })
  const caret = state.selection.empty ? state.selection.from : null

  /** how many stretches open at or before a place; they stand in the same order in both documents */
  const opened = (side: 'old' | 'at', place: number) => {
    let [low, high] = [0, kept.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if (kept[middle]![side] <= place) low = middle + 1
      else high = middle
    }
    return low
  }
  const holding = (side: 'old' | 'at', place: number) => {
    const range = kept[opened(side, place) - 1]
    return range && place < range[side] + range.size ? range : undefined
  }
  const placeOf = (old: number) => {
    const range = holding('old', old)
    return range && range.at + old - range.old
  }
  const cameFrom = (at: number) => {
    const range = holding('at', at)
    return range && range.old + at - range.at
  }
  /** the edges of the stretches in a flow, which may be one cell of thousands */
  const edgesIn = (side: 'old' | 'at', { from, to }: Flow) =>
    kept
      .slice(Math.max(opened(side, from) - 1, 0), opened(side, to))
      .flatMap((range) => [range[side], range[side] + range.size])
  const within = (ranges: Range[], pos: number) => ranges.some((r) => r.from <= pos && pos < r.to)
  const isOwn = ({ kind, node }: Item) => {
    const change =
      kind === 'inline'
        ? node.marks.find((mark) => mark.type === ins)?.attrs
        : kind === 'mark'
          ? markRevision(node, 'ins')
          : node.attrs.blockRevision?.kind === 'ins' && node.attrs.blockRevision
    return !!change && change.author === author
  }

  /** Both flows, each item with its counterpart, the author's own pending insertions left out of the old. */
  function align(old: Flow, now: Flow): [Item[], Item[]] {
    const [oldRaw, newRaw] = [itemsOf(old), itemsOf(now)]
    const edges = (items: Item[]) => items.flatMap(({ pos, size }) => [pos, pos + size])
    const has = (place: number | undefined) => (place === undefined ? [] : [place])
    const was = cut(oldRaw, [
      ...edgesIn('old', old),
      ...edges(newRaw).flatMap((at) => has(cameFrom(at))),
    ])
    const is = cut(newRaw, [
      ...edgesIn('at', now),
      ...edges(oldRaw).flatMap((at) => has(placeOf(at))),
      ...given.flatMap(({ from, to }) => [from, to]),
    ])
    const oldAt = new Map(was.map((item) => [item.pos, item]))
    for (const item of is) {
      const from = cameFrom(item.pos)
      const source = from === undefined ? undefined : oldAt.get(from)
      if (source?.kind !== item.kind) item.fresh = !within(given, item.pos)
      else if (isOwn(source)) item.own = source
      else pair(source, item)
    }
    const olds = was.filter((item) => !isOwn(item) && !within(taken, item.pos))
    if (now.to === now.start + now.container.content.size) pairLast(olds, is)
    pairInGaps(olds, is)
    slide(olds, is, now.to === now.start + now.container.content.size)
    keepAnchors(was, is)
    return [olds, is]
  }

  /** The paragraph keeps its bookmarks, as its text is not joined with other text. */
  function takeAnchors(item: Item, from: PmNode) {
    const { type, attrs, content } = item.node
    item.node = type.create({ ...attrs, ...joinedAnchors(from, type.create(attrs)) }, content)
  }

  /** The anchors of an own mark that is gone pass to the next mark, as in a join. */
  function keepAnchors(was: Item[], is: Item[]) {
    const left = new Set(is.map(({ match, own }) => match ?? own))
    let gone: PmNode | null = null
    for (const item of was) {
      if (item.kind === 'block') gone = null
      if (item.kind !== 'mark') continue
      if (gone) takeAnchors(item, gone)
      gone = isOwn(item) && !left.has(item) ? item.node : null
    }
  }

  function pair(old: Item, now: Item) {
    if (old.match) unpair(old.match)
    if (now.match) unpair(now)
    old.match = now
    now.match = old
    now.fresh = false
  }
  function unpair(now: Item) {
    now.match!.match = undefined
    now.match = undefined
    now.fresh = true
  }

  /** The last mark of the document or of a cell can be neither inserted nor deleted. */
  function pairLast(olds: Item[], news: Item[]) {
    const [old, now] = [olds.at(-1), news.at(-1)]
    if (old?.kind === 'mark' && now?.kind === 'mark' && old.match !== now) pair(old, now)
  }

  const opensAsBefore = (now: Item, old: Item | undefined) =>
    !!old && placeOf(old.opens) === now.opens

  /** Between two things that stayed: a table replaced by its new version, and marks left over on
   *  both sides, so that a paragraph emptied, or joined with one that was inserted, stays itself. */
  function pairInGaps(olds: Item[], news: Item[]) {
    let next = 0
    let gap: Item[] = []
    const close = (end: Item | undefined) => {
      const from = next
      while (next < news.length && news[next] !== end) next++
      const added = news.slice(from, next)
      next++
      for (const old of gap) {
        const { docxIndex } = old.node.attrs
        const same = (item: Item) =>
          old.kind === 'block' &&
          docxIndex != null &&
          !item.match &&
          item.node.type === old.node.type &&
          item.node.attrs.docxIndex === docxIndex
        const now = added.find(same)
        if (now) pair(old, now)
      }
      if (added.some((item) => item.fresh && item.kind !== 'mark')) return
      const marks = added.filter(
        (item) => item.kind === 'mark' && !item.match && !opensAsBefore(item, item.own),
      )
      const gone = gap.filter((item) => item.kind === 'mark' && !item.node.attrs.paraMarkDel)
      marks.slice(0, gone.length).forEach((now, i) => pair(gone[i]!, now))
    }
    for (const old of olds) {
      if (!old.match) gap.push(old)
      else {
        close(old.match)
        gap = []
      }
    }
    close(undefined)
  }

  /** Which of two marks with nothing kept between them came or went is a choice: it is the later one
   *  when the earlier has the paragraph's properties, so that a whole paragraph comes or goes. */
  function slide(olds: Item[], news: Item[], atEnd: boolean) {
    const earlier = (items: Item[], item: Item, fits: (mark: Item) => boolean) => {
      let found: Item | undefined
      for (let i = items.indexOf(item) - 1; i >= 0 && !items[i]!.match; i--)
        if (items[i]!.kind === 'mark' && fits(items[i]!)) found = items[i]
      return found
    }
    for (const old of olds) {
      const now = old.match
      const { sectionBreak, paraMarkDel } = old.node.attrs
      if (old.kind !== 'mark' || !now || sectionBreak || paraMarkDel) continue
      const mark = earlier(news, now, (m) => !!m.fresh && sameProperties(m.node, old.node))
      if (mark && !(atEnd && now === news.at(-1))) {
        unpair(now)
        pair(old, mark)
        continue
      }
      if (atEnd && old === olds.at(-1)) continue
      const left = earlier(
        olds,
        old,
        ({ node }) =>
          !node.attrs.paraMarkDel && !node.attrs.sectionBreak && sameProperties(node, now.node),
      )
      if (left) pair(left, now)
    }
  }

  /** An own mark, rejected, joins the next old one: the anchors it holds are that one's. When this
   *  edit puts another between the two, they go to it now. */
  function passAnchors(olds: Item[], news: Item[], struck: Map<Item | null, Item[]>) {
    const nextOf = (items: Item[]) => {
      const next = items.find(({ kind }) => kind !== 'inline')
      return next?.kind === 'mark' ? next : undefined
    }
    news.forEach((item, i) => {
      const own = item.kind === 'mark' && item.own
      if (!own || !PARAGRAPH_ANCHORS.some((name) => own.node.attrs[name]?.length)) return
      const was = nextOf(olds.filter(({ pos }) => pos > own.pos))
      const behind = [...news.slice(i + 1), null].flatMap((now) => [
        ...(struck.get(now) ?? []),
        ...(now?.match ? [now.match] : now?.kind === 'block' ? [now] : []),
      ])
      if (!was || nextOf(behind) === was) return
      takeAnchors(was, own.node)
      item.bare = true
    })
  }

  function recordFlow(old: Flow, now: Flow, inCell: boolean) {
    const [olds, news] = align(old, now)
    /** what goes back in front of an item, or at the end */
    const struck = new Map<Item | null, Item[]>()
    let gap: Item[] = []
    for (const item of [...olds, null]) {
      if (item && !item.match) {
        gap.push(item)
        continue
      }
      // a cell cannot save a deleted block: a table in it goes for good
      if (inCell) gap = gap.filter(({ kind }) => kind !== 'block')
      if (gap.length) struck.set(item?.match ?? null, gap)
      gap = []
    }
    passAnchors(olds, news, struck)
    const anchorsOf = anchorKeeper([...struck.values()].flat(), news)

    /** the paragraphs and blocks of what goes back, and the text after its last mark */
    const parts = (items: Item[]) => {
      const nodes: PmNode[] = []
      let text: PmNode[] = []
      for (const { kind, node } of items) {
        if (kind === 'inline') text.push(strike(node, { author, date }))
        else if (kind === 'block') nodes.push(struckBlock(node, { author, date }))
        else {
          nodes.push(
            node.type.create(
              { ...node.attrs, paraMarkDel: node.attrs.paraMarkDel ?? json() },
              text,
            ),
          )
          text = []
        }
      }
      return { nodes, text }
    }
    const putBack = (pos: number, text: PmNode[]) => {
      tr.insert(pos, text)
      // in front of the struck text, as Word leaves it
      if (caret === pos) tr.setSelection(TextSelection.create(tr.doc, pos))
    }
    /** as paragraphs of their own, where no paragraph follows to take the text */
    const standing = (items: Item[]) => {
      const { nodes, text } = parts(items)
      const mark = { paraMarkDel: json() }
      return text.length ? [...nodes, state.schema.nodes.docParagraph!.create(mark, text)] : nodes
    }

    const atEnd = struck.get(null)
    if (atEnd) tr.insert(now.to, standing(atEnd))
    // from the last to the first, so that what stands before keeps its position
    for (let end = news.length; end > 0;) {
      const last = news[end - 1]!
      if (last.kind === 'block') {
        if (last.match) recordTable(last.match, last)
        else if (last.fresh && !inCell)
          tr.setNodeMarkup(last.pos, undefined, {
            ...last.node.attrs,
            blockRevision: { kind: 'ins', author, date },
          })
        const before = struck.get(last)
        if (before) tr.insert(last.pos, standing(before))
        end--
        continue
      }
      let first = end - 1
      while (first > 0 && news[first - 1]!.kind === 'inline') first--
      const paragraph = news.slice(first, end)
      let { type, attrs } = markAttrs(last, anchorsOf(last))
      let lead: ReturnType<typeof parts> | null = null
      for (let i = paragraph.length - 1; i >= 0; i--) {
        const item = paragraph[i]!
        recordInline(item)
        const before = struck.get(item)
        if (!before) continue
        // Replace carries every touched comment. A range starting inside the struck text
        // cannot also cover the replacement before it without spanning the intervening words.
        const replacement = paragraph[i - 1]
        if (replacement?.fresh && comment!.isInSet(replacement.node.marks)) {
          const start = comment!.isInSet(before[0]!.node.marks)
          tr.removeMark(replacement.pos, item.pos, comment)
          if (start) tr.addMark(replacement.pos, item.pos, start)
        }
        const { nodes, text } = parts(before)
        if (!nodes.length) putBack(item.pos, text)
        else if (paragraph.slice(0, i).every(({ match }) => !match)) lead = { nodes, text }
        else {
          // the paragraph comes apart again: this is its last part
          nodes.push(type.create(attrs, text))
          const slice = new Slice(Fragment.from(nodes), 1, 1)
          tr.step(new ReplaceStep(item.pos, item.pos, slice))
          if (caret === item.pos) tr.setSelection(TextSelection.create(tr.doc, item.pos))
          ;({ type, attrs } = nodes[0]!)
        }
      }
      const { opens, node } = last
      if (lead?.text.length) putBack(opens + 1, lead.text)
      if (!node.hasMarkup(type, { ...attrs })) tr.setNodeMarkup(opens, type, attrs)
      if (lead) tr.insert(opens, lead.nodes)
      end = first
    }
  }

  /** What the paragraph that `now` ends becomes. */
  function markAttrs(now: Item, anchors: Attrs): Pick<PmNode, 'type' | 'attrs'> {
    const { type, attrs } = now.node
    if (now.fresh)
      return {
        type,
        attrs: {
          ...attrs,
          ...anchors,
          sectionBreak: false,
          paraMarkIns: json(),
          paraMarkDel: null,
          pPrChange: null,
        },
      }
    const old = now.match ?? now.own
    // put in by an ignored step
    if (!old) return now.node
    const itself = opensAsBefore(now, old) && cameFrom(now.pos) === old.pos
    const held = old.node.attrs.pPrChange ? JSON.parse(old.node.attrs.pPrChange) : null
    // one record a paragraph: a join or a paste must not overwrite another author's
    if (held && held.author !== author && !itself && !restyled.has(old.pos))
      return {
        type: old.node.type,
        attrs: { ...old.node.attrs, ...anchors, aiChanged: attrs.aiChanged },
      }
    const pick = (from: Attrs, names: string[]) =>
      Object.fromEntries(names.map((name) => [name, from[name]]))
    const next: { type: PmNode['type']; attrs: Attrs } = {
      type,
      attrs: itself
        ? { ...attrs, ...anchors, ...pick(old.node.attrs, MARK_ATTRS) }
        : { ...old.node.attrs, ...anchors, ...pick(attrs, [...PROPERTIES, 'aiChanged']) },
    }
    if (now.own) return next
    const result = type.create(next.attrs)
    if (!paragraphPropertiesChanged(old.node, result)) return next
    // the last author's, with the properties before the first change
    const before = paragraphSnapshot(old.node)
    const record = !held
      ? { old: before }
      : {
          ...held,
          author,
          date,
          id: undefined,
          dateUtc: undefined,
          ofFile: isFromFile(held) || undefined,
          over: held.author === author ? held.over : { change: held, now: before },
        }
    const isBack = (to: unknown) => JSON.stringify(to) === JSON.stringify(paragraphSnapshot(result))
    const { over } = record
    if (over) next.attrs.pPrChange = isBack(over.now) ? JSON.stringify(over.change) : json(record)
    else if (isBack(record.old)) {
      next.attrs.pPrChange = null
      next.attrs.pPrRejected ||= isFromFile(held) || null
    } else next.attrs.pPrChange = json(record)
    return next
  }

  function recordInline(item: Item) {
    const { kind, node, pos, match, fresh, own } = item
    if (kind !== 'inline') return
    const to = pos + item.size
    if (fresh) {
      tr.removeMark(pos, to, del)
      tr.removeMark(pos, to, rprChange)
      tr.addMark(pos, to, ins!.create({ author, date }))
      return
    }
    const source = match ?? own
    if (!source) return
    // Clear Formatting takes every mark: the changes stay
    for (const mark of source.node.marks)
      if ((mark.type === ins || mark.type === del) && !mark.type.isInSet(node.marks))
        tr.addMark(pos, to, mark)
    if (!match || !takesFormat(node) || holding('old', match.pos)?.read) return
    const old = formatSnapshot(match.node)
    const [was, is] = [old, formatSnapshot(node)].map((format) => JSON.stringify(format))
    if (was === is) return
    const held = rprChange!.isInSet(match.node.marks) as Mark | undefined
    if (!held) tr.addMark(pos, to, rprChange!.create({ author, date, old }))
    else if (held.attrs.author !== author) {
      const over = { change: held.attrs, now: old }
      tr.addMark(pos, to, rprChange!.create({ author, date, old: held.attrs.old, over }))
    } else if (held.attrs.over) {
      const { change, now } = held.attrs.over
      if (JSON.stringify(now) === is) tr.addMark(pos, to, rprChange!.create(change))
    } else if (formatXml(held.attrs.old ?? {}) === formatXml(formatSnapshot(node)))
      tr.removeMark(pos, to, held)
  }

  /** The rows that came or went, and the text of the cells that stayed. The rows are struck in the
   *  table as it was: a merged cell gets back its height, or its place in a row that went. */
  function recordTable(old: Item, now: Item) {
    if (old.node === now.node || !now.node.type.spec.tableRole) return
    const rowsOf = ({ node, pos }: Item) => {
      const rows: Row[] = []
      node.forEach((row, offset) => rows.push({ node: row, pos: pos + 1 + offset }))
      return rows
    }
    const [olds, news] = [rowsOf(old), rowsOf(now)]
    const join = (a: Row | undefined, b: Row | undefined) => {
      if (!a || !b) return
      a.match = b.node
      b.match = a.node
      b.was = a.pos
    }
    if (placeOf(old.pos) !== undefined)
      for (const row of olds) {
        const place = placeOf(row.pos)
        join(
          row,
          news.find(({ pos }) => pos === place),
        )
      }
    else {
      // a command made the table anew: only whole rows can be told apart
      let head = 0
      while (olds[head] && news[head] && olds[head]!.node.eq(news[head]!.node))
        join(olds[head], news[head++])
      for (let i = 1; !olds.at(-i)?.match && !news.at(-i)?.match; i++) {
        const [a, b] = [olds.at(-i), news.at(-i)]
        if (!a || !b || !a.node.eq(b.node)) break
        join(a, b)
      }
      if (olds.some(({ match }) => !match) && news.some(({ match }) => !match)) return
    }
    // the table of before without the author's own rows that went, which go for good
    const base = new Transform(edit.before)
    const stay = olds.filter(({ node: { attrs }, match }) => {
      return match || attrs.rowRevision?.kind !== 'ins' || attrs.rowRevision.author !== author
    })
    const lasting = new Set(stay)
    if (stay.length)
      for (const row of [...olds].reverse()) if (!lasting.has(row)) takeRow(base, row.pos)
    const table = base.doc.nodeAt(old.pos)!
    const struck = stay.filter(({ match }) => !match)
    /** the cells that go back into struck rows, by row and place in it */
    const moved = new Map<string, PmNode>()
    const marked = ({ attrs }: PmNode, kind: 'ins' | 'del') => {
      // a new row may be a copy with the changes of the row it was made from
      const [raw, over] = kind === 'del' ? [attrs.rawTrPr, attrs.rowRevision] : []
      return {
        ...attrs,
        rowRevision: { kind, author, date, ...(over ? { over } : {}) },
        rawTrPr: withTrackMarker(raw ?? null, kind, { author, date }),
      }
    }
    const strikeRows = (pos: number, from: number, to: number) => {
      const rows = table.children.slice(from, to).map((row, i) => {
        const cells = row.children.map((cell, at) => moved.get(`${from + i} ${at}`) ?? cell)
        const isStruck = row.attrs.rowRevision?.kind === 'del'
        return row.type.create(isStruck ? row.attrs : marked(row, 'del'), cells)
      })
      if (rows.length) tr.insert(pos, rows)
    }
    const wentAt = ({ pos }: Row) => edit.steps.reduce((at, { step }) => step.getMap().map(at), pos)
    // the struck rows in front of each, as a range of `stay`
    let next = 0
    const places = [...news, undefined].map((row) => {
      const from = next
      while (stay[next] && !stay[next]!.match) {
        if (row && !row.match && wentAt(stay[next]!) > row.pos) break
        next++
      }
      return { row, from, to: row?.match ? next++ : next }
    })
    for (const { row, from, to } of places.reverse()) {
      if (!row) {
        strikeRows(now.pos + now.size - 1, from, to)
        continue
      }
      if (!row.match) tr.setNodeMarkup(row.pos, undefined, marked(row.node, 'ins'))
      const cells = [...cellsThatStayed(row), ...cellsMovedInto(row, to)]
      for (const { old, at, cell, pos, home, lost } of cells.sort((a, b) => b.pos - a.pos)) {
        const flow = (container: PmNode, start: number): Flow => {
          return { container, start, from: start, to: start + container.content.size }
        }
        if (old && !cell.content.eq(old.content))
          recordFlow(flow(old, at + 1), flow(cell, pos + 1), true)
        const { type, attrs, content, nodeSize } = tr.doc.nodeAt(pos)!
        const taller = { ...attrs, rowspan: attrs.rowspan + lost }
        if (home) {
          moved.set(home, type.create(taller, content))
          tr.delete(pos, pos + nodeSize)
        } else if (lost) tr.setNodeMarkup(pos, undefined, taller)
      }
      strikeRows(row.pos, from, to)
    }

    function cellsThatStayed(row: Row): Cell[] {
      if (!row.match || row.match === row.node) return []
      const cells: Cell[] = []
      const top = olds.findIndex(({ pos }) => pos === row.was)
      row.match.forEach((old, offset) => {
        const at = row.was! + 1 + offset
        const pos = placeOf(at)
        const cell = pos !== undefined && pos > row.pos ? row.node.nodeAt(pos - row.pos - 1) : null
        if (!cell) return
        const { colspan, rowspan } = old.attrs
        const gone = olds.slice(top + 1, top + rowspan).filter(({ match }) => !match)
        const isSame =
          // a merge is no tracked change, as in Word: the text it moves here has left its own cell for good
          cell.attrs.colspan === colspan &&
          cell.attrs.rowspan + gone.length === rowspan &&
          // A vertical merge in a row above can shift the paste to another column.
          (placeOf(at + 1) !== undefined ||
            colCount(edit.before.resolve(at)) === colCount(state.doc.resolve(pos!)))
        const lost = gone.filter((row) => lasting.has(row)).length
        if (lost || !cell.content.eq(old.content))
          cells.push({ old: isSame ? old : null, at, cell, pos: pos!, lost })
      })
      return cells
    }

    /** the merged cells whose own row went, with that row as their `home`; `to`: the place of `row` */
    function cellsMovedInto(row: Row, to: number): Cell[] {
      const [index, beside] = row.match ? [to, to - 1] : [to - 1, to]
      if (!struck.length || !stay[index] || !stay[beside]) return []
      const [map, grid] = [TableMap.get(table), TableMap.get(now.node)]
      const rowOf = (at: number) => map.map.slice(at * map.width, (at + 1) * map.width)
      const other = rowOf(beside)
      const cells: Cell[] = []
      for (const at of new Set(rowOf(index).filter((pos, col) => pos === other[col]))) {
        const { left, top, bottom } = map.findCell(at)
        if (stay[top]!.match) continue
        const was = table.nodeAt(at)!
        row.node.forEach((cell, offset) => {
          const pos = row.pos + 1 + offset
          if (cameFrom(pos) !== undefined) return
          const isIt =
            map.width === grid.width
              ? grid.colCount(pos - now.pos - 1) === left
              : cell.content.eq(was.content)
          if (!isIt) return
          const lost = stay.slice(top, bottom).filter(({ match }) => !match).length
          const home = `${top} ${table.resolve(at).index()}`
          cells.push({ old: was, at: old.pos + 1 + at, cell, pos, home, lost })
        })
      }
      return cells
    }
  }

  recordFlow(...flows, false)
  return tr.docChanged ? tr : null
}

/**
 * Bookmarks and the ends of comments stay once: with a paragraph that is put back, else with the
 * start of the paragraph they stood in. Gives those of the paragraph a new mark ends.
 */
function anchorKeeper(gone: Item[], news: Item[]) {
  const held = new Map<Item, Attrs>()
  for (const name of PARAGRAPH_ANCHORS) {
    const placed = new Set<string>()
    const place = (names: unknown) => {
      const left = ((names ?? []) as string[]).filter((id) => !placed.has(id))
      for (const id of left) placed.add(id)
      return left.length ? left : null
    }
    for (const { kind, node } of gone) if (kind === 'mark') place(node.attrs[name])
    // names that went over to the text do not come back to its paragraph
    if (!name.startsWith('comment'))
      for (const { kind, node } of news) if (kind === 'inline') place(bookmarkNames(node))
    const marks = news.filter(({ kind }) => kind === 'mark')
    // the paragraphs' own first: a copy a split made comes after them
    const source = (item: Item) => (item.match ?? item.own)?.node.attrs[name] ?? []
    for (const item of marks) {
      const names = item.bare ? [] : [...(item.node.attrs[name] ?? []), ...source(item)]
      held.set(item, { ...held.get(item), [name]: place([...new Set(names)]) })
    }
  }
  return (item: Item): Attrs => held.get(item) ?? {}
}

/** a deletion that is there stays its author's */
function strike(node: PmNode, { author, date }: Reviewer): PmNode {
  const { del } = node.type.schema.marks
  return del!.isInSet(node.marks)
    ? node
    : node.mark(del!.create({ author, date }).addToSet(node.marks))
}

/** The table or protected block tracked as deleted. Another author's pending insertion of it stays
 *  pending under the deletion (`over`), so that rejecting that does not accept the block; a deletion
 *  stays its author's. */
function struckBlock(node: PmNode, { author, date }: Reviewer): PmNode {
  const held = node.attrs.blockRevision
  const revision = { kind: 'del', author, date, ...(held?.kind === 'ins' ? { over: held } : {}) }
  return node.type.create(
    { ...node.attrs, blockRevision: held?.kind === 'del' ? held : revision },
    node.content,
    node.marks,
  )
}
