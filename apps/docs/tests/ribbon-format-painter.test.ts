// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { mountNativeRibbon } from './helpers/native-ribbon'

const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  setActiveSubEditor(null)
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
function setup() {
  vi.useFakeTimers()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  )
  const frames = new Map<number, FrameRequestCallback>()
  let sequence = 0
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++sequence, callback)
    return sequence
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [{ type: 'text', text: 'source', marks: [{ type: 'bold' }] }],
        },
        { type: 'docParagraph', content: [{ type: 'text', text: 'target' }] },
      ],
    },
    editorProps: {
      handleScrollToSelection: () => true,
      handleDOMEvents: { mousedown: () => true },
    },
  })
  disposers.push(() => editor.destroy())
  editor.commands.setTextSelection({ from: 1, to: 7 })
  editor.view.focus()
  vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 10, inside: 8 })
  const before = editor.getJSON()
  const ribbon = mountNativeRibbon(editor, 'en')
  const { container: host, render, dispose } = ribbon
  disposers.push(dispose)
  const button = () =>
    host.querySelector<HTMLButtonElement>(`[aria-label="${translate('en', 'ribbonPainterTip')}"]`)!
  return { editor, host, before, frames, render, dispose, button }
}

it.each(['Escape', 'unmount', 'sub-editor', 'read-only', 'destroy'] as const)(
  'Docs ribbon cancels a queued painter stroke after %s',
  (stop) => {
    const ui = setup()
    flushSync(() => ui.button().click())
    flushSync(() => {
      ui.editor.view.dom.dispatchEvent(new MouseEvent('mousedown', { clientX: 20, clientY: 30 }))
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: 20, clientY: 30 }))
    })
    const late = [...ui.frames.values()]
    if (stop === 'Escape')
      flushSync(() =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })),
      )
    if (stop === 'unmount') ui.dispose()
    if (stop === 'read-only') flushSync(() => ui.editor.setEditable(false))
    if (stop === 'destroy') flushSync(() => ui.editor.destroy())
    if (stop === 'sub-editor') {
      setActiveSubEditor(ui.editor)
      ui.render()
    }
    flushSync(() => {
      for (const callback of late) callback(0)
      vi.advanceTimersByTime(300)
    })
    expect(ui.editor.getJSON()).toEqual(ui.before)
    if (!ui.editor.isDestroyed)
      expect(ui.editor.view.dom.classList.contains('doc-painter-cursor')).toBe(false)
  },
)

it('Docs ribbon formatting shortcuts respect claimed keys, inputs and live body ownership', () => {
  const ui = setup()
  const chord = (code: string, claimed = false) => {
    const event = new KeyboardEvent('keydown', {
      code,
      ctrlKey: true,
      shiftKey: true,
      altKey: code === 'KeyV',
      bubbles: true,
      cancelable: true,
    })
    if (claimed) event.preventDefault()
    flushSync(() => window.dispatchEvent(event))
    return event
  }
  chord('KeyC', true)
  ui.editor.commands.setTextSelection(10)
  chord('KeyV')
  expect(ui.editor.getJSON()).toEqual(ui.before)
  ui.editor.commands.setTextSelection({ from: 1, to: 7 })
  expect(chord('KeyC').defaultPrevented).toBe(true)
  ui.editor.commands.setTextSelection(10)
  const input = ui.host.querySelector<HTMLInputElement>('input')!
  input.focus()
  expect(chord('KeyV').defaultPrevented).toBe(false)
  ui.editor.view.focus()
  setActiveSubEditor(ui.editor)
  chord('KeyV')
  expect(ui.editor.getJSON()).toEqual(ui.before)
  setActiveSubEditor(null)
  chord('KeyV')
  expect(
    ui.editor.state.doc.child(1).firstChild!.marks.some((mark) => mark.type.name === 'bold'),
  ).toBe(true)
})
