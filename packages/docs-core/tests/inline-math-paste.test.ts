// SPDX-License-Identifier: Apache-2.0
// Pasted HTML never supplies an inline equation's markup (docs/spec/docs-native-clipboard.md).
import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '../src/editor/extensions'
import { inlineEquationNodeJson } from '../src/editor/equation'
import { markdownPasteHtml } from '../src/editor/markdown-paste'

// jsdom has no ClipboardEvent; ProseMirror's pasteHTML only needs the constructor
;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
})

function editor() {
  const element = document.body.appendChild(document.createElement('div'))
  const created = new Editor({ element, extensions: editorExtensions })
  editors.push(created)
  return created
}

function inlineMath(target: Editor) {
  let attrs: Record<string, unknown> | undefined
  target.state.doc.descendants((node) => {
    if (node.type.name === 'docInlineMath') attrs = node.attrs
  })
  return attrs
}

const payload = '&lt;img src=x id=pwn onerror=&quot;window.__pwned=1&quot;&gt;'
const omml = '&lt;m:oMath&gt;&lt;/m:oMath&gt;&lt;w:r&gt;&lt;w:t&gt;injected&lt;/w:t&gt;&lt;/w:r&gt;'

describe('inline equation paste', () => {
  it('Docs paste ignores inline equation markup carried by pasted HTML', () => {
    const target = editor()
    target.view.pasteHTML(
      `<p>hi <span data-inline-math="1" mathml="${payload}" omml="${omml}">x</span></p>`,
    )
    expect(target.view.dom.querySelector('#pwn')).toBeNull()
    expect(target.view.dom.querySelector('img:not(.ProseMirror-separator)')).toBeNull()
    const attrs = inlineMath(target)
    expect(attrs?.mathml).toBe('')
    expect(attrs?.omml).toBe('')
  })

  it('Docs Markdown paste ignores inline equation markup carried by inline HTML', async () => {
    const target = editor()
    const html = await markdownPasteHtml(
      `# Title\n\nText <span data-inline-math="1" mathml="${payload}">x</span>\n`,
    )
    expect(html).toBeTruthy()
    target.view.pasteHTML(html!)
    expect(target.view.dom.querySelector('#pwn')).toBeNull()
    expect(target.view.dom.querySelector('img:not(.ProseMirror-separator)')).toBeNull()
  })

  it('Docs inline equations render their MathML from the OMML, not a stored markup string', () => {
    const target = editor()
    const node = inlineEquationNodeJson('x^2')
    target.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [{ ...node, attrs: { ...node.attrs, mathml: '<img id="pwn" src="x">' } }],
        },
      ],
    })
    const span = target.view.dom.querySelector('[data-inline-math]')
    expect(span?.querySelector('#pwn')).toBeNull()
    expect(span?.querySelector('math msup')).not.toBeNull()
  })

  it('Docs copy and paste within GladOffice keeps inline equations', () => {
    const source = editor()
    const node = inlineEquationNodeJson('x^2')
    source.commands.setContent({
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'a ' }, node] }],
    })
    const copy = () =>
      source.view.serializeForClipboard(source.state.doc.slice(0, source.state.doc.content.size))
        .dom.innerHTML
    const html = copy()
    expect(html).toContain('data-math-clip')
    // another document (an editor in another frame of the tab) pastes it
    const target = editor()
    target.view.pasteHTML(html)
    const pasted = inlineMath(target)
    expect(pasted?.omml).toBe(node.attrs?.omml)
    expect(pasted?.latex).toBe('x^2')
    expect(pasted?.clip ?? null).toBeNull()
    expect(target.view.dom.querySelector('[data-inline-math] math msup')).not.toBeNull()

    // a token that is not from the latest copy restores nothing
    copy()
    const stale = editor()
    stale.view.pasteHTML(html)
    expect(inlineMath(stale)?.omml).toBe('')
    const forged = editor()
    forged.view.pasteHTML(
      `<p><span data-inline-math="1" data-math-clip="${'0'.repeat(32)}" omml="${omml}">x</span></p>`,
    )
    expect(inlineMath(forged)?.omml).toBe('')
  })
})
