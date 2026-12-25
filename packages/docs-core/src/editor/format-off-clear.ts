// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension } from '@tiptap/core'
import type { Mark as PmMark } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { changedRanges } from './carried-ranges'

/** Imported runs carry explicit Word off-switches (w:b/w:i val=0 → docTextStyle
 * boldOff/italicOff, painted as font-weight/style:normal). They coexist with a
 * later user toggle: the toggle only adds the bold/italic mark, and since the
 * docTextStyle span renders INSIDE the strong/em, the off-switch wins the paint
 * while isActive() and the saved file both say bold — the ribbon lights and the
 * reopened document is bold, but the live text never changes (task#426).
 * Word semantics: bolding a b=0 run replaces the off-switch. Enforce that at
 * the model level — whenever an edit leaves text (or storedMarks) carrying both
 * the format mark and its off-switch, retire the off-switch (true → false, not
 * null: the run still knows it was explicitly off). Un-bolding such text puts
 * the off-switch back (false → true), because the inherited weight — paragraph
 * style, table first row, docDefaults — would otherwise paint bold while
 * rawRPr keeps saving the original w:b=0. Save output is unaffected
 * (runFromMarks never reads the Off attrs). */
const FORMAT_OFF_PAIRS = [
  { mark: 'bold', off: 'boldOff' },
  { mark: 'italic', off: 'italicOff' },
] as const

export const FormatOffClearExtension = Extension.create({
  name: 'formatOffClear',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('formatOffClear'),
        appendTransaction: (trs, _old, state) => {
          if (!trs.some((tr) => tr.docChanged || tr.storedMarksSet)) return null
          const styleType = state.schema.marks.docTextStyle
          if (!styleType) return null
          let tr: typeof state.tr | null = null

          const clearedAttrs = (marks: readonly PmMark[]): Record<string, unknown> | null => {
            const style = marks.find((m) => m.type === styleType)
            if (!style) return null
            let attrs = style.attrs
            for (const { mark, off } of FORMAT_OFF_PAIRS) {
              const on = marks.some((m) => m.type.name === mark)
              if (attrs[off] === true && on) attrs = { ...attrs, [off]: false }
              else if (attrs[off] === false && !on) attrs = { ...attrs, [off]: true }
            }
            return attrs === style.attrs ? null : attrs
          }

          const docTrs = trs.filter((t) => t.docChanged)
          if (docTrs.length) {
            const whole = [{ from: 0, to: state.doc.content.size }]
            // the steps Track Changes adds to a large Replace All stand between its own, and each
            // would move the ranges of all of them
            const isLarge = docTrs.length > 1 && docTrs[0]!.steps.length > 1000
            for (const { from, to } of (!isLarge && changedRanges(docTrs)) || whole) {
              state.doc.nodesBetween(from, to, (node, pos) => {
                if (!node.isText) return
                const attrs = clearedAttrs(node.marks)
                if (!attrs) return
                tr ??= state.tr
                tr.addMark(pos, pos + node.nodeSize, styleType.create(attrs))
              })
            }
          }

          const stored = state.storedMarks
          if (stored) {
            const attrs = clearedAttrs(stored)
            if (attrs) {
              tr ??= state.tr
              tr.setStoredMarks(
                stored.map((m) => (m.type === styleType ? styleType.create(attrs) : m)),
              )
            }
          }
          return tr
        },
      }),
    ]
  },
})
