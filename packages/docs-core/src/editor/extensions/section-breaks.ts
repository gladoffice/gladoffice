// SPDX-License-Identifier: Apache-2.0
// What sits in the mark of a paragraph stays with the paragraph's end: its section break when that
// is joined, or split by a paste (docs-source-roundtrip.md, Section breaks stay), and the tracked
// change of the mark when the paragraph is split (docs-word-fidelity.md, 10, Paragraph marks).
// A join also keeps the bookmarks and comment ends of the paragraph it takes in.
import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { addBookmark, bookmarkNames, bookmarkRanges, markBookmarks } from '../bookmarks'
import { Plugin, type Transaction } from '@tiptap/pm/state'
import { Mapping, ReplaceStep } from '@tiptap/pm/transform'
import { isIgnored, TRACK_IGNORE } from '../revision-fields'

function takeComments(doc: PmNode, joined: PmNode, last: PmNode) {
  const attrs: Record<string, string[]> = {}
  for (const key of ['commentStarts', 'commentEnds']) {
    const ids = new Set<string>(last.attrs[key])
    if (!ids.size) continue
    doc.descendants((node) => node.attrs[key]?.forEach((id: string) => ids.delete(id)))
    if (ids.size) attrs[key] = [...(joined.attrs[key] ?? []), ...ids]
  }
  return Object.keys(attrs).length ? attrs : null
}

/** What Track Changes strikes stays in the document, and so do its bookmarks: on their paragraph, or
 *  on all of its text when that now stands in several or beside new text. False when the first
 *  paragraph went for good, as one's own insertion does: only the last one's are placed then. */
function keepRecordedBookmarks(tr: Transaction, before: PmNode, step: ReplaceStep, later: Mapping) {
  const paragraphs = (doc: PmNode, from: number, to: number) => {
    const found: { pos: number; node: PmNode }[] = []
    doc.nodesBetween(from, to, (node, pos) => {
      if (node.isTextblock) found.push({ pos, node })
      return !node.isTextblock
    })
    return found
  }
  const [from, to] = [before.resolve(step.from).before(), before.resolve(step.to).after()]
  const was = paragraphs(before, from, to).map(({ node }) => node)
  const now = paragraphs(tr.doc, later.map(from, -1), later.map(step.getMap().map(to, 1), 1))
  const [first, last] = [was[0]!, was.at(-1)!]
  // an Enter or a paste put in the other marks
  const marks = new Set([null, ...was.map(({ attrs }) => attrs.paraMarkIns)])
  const isOld = ({ node }: { node: PmNode }) => marks.has(node.attrs.paraMarkIns)
  const { paraMarkIns } = first.attrs
  const end =
    first === last
      ? now.length - 1
      : now.findIndex((p) => (paraMarkIns ? p.node.attrs.paraMarkIns === paraMarkIns : isOld(p)))
  const start = now.slice(0, -1).map(isOld).lastIndexOf(true) + 1
  const own = end < 0 ? [] : [{ node: first, parts: now.slice(0, end + 1) }]
  if (first !== last) own.push({ node: last, parts: now.slice(start) })
  for (const { node: old, parts } of own) {
    const names = bookmarkNames(old)
    if (!names.length) continue
    for (const { pos } of now) dropAnchors(tr, pos, names)
    const isNew = ({ marks }: PmNode) => {
      const ins = marks.find(({ type }) => type.name === 'ins')
      return !!ins && !old.children.some((child) => ins.isInSet(child.marks))
    }
    const holding = parts.filter(({ node }) => node.children.some((child) => !isNew(child)))
    const whole = holding.length < 2 && !holding[0]?.node.children.some(isNew)
    if (!whole)
      for (const { pos, node } of holding)
        node.forEach((child, offset) => {
          const at = pos + 1 + offset
          if (!isNew(child)) markBookmarks(tr, at, at + child.nodeSize, names)
        })
    else {
      const held = bookmarkRanges(tr.doc)
      const at = (holding[0] ?? parts.at(-1)!).pos + 1
      for (const name of names) if (!held.has(name)) addBookmark(tr, at, at, name)
    }
  }
  return end >= 0
}

function dropAnchors(tr: Transaction, pos: number, names: string[]) {
  for (const key of ['bookmarks', 'hiddenBookmarks']) {
    const held = tr.doc.nodeAt(pos)!.attrs[key] as string[] | null
    const rest = held?.filter((name) => !names.includes(name))
    if (rest && rest.length !== held!.length)
      tr.setNodeAttribute(pos, key, rest.length ? rest : null)
  }
}

function keepBookmarks(
  tr: Transaction,
  before: PmNode,
  step: ReplaceStep,
  later: Mapping,
  recorded: boolean,
) {
  const from = before.resolve(step.from)
  const to = before.resolve(step.to)
  if (!from.parent.isTextblock || !to.parent.isTextblock) return
  const same = from.sameParent(to)
  // Only a bookmark spanning the entire paragraph survives typing over its text.
  if (same && !step.slice.openStart) {
    const { childCount } = from.parent
    if (!childCount) return
    const atEnd = to.pos === to.end()
    if (from.parentOffset || !atEnd) {
      // a bookmark that goes on in another paragraph has no end here for text to stand behind
      const edge = !step.slice.size ? -1 : atEnd ? childCount - 1 : from.parentOffset ? -1 : 0
      const near = edge < 0 ? [] : bookmarkNames(from.parent.child(edge))
      if (!near.length) return
      const start = later.map(from.pos, -1)
      const parent = tr.doc.resolve(start)
      const ranges = bookmarkRanges(tr.doc)
      const through = near.filter((name) => {
        const range = ranges.get(name)
        return range && (atEnd ? range.to > parent.end() : range.from < parent.start())
      })
      markBookmarks(tr, start, later.map(from.pos + step.slice.size), through)
      return
    }
    const end = bookmarkNames(from.parent.lastChild!)
    const names = bookmarkNames(from.parent.firstChild!).filter((name) => end.includes(name))
    if (!names.length) return
    const at = tr.doc.resolve(later.map(step.from, -1))
    if (at.parent.content.size) markBookmarks(tr, at.start(), at.end(), names)
    else for (const name of names) addBookmark(tr, at.pos, at.pos, name)
    return
  }

  const first = bookmarkNames(from.parent)
  const last = new Set(same ? first : bookmarkNames(to.parent))
  if (!first.length && !last.size) return
  if (recorded) {
    if (keepRecordedBookmarks(tr, before, step, later)) return
    last.clear()
  }
  const left = tr.doc.resolve(later.map(step.from, -1))
  const right = tr.doc.resolve(later.map(step.from + step.slice.size, 1))
  // A drag can move the second paragraph's opening to the drop.
  if (!same && last.size && !left.parent.attrs.paraMarkDel && later.from < later.to) {
    tr.doc.descendants((node, pos) => {
      if (!node.isTextblock) return
      if (pos !== right.before()) for (const name of bookmarkNames(node)) last.delete(name)
      return false
    })
  }
  // A split can copy the paragraph anchors. Only the surviving text should carry them.
  for (const at of left.sameParent(right) ? [left] : [left, right])
    dropAnchors(tr, at.before(), [...first, ...last])
  markBookmarks(tr, left.start(), left.pos, first)
  markBookmarks(tr, right.pos, right.end(), [...last])
  // An empty paragraph has no text to carry its names through a join.
  if (!from.parent.content.size) for (const name of first) addBookmark(tr, left.pos, left.pos, name)
  if (!same && !to.parent.content.size)
    for (const name of last) addBookmark(tr, right.pos, right.pos, name)
}

export const SectionBreakKeeper = Extension.create({
  name: 'sectionBreakKeeper',
  // after Track Changes, which sets the paragraphs of a tracked join apart again
  priority: 50,
  addProseMirrorPlugins() {
    const { storage } = this.editor
    return [
      new Plugin({
        appendTransaction(transactions, _old, state) {
          const steps = transactions.flatMap((from) =>
            from.steps.map((step, i) => ({ step, docBefore: from.docs[i]!, from })),
          )
          const mapping = new Mapping(steps.map(({ step }) => step.getMap()))
          const tr = state.tr.setMeta(TRACK_IGNORE, true)
          steps.forEach(({ step, docBefore, from }, i) => {
            // the recorder and Undo put breaks where they belong
            if (isIgnored(from) || !(step instanceof ReplaceStep)) return
            const { content, openStart, openEnd } = step.slice
            // the ends a split puts in are new: only the last paragraph keeps the old one
            const recorded = storage.trackChanges?.enabled
            if (!recorded && openStart && openEnd && docBefore.resolve(step.from).depth === 1)
              for (let n = 0, at = step.from - 1; n < content.childCount - 1; n++) {
                at += content.child(n).nodeSize
                const end = mapping.slice(i + 1).mapResult(at - 1, -1)
                const $end = tr.doc.resolve(end.pos)
                const { attrs } = $end.parent
                if (!end.deletedAcross && (attrs.paraMarkIns || attrs.paraMarkDel))
                  tr.setNodeMarkup($end.before(), undefined, {
                    ...attrs,
                    paraMarkIns: null,
                    paraMarkDel: null,
                  })
              }
            keepBookmarks(tr, docBefore, step, mapping.slice(i + 1), !!recorded)
            const $to = docBefore.resolve(step.to)
            const { sectionBreak, docxIndex } = $to.parent.attrs
            const breaks = $to.depth === 1 && sectionBreak && docxIndex != null
            // text of the joined paragraph is left; a cell's writer keeps its comment ends
            const joins =
              $to.depth === 1 &&
              step.to < $to.end() &&
              !docBefore.resolve(step.from).sameParent($to)
            if (!$to.parent.isTextblock || (!breaks && !joins)) return
            const end = mapping.slice(i).mapResult($to.end(), 1)
            const $end = tr.doc.resolve(end.pos)
            if (end.deletedAcross || !$end.parent.isTextblock) return
            const { attrs } = $end.parent
            const anchors = joins ? takeComments(tr.doc, $end.parent, $to.parent) : null
            const moved = breaks && !(attrs.sectionBreak && attrs.docxIndex === docxIndex)
            if (!anchors && (!moved || $end.depth !== 1)) return
            tr.setNodeMarkup($end.before(), undefined, {
              ...attrs,
              ...anchors,
              ...(moved && $end.depth === 1 && { docxIndex, sectionBreak }),
            })
          })
          return tr.docChanged ? tr : null
        },
      }),
    ]
  },
})
