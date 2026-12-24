// SPDX-License-Identifier: Apache-2.0
// What sits in the mark of a paragraph stays with the paragraph's end: its section break when that
// is joined, or split by a paste (docs-source-roundtrip.md, Section breaks stay), and the tracked
// change of the mark when the paragraph is split (docs-word-fidelity.md, 10, Paragraph marks).
import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Mapping, ReplaceStep } from '@tiptap/pm/transform'
import { TRACK_IGNORE } from '../revision-fields'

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
            const settled = from.getMeta(TRACK_IGNORE) || from.getMeta('history$')
            if (settled || !(step instanceof ReplaceStep)) return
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
            if ($to.depth !== 1 || !sectionBreak || docxIndex == null) return
            const end = mapping.slice(i).mapResult($to.end(), 1)
            const $end = tr.doc.resolve(end.pos)
            if (end.deletedAcross || $end.depth !== 1 || !$end.parent.isTextblock) return
            const { attrs } = $end.parent
            if (attrs.sectionBreak && attrs.docxIndex === docxIndex) return
            tr.setNodeMarkup($end.before(), undefined, { ...attrs, docxIndex, sectionBreak })
          })
          return tr.docChanged ? tr : null
        },
      }),
    ]
  },
})
