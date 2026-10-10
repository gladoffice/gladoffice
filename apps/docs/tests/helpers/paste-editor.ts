// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share the existing paste editor fixture with Svelte component tests.
import { Editor } from '@tiptap/core'
import { DOMParser as PmDOMParser, Slice as PmSlice } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  consumeForeignPaste,
  caretParaFormat,
  caretStyleMark,
  mergeFormattingFragment,
  lastForeignPasteMode,
  takeTextReroute,
} from '@gladoffice/docs-core/editor/paste-options'
import { pasteTextSlice } from '@gladoffice/docs-core/editor/paste-text'
import { isForeignPasteHtml } from '@gladoffice/docs-core/editor/paste-web-html'

/** An editor with the two App paste lanes a mode change depends on: the
 *  transformPasted merge branch and the empty-paragraph wholesale lane
 *  (plus the text-mode reroute), all reading the current insertion point. */
export function makePasteEditor() {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            {
              type: 'text',
              text: 'host',
              marks: [{ type: 'docTextStyle', attrs: { font: 'Calibri', fontAscii: 'Calibri' } }],
            },
          ],
        },
        { type: 'docParagraph' },
      ],
    },
    editorProps: {
      // Browser E2E covers scrolling; JSDOM has no Range geometry.
      handleScrollToSelection: () => true,
      transformPasted: (slice, view) => {
        const mode = consumeForeignPaste()
        if (mode !== 'merge') return slice
        const schema = view.state.schema
        const marks = view.state.storedMarks ?? view.state.selection.$from.marks()
        return new PmSlice(
          mergeFormattingFragment(
            slice.content,
            schema,
            caretStyleMark(marks, schema),
            caretParaFormat(view.state.selection.$from, schema),
          ),
          slice.openStart,
          slice.openEnd,
        )
      },
      handlePaste: (view, event) => {
        const data = event.clipboardData!
        const html = data.getData('text/html')
        if (takeTextReroute()) {
          const slice = pasteTextSlice(data.getData('text/plain'), view.state.selection.$from, view)
          view.dispatch(view.state.tr.replaceSelection(slice))
          return true
        }
        const { $from, empty } = view.state.selection
        if (!(html && empty && $from.parent.isTextblock && $from.parent.content.size === 0)) {
          return false
        }
        const dom = new window.DOMParser().parseFromString(html, 'text/html')
        let content = PmDOMParser.fromSchema(view.state.schema).parse(dom.body).content
        if (isForeignPasteHtml(html) && lastForeignPasteMode() === 'merge') {
          const schema = view.state.schema
          const marks = view.state.storedMarks ?? $from.marks()
          content = mergeFormattingFragment(
            content,
            schema,
            caretStyleMark(marks, schema),
            caretParaFormat($from, schema),
          )
        }
        view.dispatch(view.state.tr.replaceWith($from.before(1), $from.after(1), content))
        return true
      },
    },
  })
}

export function caretIntoEmptyParagraph(editor: Editor) {
  const calibri = editor.state.schema.marks.docTextStyle!.create({
    font: 'Calibri',
    fontAscii: 'Calibri',
  })
  const pos = editor.state.doc.content.size - 1
  editor.view.dispatch(
    editor.state.tr
      .setSelection(TextSelection.create(editor.state.doc, pos))
      .setStoredMarks([calibri]),
  )
}

export function runFonts(editor: Editor): string[] {
  const out: string[] = []
  editor.state.doc.descendants((node) => {
    if (node.isText) {
      const style = node.marks.find((mark) => mark.type.name === 'docTextStyle')
      out.push(`${node.text}:${style?.attrs.font ?? '-'}`)
    }
    return true
  })
  return out
}
