// SPDX-License-Identifier: Apache-2.0
// Track Changes over paragraph splits and joins (docs-word-fidelity.md, 10, Splits and joins
// while tracking): no text is recorded twice or lost, and paragraphs of the file never merge.
import { Fragment, Slice, type Node as PmNode, type ResolvedPos } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { ReplaceAroundStep, ReplaceStep, type Mapping, type Step } from '@tiptap/pm/transform'
import { PARAGRAPH_NODE_TYPES, TRACK_IGNORE } from './revision-fields'

export interface TrackedStep {
  step: Step
  docBefore: PmNode
}

/** what an empty paragraph made in front of one of the file must not copy from it */
export const NEW_PARAGRAPH = {
  docxIndex: null,
  sectionBreak: false,
  bookmarks: null,
  hiddenBookmarks: null,
  commentStarts: null,
  commentEnds: null,
  sdtShell: null,
  pPrChange: null,
  paraMarkDel: null,
  paraMarkIns: null,
}

/** the range an input method changed in `base`, the document before the composition */
export interface PendingIme {
  from: number
  to: number
  base: PmNode
  mapping: Mapping
}

/** inline content of [from,to) as 1 char per position, else null (not a single textblock, or an
 *  exotic inline node): lets the end of a composition diff by text */
export const inlineText = (
  doc: PmNode,
  from: number,
  to: number,
): { text: string; children: PmNode[] } | null => {
  if (from >= to) return { text: '', children: [] }
  const $from = doc.resolve(from)
  if (!$from.sameParent(doc.resolve(to)) || !$from.parent.isTextblock) return null
  let ok = true
  let text = ''
  const children: PmNode[] = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isInline) return true
    if (node.isText) {
      const a = Math.max(from - pos, 0)
      const b = Math.min(to - pos, node.text!.length)
      const cut = a > 0 || b < node.text!.length ? node.cut(a, b) : node
      text += cut.text
      children.push(cut)
    } else if (node.isLeaf && node.nodeSize === 1) {
      text += '￼'
      children.push(node)
    } else ok = false
    return false
  })
  return ok ? { text, children } : null
}

/**
 * A composition over several paragraphs as one typed replacement in the document before it, so
 * that it is recorded like one; null: inside one paragraph, whose text is compared instead.
 */
export function composedStep(pending: PendingIme, doc: PmNode): TrackedStep | null {
  const { from, to, base, mapping } = pending
  const back = mapping.invert()
  const [start, end] = [back.map(from, -1), back.map(to, 1)]
  if (inlineText(base, start, end)) return null
  const step = new ReplaceStep(start, end, doc.slice(from, to))
  // the positions after it must be the document's own
  const size = step.apply(base).doc?.content.size
  return size === doc.content.size ? { step, docBefore: base } : null
}

const isParagraph = (node: PmNode | null | undefined): node is PmNode =>
  !!node && PARAGRAPH_NODE_TYPES.has(node.type.name)

/** what a deletion from inside one paragraph into another beside it took */
function joinedSlice({ step, docBefore }: TrackedStep): Slice | null {
  if (!(step instanceof ReplaceStep) || step.from === step.to) return null
  const slice = docBefore.slice(step.from, step.to)
  const { content, openStart, openEnd } = slice
  const joins = openStart === 1 && openEnd === 1 && content.childCount > 1
  return joins && isParagraph(content.firstChild) && isParagraph(content.lastChild) ? slice : null
}

const cellAt = ($pos: ResolvedPos) => {
  for (let depth = $pos.depth; depth > 0; depth--)
    if (/^docTable(Cell|Header)$/.test($pos.node(depth).type.name)) return $pos.before(depth)
  return null
}

/** false: a deletion from text into a table cell, out of one or between two, which no revision holds */
export const recordable = (tr: Transaction) =>
  !!tr.getMeta(TRACK_IGNORE) ||
  !!tr.getMeta('history$') ||
  !tr.steps.some((step, i) => {
    if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep)) return false
    const to = step instanceof ReplaceStep ? step.to : step.gapFrom
    // one token: a cell's own properties
    if (to - step.from < 2) return false
    const doc = tr.docs[i]!
    return cellAt(doc.resolve(step.from)) !== cellAt(doc.resolve(to))
  })

/** What the steps' splits and joins made of the top-level blocks. */
export function splitsAndJoins(steps: TrackedStep[], mapping: Mapping, doc: PmNode) {
  /** new position → the paragraph was there before (its split or join is not a new block) */
  const kept = new Map<number, boolean>()
  /** an empty paragraph made before one → the paragraph that was there */
  const originalAfter = new Map<number, number>()
  /** ranges of the old document whose paragraphs a join merged: restoreJoin records them */
  const joined: Array<{ from: number; to: number }> = []
  // where the recorder puts deleted text back: a paragraph holding some is not new
  const struck = steps.flatMap(({ step }, i) =>
    step instanceof ReplaceStep && step.from < step.to
      ? [mapping.slice(i + 1).map(step.from + step.slice.size, -1)]
      : [],
  )
  const isNew = ($pos: ResolvedPos) =>
    !struck.some((at) => at >= $pos.start(1) && at <= $pos.end(1))
  steps.forEach((tracked, i) => {
    const { step, docBefore } = tracked
    if (!(step instanceof ReplaceStep)) return
    const $from = docBefore.resolve(step.from)
    const $to = docBefore.resolve(step.to)
    if ($from.depth !== 1 || $to.depth !== 1) return
    const tail = mapping.slice(i + 1)
    const $first = doc.resolve(tail.map(step.from, -1))
    const $last = doc.resolve(tail.map(step.from + step.slice.size, 1))
    if (!$first.depth || !$last.depth) return
    if (joinedSlice(tracked)) {
      const back = mapping.slice(0, i).invert()
      joined.push({ from: back.map(step.from, -1), to: back.map(step.to, 1) })
      kept.set($last.before(1), true)
    }
    const { content, openStart, openEnd } = step.slice
    if (openStart !== 1 || openEnd !== 1 || content.childCount < 2) return
    if (!isParagraph($from.parent) || !isParagraph($to.parent)) return
    // the old text all on one side: the other side is a new paragraph; one after a section
    // break would hold the break, which Reject must not take out
    const before = $from.parentOffset === 0 && isNew($first)
    const after =
      !before &&
      isNew($last) &&
      !$to.parent.attrs.sectionBreak &&
      $to.parentOffset === $to.parent.content.size
    if (before) originalAfter.set($first.before(1), $last.before(1))
    kept.set($first.before(1), !before)
    doc.nodesBetween($first.after(1), $last.before(1), (_node, pos) => {
      if (pos >= $first.after(1) && pos < $last.before(1)) kept.set(pos, false)
      return false
    })
    kept.set($last.before(1), !after)
  })
  return { kept, originalAfter, joined }
}

/**
 * Where each top-level block of the file in [from, to] stands now (old position → new). Both
 * halves of a split keep the docxIndex, so a block whose range collapsed looks last.
 */
export function placesOf(old: PmNode, from: number, to: number, doc: PmNode, mapping: Mapping) {
  const places = new Map<number, number>()
  const taken = new Set<number>()
  for (const collapsed of [false, true])
    old.nodesBetween(from, to, (node, pos) => {
      const index = node.attrs.docxIndex
      const start = mapping.map(pos, 1)
      const isCollapsed = start >= mapping.map(pos + node.nodeSize, -1)
      if (typeof index !== 'number' || isCollapsed !== collapsed) return false
      // a list item left by a deletion from the one before it is found by its end
      const $end = doc.resolve(mapping.map(pos + node.nodeSize - 1, 1))
      const byEnd = $end.depth ? $end.before(1) : start
      const at = [mapping.map(pos, -1), start, byEnd].find(
        (p) => !taken.has(p) && doc.nodeAt(p)?.attrs.docxIndex === index,
      )
      if (at === undefined) return false
      places.set(pos, at)
      taken.add(at)
      return false
    })
  return places
}

export const ownBlock = (node: PmNode, author: string) =>
  node.attrs.blockRevision?.kind === 'ins' && node.attrs.blockRevision.author === author

/** The block tracked as deleted. Another's pending insertion stays pending under it (`over`), so
 *  that rejecting the deletion does not accept the block; a deletion stays its author's. */
export const deletedBlock = (node: PmNode, author: string, date: string) => {
  const held = node.attrs.blockRevision
  const revision = { kind: 'del', author, date, ...(held?.kind === 'ins' ? { over: held } : {}) }
  return node.type.create(
    { ...node.attrs, blockRevision: held?.kind === 'del' ? held : revision },
    node.content,
    node.marks,
  )
}

/**
 * Put back what a deletion over paragraphs took, at the join `at`: the paragraphs stand apart
 * again, their text struck, those between them deleted blocks. A paragraph made since the file
 * was opened joins for good. Returns the end of what was put back; null: no such deletion.
 */
export function restoreJoin(
  tr: Transaction,
  at: number,
  tracked: TrackedStep,
  recorder: {
    author: string
    date: string
    /** deleted inline content, struck; the author's own insertions are gone */
    strike(content: Fragment): PmNode[]
  },
): number | null {
  const { step, docBefore } = tracked
  const { author, date, strike } = recorder
  const $at = tr.doc.resolve(at)
  if (!(step instanceof ReplaceStep) || step.from === step.to || !isParagraph($at.parent))
    return null
  const insert = (content: PmNode[]) => {
    const size = tr.doc.content.size
    if (content.length) tr.insert(at, content)
    return at + tr.doc.content.size - size
  }
  const removed = joinedSlice(tracked)
  if (!removed) {
    // from a paragraph's start: the whole ones are recorded as deleted blocks, this is the rest
    const { content, openStart, openEnd } = docBefore.slice(step.from, step.to)
    return openStart === 0 && openEnd === 1 && isParagraph(content.lastChild)
      ? insert(strike(content.lastChild.content))
      : null
  }
  const nodes = removed.content.content
  const first = nodes[0]!
  const last = nodes.at(-1)!
  const topLevel = $at.depth === 1
  const between = nodes.slice(1, -1).filter((node) => !ownBlock(node, author))
  const [a, b] = [first.attrs.docxIndex, last.attrs.docxIndex]
  const isNew =
    a == null || b == null || a === b || ownBlock(first, author) || ownBlock(last, author)
  if (topLevel && isNew && between.length === 0) {
    const [newFirst, newLast] = [ownBlock(first, author), ownBlock(last, author)]
    if (newFirst !== newLast) {
      // the text of the new paragraph stays an insertion in the one it joined
      const ins = tr.doc.type.schema.marks.ins!.create({ author, date })
      if (newFirst) tr.addMark($at.start(), at, ins)
      else tr.addMark(at, $at.end(), ins)
      if (newFirst) tr.setNodeMarkup($at.before(), last.type, last.attrs)
    }
    return insert([...strike(first.content), ...strike(last.content)])
  }
  const struck = (node: PmNode) => node.copy(Fragment.from(strike(node.content)))
  const middle = topLevel
    ? between.map((node) => deletedBlock(node, author, date))
    : nodes.slice(1, -1).map(struck)
  const back = [struck(first), ...middle, struck(last)]
  // a cell cannot save a deleted paragraph; its paragraphs join when no text goes with them
  if (!topLevel && back.every((node) => !node.content.size)) return null
  tr.setNodeMarkup($at.before(), first.type, first.attrs)
  const slice = new Slice(Fragment.from(back), 1, 1)
  tr.step(new ReplaceStep(at, at, slice))
  return at + slice.size
}
