// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { pasteFromClipboard, pastePayload } from '@gladoffice/docs-core/editor/paste-actions'
import { applySpellingSuggestion } from '@gladoffice/docs-core/editor/spell-replace'

const editors: Editor[] = []
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy())
  vi.useRealTimers()
  vi.restoreAllMocks()
})
function makeEditor() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'mispelled word' }] }],
    },
  })
  editors.push(editor)
  return editor
}
it('context paste rejects a caller invalidated while clipboard permission is pending', async () => {
  const editor = makeEditor()
  let allowed = true
  let resolve!: (items: ClipboardItem[]) => void
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      read: () =>
        new Promise<ClipboardItem[]>((done) => {
          resolve = done
        }),
    },
  })
  const paste = pasteFromClipboard(editor, undefined, () => allowed)
  allowed = false
  resolve([
    {
      types: ['text/plain'],
      getType: async () => ({ text: async () => 'replacement' }),
    } as unknown as ClipboardItem,
  ])
  expect(await paste).toBe(false)
  expect(editor.state.doc.textContent).toBe('mispelled word')
})
it('context bitmap paste checks the caller after FileReader completion', () => {
  const editor = makeEditor()
  const readers: { onload: (() => void) | null; result: string; readAsDataURL: () => void }[] = []
  vi.stubGlobal(
    'FileReader',
    class {
      onload: (() => void) | null = null
      result = 'data:image/png;base64,AAAA'
      constructor() {
        readers.push(this)
      }
      readAsDataURL() {}
    },
  )
  let allowed = true
  const image = vi.fn()
  vi.stubGlobal(
    'Image',
    class {
      constructor() {
        image()
      }
    },
  )
  try {
    expect(
      pastePayload(
        editor,
        { html: '', text: '', image: new Blob(['png'], { type: 'image/png' }) },
        undefined,
        () => allowed,
      ),
    ).toBe(true)
    allowed = false
    readers[0].onload?.()
    expect(image).not.toHaveBeenCalled()
    expect(editor.state.doc.textContent).toBe('mispelled word')
  } finally {
    vi.unstubAllGlobals()
  }
})
it('context spelling fallback checks the caller after the Blink grace period', async () => {
  vi.useFakeTimers()
  const editor = makeEditor()
  let allowed = true
  applySpellingSuggestion(
    editor,
    3,
    'mispelled',
    'misspelled',
    async () => {},
    () => allowed,
  )
  await Promise.resolve()
  await Promise.resolve()
  allowed = false
  await vi.advanceTimersByTimeAsync(200)
  expect(editor.state.doc.textContent).toBe('mispelled word')
})
it('context spelling rejects a caller before direct fallback', () => {
  const editor = makeEditor()
  applySpellingSuggestion(editor, 3, 'mispelled', 'misspelled', undefined, () => false)
  expect(editor.state.doc.textContent).toBe('mispelled word')
})
