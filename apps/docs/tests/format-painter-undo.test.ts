// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: imports the moved Docs core from @gladoffice/docs-core.
import { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { applyPainterFormat, type PainterFormat } from '@gladoffice/docs-core/editor/format-painter'

const para = (text: string) => ({
  type: 'docParagraph',
  attrs: {},
  content: [{ type: 'text', text }],
})

const HEADING: PainterFormat = {
  marks: [],
  block: { type: 'docHeading', attrs: { level: 1, styleId: 'Heading1' } },
}

const types = (editor: Editor) => editor.state.doc.content.content.map((n) => n.type.name)

describe('format painter undo grouping', () => {
  it.each(['read-only', 'destroyed'])('does not brush a %s editor', (state) => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: { type: 'doc', content: [para('alpha one')] },
      editorProps: { handleScrollToSelection: () => true },
    })
    const before = editor.getJSON()
    if (state === 'destroyed') editor.destroy()
    else editor.setEditable(false)
    try {
      expect(() => applyPainterFormat(editor, HEADING, 1, 6, 1)).not.toThrow()
      if (!editor.isDestroyed) expect(editor.getJSON()).toEqual(before)
    } finally {
      editor.destroy()
    }
  })

  it('undoes quick strokes on neighbouring paragraphs one at a time', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: {
        type: 'doc',
        content: [para('alpha one'), para('beta two'), para('gamma')],
      } as never,
    })
    applyPainterFormat(editor, HEADING, 1, 6, 1)
    applyPainterFormat(editor, HEADING, 12, 16, 12)
    expect(types(editor)).toEqual(['docHeading', 'docHeading', 'docParagraph'])
    editor.commands.undo()
    expect(types(editor)).toEqual(['docHeading', 'docParagraph', 'docParagraph'])
    editor.commands.undo()
    expect(types(editor)).toEqual(['docParagraph', 'docParagraph', 'docParagraph'])
    editor.destroy()
  })
})
