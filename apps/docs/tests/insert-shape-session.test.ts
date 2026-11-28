// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { startShapeDrawMode } from '@gladoffice/docs-core/editor/shape-draw'
import { insertShapeAt } from '../src/renderer/insert-actions'
const editors: Editor[] = []
afterEach(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  for (const editor of editors.splice(0)) editor.destroy()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function fixture() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: '<p>Draw target</p>',
  })
  editors.push(editor)
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue(null)
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
    frames.push(frame)
    return frames.length
  })
  const click = () => {
    editor.view.dom.dispatchEvent(
      new MouseEvent('mousedown', { button: 0, clientX: 50, clientY: 50, bubbles: true }),
    )
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 50, clientY: 50, bubbles: true }))
  }
  return { editor, frames, click }
}
it('Docs shape drawing rejects a stale owner before insertion', () => {
  const { editor, click } = fixture()
  let current = true
  const insert = vi.fn(() => null)
  startShapeDrawMode(editor, 'rect', insert, { isCurrent: () => current })
  current = false
  click()
  expect(insert).not.toHaveBeenCalled()
})
it('Docs shape drawing cancels listeners and delayed placement after disposal', () => {
  const { editor, frames, click } = fixture()
  const dom = editor.view.dom
  const inserted = vi.fn()
  const cancel = startShapeDrawMode(editor, 'rect', (opts) => insertShapeAt(editor, 'rect', opts), {
    onInserted: inserted,
  })
  click()
  expect(frames.length).toBeGreaterThan(0)
  cancel()
  editor.destroy()
  expect(() => {
    while (frames.length) frames.shift()!(0)
  }).not.toThrow()
  expect(inserted).not.toHaveBeenCalled()
  expect(dom.classList.contains('doc-shape-drawing')).toBe(false)
})
it('Docs disposing an older shape mode leaves a newer mode cancellable', () => {
  const { editor } = fixture()
  const old = startShapeDrawMode(editor, 'rect', () => null)
  startShapeDrawMode(editor, 'ellipse', () => null)
  old()
  expect(editor.view.dom.classList.contains('doc-shape-drawing')).toBe(true)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(editor.view.dom.classList.contains('doc-shape-drawing')).toBe(false)
})

it('previews a Shift-constrained drag and inserts the final mouseup size', () => {
  const { editor } = fixture()
  const insert = vi.fn(() => null)
  startShapeDrawMode(editor, 'rect', insert)
  editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { clientX: 10, clientY: 20 }))
  window.dispatchEvent(new MouseEvent('mousemove', { clientX: 13, clientY: 20 }))
  expect(document.querySelector('[style*="9999"]')).toBeNull()
  window.dispatchEvent(new MouseEvent('mousemove', { clientX: 50, clientY: 30 }))
  const ghost = document.querySelector<HTMLElement>('[style*="9999"]')!
  expect(ghost.style.height).toBe('10px')
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))
  expect(ghost.style.height).toBe('40px')
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Shift' }))
  expect(ghost.style.height).toBe('10px')
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: 50, clientY: 40 }))
  expect(ghost.isConnected).toBe(false)
  expect(insert).toHaveBeenCalledExactlyOnceWith({
    widthEmu: 381000,
    heightEmu: 190500,
    atPos: undefined,
  })
})
