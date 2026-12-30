// SPDX-License-Identifier: Apache-2.0
// What sits in the mark of a paragraph stays with the paragraph's end: its section break when that
// is joined, or split by a paste (docs-source-roundtrip.md, Section breaks stay), and the tracked
// change of the mark when the paragraph is split (docs-word-fidelity.md, 10, Paragraph marks).
// A join also keeps the bookmarks and comment ends of the paragraph it takes in.
import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { addBookmark, bookmarkNames, markBookmarks } from '../bookmarks'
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

function keepBookmarks(tr: Transaction, before: PmNode, step: ReplaceStep, later: Mapping) {
  const from = before.resolve(step.from)
  const to = before.resolve(step.to)
  if (!from.parent.isTextblock || !to.parent.isTextblock) return
  const same = from.sameParent(to)
  // Only a bookmark spanning the entire paragraph survives typing over its text.
  if (same && !step.slice.openStart) {
    if (from.parentOffset || to.pos !== to.end() || !from.parent.childCount) return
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
  for (const at of left.sameParent(right) ? [left] : [left, right]) {
    for (const key of ['bookmarks', 'hiddenBookmarks']) {
      const held = at.parent.attrs[key] as string[] | null
      if (!held) continue
      const rest = held.filter((name) => !first.includes(name) && !last.has(name))
      if (rest.length !== held.length)
        tr.setNodeAttribute(at.before(), key, rest.length ? rest : null)
    }
  }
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
            keepBookmarks(tr, docBefore, step, mapping.slice(i + 1))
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
