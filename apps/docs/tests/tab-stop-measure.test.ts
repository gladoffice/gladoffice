// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-document-runtime.md, Long documents: which paragraphs the tab stops measure again.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { DOC_CSS_COMMITTED_EVENT } from '@gladoffice/docs-core/editor/shrink-view'

let editor: Editor
let app: HTMLElement
let measured: string[]

const typeInto = (text: string, typed = 'x') => {
  let at = 0
  editor.state.doc.forEach((node, offset) => {
    if (node.textContent.startsWith(text)) at = offset + 2
  })
  measured = []
  editor.view.dispatch(editor.state.tr.insertText(typed, at))
  return [...new Set(measured)]
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(20)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
  const box = new DOMRect(0, 0, 600, 20)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(box)
  // jsdom gives a range no boxes
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  app = document.body.appendChild(document.createElement('div'))
  app.className = 'app'
  editor = new Editor({
    element: app.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: ['One\t1', 'Plain', 'Two\t2', 'Three\t3'].map((text) => ({
        type: 'docParagraph',
        content: [{ type: 'text', text }],
      })),
    },
  })
  const { view } = editor
  vi.spyOn(view, 'coordsAtPos').mockImplementation((pos) => {
    measured.push(view.state.doc.resolve(pos).parent.textContent)
    return { left: 10, right: 10, top: 0, bottom: 20 }
  })
  typeInto('P')
  typeInto('P')
})

afterEach(() => {
  editor.destroy()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('tab stops', () => {
  it('typing measures the tabs of the edited paragraph only', () => {
    expect(typeInto('P')).toEqual([])
    expect(typeInto('Two')).toEqual(['Txwo\t2'])
  })

  it('a paragraph below the edit keeps its tabs where they were', () => {
    typeInto('P')
    const tabs = [...editor.view.dom.querySelectorAll('.doc-tab')]
    expect(tabs.map((tab) => tab.parentElement?.textContent)).toEqual([
      'One\t1',
      'Two\t2',
      'Three\t3',
    ])
  })

  it('new styles, another markup view and another list number measure them again', () => {
    document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT))
    expect(typeInto('P')).toEqual(['One\t1', 'Two\t2', 'Three\t3'])
    typeInto('P')
    app.classList.add('rev-display-none')
    expect(typeInto('P')).toEqual(['One\t1', 'Two\t2', 'Three\t3'])
    typeInto('P')
    const at = editor.state.doc.child(0).nodeSize + editor.state.doc.child(1).nodeSize
    ;(editor.view.nodeDOM(at) as HTMLElement).setAttribute('data-number', '10.')
    expect(typeInto('P')).toContain('Two\t2')
  })
})
