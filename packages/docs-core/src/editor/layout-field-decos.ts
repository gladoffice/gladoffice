// SPDX-License-Identifier: Apache-2.0
// Body fields evaluated against the page layout (PAGEREF; docs/spec/docs-layout-fields.md):
// the cached result is hidden and the layout's result drawn in its place, as decorations
// only, so the document model and its saved XML keep the file's cached text.
import { Extension } from '@tiptap/core'
import type { Mark, Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { EditorView } from '@tiptap/pm/view'
import type { LayoutFields, LayoutPara } from '../layout-fields'
import { fieldMarks } from './field-codes'
import { NOT_EXPORTED } from './not-exported'
import type { LayoutBatch } from './pagination-gaps'

const fieldKey = new PluginKey<{ set: DecorationSet; sig: string }>('layoutFieldResults')

export const LayoutFieldsExtension = Extension.create({
  name: 'layoutFieldResults',
  addProseMirrorPlugins() {
    return [
      new Plugin<{ set: DecorationSet; sig: string }>({
        key: fieldKey,
        state: {
          init: () => ({ set: DecorationSet.empty, sig: '' }),
          apply(tr, value) {
            const next = tr.getMeta(fieldKey) as { set: DecorationSet; sig: string } | undefined
            if (next) return next
            // results ride edits until the next layout pass recomputes them
            return tr.docChanged ? { set: value.set.map(tr.mapping, tr.doc), sig: '' } : value
          },
        },
        props: {
          decorations(state) {
            return fieldKey.getState(state)?.set
          },
        },
      }),
    ]
  },
})

interface FieldRange {
  from: number
  to: number
  instr: string
  text: string
  marks: readonly Mark[]
}

/** contiguous text carrying one instrField mark instance, in document order */
export function instrFieldRanges(doc: PmNode): FieldRange[] {
  const out: FieldRange[] = []
  doc.descendants((node, pos) => {
    const marks = fieldMarks(node)
    const mark = marks.find((m) => m.type.name === 'instrField')
    if (!mark) return !node.isText
    const last = out[out.length - 1]
    if (node.isText && last && last.to === pos && last.marks.some((m) => m.eq(mark))) {
      last.to = pos + node.nodeSize
      last.text += node.text ?? ''
    } else {
      out.push({
        from: pos,
        to: pos + node.nodeSize,
        instr: String(mark.attrs.instr ?? ''),
        text: node.text ?? '',
        marks,
      })
    }
    return false
  })
  return out
}

/** layout inputs of one top-level block: its style, text and every bookmark it holds */
export function layoutParaOf(node: PmNode, top: number): LayoutPara {
  const bookmarks: string[] = []
  const collect = (n: PmNode) => {
    for (const key of ['bookmarks', 'hiddenBookmarks'] as const) {
      const list = n.attrs?.[key] as unknown
      if (Array.isArray(list)) bookmarks.push(...(list as string[]))
    }
  }
  collect(node)
  node.descendants((n) => {
    if (n.isText) return false
    collect(n)
    return true
  })
  const styleId = node.attrs?.styleId as string | null | undefined
  // a protected passthrough block shows its preview text
  const text = node.textContent.trim() || String(node.attrs?.previewText ?? '').trim()
  return { top, text, bookmarks, ...(styleId ? { styleId } : {}) }
}

/** show the layout's results of the body's fields (PAGEREF); unchanged results dispatch nothing */
export function setBodyFieldResults(
  view: EditorView,
  fields: LayoutFields,
  batch?: LayoutBatch,
): void {
  const decos: Decoration[] = []
  const sig: string[] = []
  for (const r of instrFieldRanges(view.state.doc)) {
    const shown = fields.bodyField(r.instr)
    if (shown === null || shown === r.text) continue
    sig.push(`${r.from}:${shown}`)
    decos.push(Decoration.inline(r.from, r.to, { class: 'doc-field-cached', ...NOT_EXPORTED }))
    decos.push(
      Decoration.widget(
        r.from,
        () => {
          const span = document.createElement('span')
          span.className = 'doc-field-result'
          span.contentEditable = 'false'
          span.textContent = shown
          return span
        },
        { side: 1, marks: [...r.marks], key: `field-${r.from}-${shown}` },
      ),
    )
  }
  const key = sig.join('|')
  if ((fieldKey.getState(view.state)?.sig ?? '') === key) return
  const value = { set: DecorationSet.create(view.state.doc, decos), sig: key }
  if (batch) batch.set(fieldKey, value)
  else view.dispatch(view.state.tr.setMeta(fieldKey, value).setMeta('addToHistory', false))
}
