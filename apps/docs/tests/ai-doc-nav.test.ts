// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { carryNumbers, numberBlocks } from '@gladoffice/docs-core/ai/block-numbers'
import { navigateToBlock, parseDocNavHref } from '@gladoffice/docs-core/ai/doc-nav'
import { AGENT_SYSTEM_PROMPT } from '@gladoffice/docs-core/ai/protocol'

const editors = new Set<Editor>()
afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors.clear()
})

describe('doc-nav href parsing', () => {
  it('accepts docnav block hrefs and rejects everything else', () => {
    expect(parseDocNavHref('docnav://block/7')).toBe(7)
    expect(parseDocNavHref('docnav://block/0')).toBe(0)
    expect(parseDocNavHref('docnav://block/-1')).toBeNull()
    expect(parseDocNavHref('docnav://para/7')).toBeNull()
    expect(parseDocNavHref('https://example.com')).toBeNull()
  })
})

describe('navigateToBlock', () => {
  function createEditor(content: unknown[]): Editor {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      content: { type: 'doc', content } as never,
    })
    editors.add(editor)
    return editor
  }
  const para = (t: string) => ({
    type: 'docParagraph',
    attrs: { docxIndex: null },
    content: [{ type: 'text', text: t }],
  })
  const image = () => ({
    type: 'docProtected',
    attrs: { docxIndex: null, blockType: 'image', label: 'Image', imageWidthPx: 10 },
  })

  it('selects the cited textblock content', () => {
    const editor = createEditor([para('first'), para('second target'), para('third')])
    navigateToBlock(editor, 1)
    const { from, to } = editor.state.selection
    expect(editor.state.doc.textBetween(from, to)).toBe('second target')
  })

  it('a cited block is found after the user added one before it, a deleted one leaves the view', () => {
    const editor = createEditor([para('first'), para('second target'), para('third')])
    numberBlocks(editor.state.doc)
    editor.on('transaction', ({ transaction }) => carryNumbers(transaction))
    editor.commands.insertContentAt(0, para('typed'))
    navigateToBlock(editor, 1)
    const { from, to } = editor.state.selection
    expect(editor.state.doc.textBetween(from, to)).toBe('second target')
    editor.commands.deleteRange({ from: 0, to: editor.state.doc.child(0).nodeSize * 2 })
    editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    const { selection } = editor.state
    navigateToBlock(editor, 0)
    expect(editor.state.selection.eq(selection)).toBe(true)
  })

  it('does not throw on atom blocks (images) or out-of-range indexes', () => {
    const editor = createEditor([para('text'), image()])
    expect(() => navigateToBlock(editor, 1)).not.toThrow()
    expect(() => navigateToBlock(editor, 99)).not.toThrow()
    expect(() => navigateToBlock(editor, -3)).not.toThrow()
  })
})

describe('system prompt', () => {
  it('teaches the docnav citation format', () => {
    expect(AGENT_SYSTEM_PROMPT).toContain('docnav://block/N')
  })

  it('carries the template-filling workflow', () => {
    expect(AGENT_SYSTEM_PROMPT).toContain('# Template filling')
    expect(AGENT_SYSTEM_PROMPT).toContain('never invent facts to fill a field')
  })
})
