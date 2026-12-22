// SPDX-License-Identifier: Apache-2.0
// ⌘→ and ⌘← on a Mac stay in their line (docs/spec/editors/document.md, Commands).
import { afterEach, expect, it, vi } from 'vitest'

// a Mac before any module reads the platform (ProseMirror's key handling and IS_MAC)
vi.hoisted(() =>
  Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true }),
)

// the setup file loaded @gladoffice/i18n before: load it again on the Mac
vi.resetModules()
const { Editor } = await import('@tiptap/core')
const { NodeSelection } = await import('@tiptap/pm/state')
const { editorExtensions } = await import('../src/editor/extensions')

const editors: InstanceType<typeof Editor>[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  document.body.replaceChildren()
})

// ProseMirror measures the text to tell its direction; jsdom has no boxes
const box = { left: 0, right: 0, top: 0, bottom: 1, width: 0, height: 1 }
Range.prototype.getClientRects ??= () => [box] as unknown as DOMRectList

const picture = { type: 'docProtected', attrs: { blockType: 'image' } }
const text = { type: 'docParagraph', content: [{ type: 'text', text: 'abc' }] }

function press(content: object[], caret: number, key: string, metaKey: boolean) {
  const element = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({
    element,
    extensions: editorExtensions,
    content: { type: 'doc', content },
  })
  editors.push(editor)
  editor.commands.setTextSelection(caret)
  editor.view.dom.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      code: key,
      keyCode: key === 'ArrowRight' ? 39 : 37,
      metaKey,
      bubbles: true,
      cancelable: true,
    }),
  )
  return editor.state.selection
}

it.each([
  ['ArrowRight', [text, picture], 4],
  ['ArrowLeft', [picture, text], 2],
] as const)('⌘ %s at the edge of a line leaves the picture beyond it alone', (key, content, at) => {
  // selected, the picture would be replaced by the next letter typed
  const selection = press([...content], at, key, true)
  expect(selection).not.toBeInstanceOf(NodeSelection)
  expect(selection.from).toBe(at)
  // the arrow alone does go on to it
  expect(press([...content], at, key, false)).toBeInstanceOf(NodeSelection)
})
