// SPDX-License-Identifier: Apache-2.0
// A section break sits in the mark of its paragraph, so it stays with the paragraph's end when
// that is joined, or split by a paste (docs-source-roundtrip.md, Section breaks stay).
import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Mapping, ReplaceStep } from '@tiptap/pm/transform'
import { TRACK_IGNORE } from '../revision-fields'

export const SectionBreakKeeper = Extension.create({
  name: 'sectionBreakKeeper',
  // after Track Changes, which sets the paragraphs of a tracked join apart again
  priority: 50,
  addProseMirrorPlugins() {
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
