// SPDX-License-Identifier: Apache-2.0
// What sits in the mark of a paragraph stays with the paragraph's end: its section break when that
// is joined, or split by a paste (docs-source-roundtrip.md, Section breaks stay), and the tracked
// change of the mark when the paragraph is split (docs-word-fidelity.md, 10, Paragraph marks).
// A join also keeps the bookmarks and comment ends of the paragraph it takes in.
import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { Mapping, ReplaceStep } from '@tiptap/pm/transform'
import { isIgnored, joinedAnchors, PARAGRAPH_ANCHORS, TRACK_IGNORE } from '../revision-fields'

/** `joined` with what `last` holds and nothing else in the document does, as a drag's copy may */
function takenAnchors(doc: PmNode, joined: PmNode, last: PmNode) {
  const all = PARAGRAPH_ANCHORS.map((name) => last.attrs[name] ?? [])
  if (!all.some((ids) => ids.length)) return null
  const held = PARAGRAPH_ANCHORS.map(() => new Set<string>())
  doc.descendants(({ attrs }) =>
    PARAGRAPH_ANCHORS.forEach((name, i) => attrs[name]?.forEach((id: string) => held[i]!.add(id))),
  )
  const left = all.map((ids: string[], i) => ids.filter((id) => !held[i]!.has(id)))
  if (!left.some((ids) => ids.length)) return null
  const attrs = Object.fromEntries(PARAGRAPH_ANCHORS.map((name, i) => [name, left[i]]))
  return joinedAnchors(joined, last.type.create({ ...last.attrs, ...attrs }))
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
            const $to = docBefore.resolve(step.to)
            const { sectionBreak, docxIndex } = $to.parent.attrs
            const breaks = $to.depth === 1 && sectionBreak && docxIndex != null
            // text of the joined paragraph is left; a cell's writer keeps its anchors at their text
            const joins =
              $to.depth === 1 &&
              step.to < $to.end() &&
              !docBefore.resolve(step.from).sameParent($to)
            if (!$to.parent.isTextblock || (!breaks && !joins)) return
            const end = mapping.slice(i).mapResult($to.end(), 1)
            const $end = tr.doc.resolve(end.pos)
            if (end.deletedAcross || !$end.parent.isTextblock) return
            const { attrs } = $end.parent
            const anchors = joins ? takenAnchors(tr.doc, $end.parent, $to.parent) : null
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
