// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { installFocusGuard } from '@gladoffice/web/src/focus-guard'
import { focusDocumentStart } from '../src/renderer/document-initial-focus'

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose()
  vi.restoreAllMocks()
})
function setup() {
  const host = document.body.appendChild(document.createElement('div'))
  const editor = new Editor({
    element: host,
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', content: [{ type: 'text', text: 'First' }] },
        { type: 'docParagraph', content: [{ type: 'text', text: 'Second' }] },
      ],
    },
  })
  editor.commands.setTextSelection(9)
  let visible = true
  Object.defineProperty(editor.view.dom, 'offsetParent', {
    configurable: true,
    get: () => (visible ? document.body : null),
  })
  const frames = new Map<number, FrameRequestCallback>()
  let sequence = 0
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    const id = ++sequence
    frames.set(id, callback)
    return id
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id)
  })
  cleanup.push(() => {
    editor.destroy()
    host.remove()
  })
  return {
    editor,
    frames,
    hide: () => {
      visible = false
    },
    show: () => {
      visible = true
    },
    frame: () => {
      const queued = [...frames.values()]
      frames.clear()
      for (const callback of queued) callback(performance.now())
    },
  }
}
it('Docs initial focus preserves selection when the shell rejects focus', () => {
  const { editor } = setup()
  const guard = installFocusGuard(window, () => false)
  cleanup.push(guard.uninstall)
  const cancel = focusDocumentStart(editor)
  expect(editor.state.selection.from).toBe(9)
  expect(document.activeElement).not.toBe(editor.view.dom)
  cancel()
})
it('Docs initial focus yields permanently to a user pointer selection', () => {
  const { editor, frames, hide, show, frame } = setup()
  hide()
  focusDocumentStart(editor)
  expect(frames.size).toBeGreaterThan(0)
  editor.view.dom.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  editor.commands.setTextSelection(10)
  show()
  frame()
  expect(editor.state.selection.from).toBe(10)
  expect(frames.size).toBe(0)
})
it('Docs initial focus cancels its animation frame when the editor is destroyed', () => {
  const { editor, frames, hide } = setup()
  hide()
  focusDocumentStart(editor)
  editor.destroy()
  expect(frames.size).toBe(0)
})
it('Docs initial focus moves to the beginning only after acquiring focus', () => {
  const { editor, frames } = setup()
  focusDocumentStart(editor)
  expect(document.activeElement).toBe(editor.view.dom)
  expect(editor.state.selection.from).toBe(1)
  expect(frames.size).toBe(0)
})

it('Docs initial focus does not adopt a retained caret in an inactive frame', () => {
  const { editor } = setup()
  editor.view.dom.focus()
  vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  const guard = installFocusGuard(window, () => false)
  cleanup.push(guard.uninstall)
  const cancel = focusDocumentStart(editor)
  expect(document.activeElement).toBe(editor.view.dom)
  expect(editor.state.selection.from).toBe(9)
  cancel()
})
