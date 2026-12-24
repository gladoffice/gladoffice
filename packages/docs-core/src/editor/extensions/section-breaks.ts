// SPDX-License-Identifier: Apache-2.0
// A section break sits in the mark of its paragraph: joined to the one before, that mark is the
// one left (docs-source-roundtrip.md, Section breaks stay).
import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Mapping, ReplaceStep } from '@tiptap/pm/transform'
import { TRACK_IGNORE } from '../revision-fields'
import { joinedSlice } from '../tracked-splits'

export const SectionBreakJoin = Extension.create({
  name: 'sectionBreakJoin',
  // after Track Changes, which sets the paragraphs of a tracked join apart again
  priority: 50,
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction(transactions, _old, state) {
          const steps = transactions.flatMap(({ steps, docs }) =>
            steps.map((step, i) => ({ step, docBefore: docs[i]! })),
          )
          const mapping = new Mapping(steps.map(({ step }) => step.getMap()))
          const tr = state.tr.setMeta(TRACK_IGNORE, true)
          steps.forEach((tracked, i) => {
            const { step } = tracked
            if (!(step instanceof ReplaceStep)) return
            const slice = joinedSlice(tracked)
            const { sectionBreak, docxIndex } = slice?.content.lastChild?.attrs ?? {}
            if (!sectionBreak || docxIndex == null) return
            if (tr.doc.children.some((node) => node.attrs.docxIndex === docxIndex)) return
            const $at = tr.doc.resolve(mapping.slice(i).map(step.from, -1))
            if ($at.depth !== 1 || !$at.parent.isTextblock) return
            const attrs = { ...$at.parent.attrs, docxIndex, sectionBreak }
            tr.setNodeMarkup($at.before(), undefined, attrs)
          })
          return tr.docChanged ? tr : null
        },
      }),
    ]
  },
})
