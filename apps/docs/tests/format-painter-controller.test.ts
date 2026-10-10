// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createCommandRegistry } from '@gladoffice/docs-core/commands'
import { createFormatPainter, formatPainterCommands } from '../src/renderer/format-painter'

vi.mock('react', () => {
  throw new Error('Format Painter control must not load React')
})
const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
function setup() {
  vi.useFakeTimers()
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
          attrs: { lineSpacing: 2 },
          content: [{ type: 'text', text: 'source', marks: [{ type: 'bold' }] }],
        },
        { type: 'docParagraph', content: [{ type: 'text', text: 'target word' }] },
        { type: 'docParagraph', content: [{ type: 'text', text: 'last word' }] },
      ],
    },
    editorProps: {
      handleScrollToSelection: () => true,
      // Browser tests cover native selection and geometry; this fixture supplies both explicitly.
      handleDOMEvents: { mousedown: () => true },
    },
  })
  disposers.push(() => editor.destroy())
  editor.commands.setTextSelection({ from: 1, to: 7 })
  editor.view.focus()
  const before = editor.getJSON()
  const changed = vi.fn()
  let allowed = true
  const painter = createFormatPainter({
    editor,
    source: () => ({}),
    canEdit: () => allowed,
    changed,
  })
  disposers.push(() => painter.dispose())
  const hit = vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 10, inside: 8 })
  const flush = () => {
    const pending = [...frames.values()]
    frames.clear()
    for (const callback of pending) callback(0)
  }
  const press = () =>
    editor.view.dom.dispatchEvent(
      new MouseEvent('mousedown', {
        bubbles: true,
        clientX: 20,
        clientY: 30,
      }),
    )
  const release = (x = 20) =>
    window.dispatchEvent(
      new MouseEvent('mouseup', {
        bubbles: true,
        clientX: x,
        clientY: 30,
      }),
    )
  const escape = () =>
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    )
  const bold = (index: number) =>
    editor.state.doc.child(index).firstChild!.marks.some((mark) => mark.type.name === 'bold')
  return {
    editor,
    before,
    painter,
    changed,
    frames,
    flush,
    press,
    release,
    escape,
    bold,
    hit,
    stopTarget() {
      allowed = false
      painter.refresh()
    },
  }
}

it('Docs Format Painter paints the clicked word once even if the old selection is unchanged', () => {
  const ui = setup()
  ui.painter.click()
  expect(ui.painter.state()).toEqual({ locked: false })
  expect(ui.editor.view.dom.classList.contains('doc-painter-cursor')).toBe(true)
  ui.press()
  ui.release()
  ui.flush()
  expect(ui.bold(1)).toBe(true)
  expect(ui.editor.state.doc.child(1).textContent).toBe('target word')
  expect(ui.painter.state()).toBeNull()
  expect(ui.editor.view.dom.classList.contains('doc-painter-cursor')).toBe(false)
  expect(ui.editor.commands.undo()).toBe(true)
  expect(ui.editor.getJSON()).toEqual(ui.before)
})

it('Docs Format Painter double-click locks repeated strokes with independent undo', () => {
  const ui = setup()
  ui.painter.click()
  ui.painter.click()
  ui.painter.doubleClick()
  expect(ui.painter.state()).toEqual({ locked: true })
  ui.press()
  ui.release()
  ui.flush()
  expect(ui.bold(1)).toBe(true)
  const first = ui.editor.getJSON()
  ui.hit.mockReturnValue({ pos: 23, inside: 21 })
  ui.press()
  ui.release()
  ui.flush()
  expect(ui.bold(2)).toBe(true)
  expect(ui.painter.state()).toEqual({ locked: true })
  expect(ui.editor.commands.undo()).toBe(true)
  expect(ui.editor.getJSON()).toEqual(first)
  expect(ui.editor.commands.undo()).toBe(true)
  expect(ui.editor.getJSON()).toEqual(ui.before)
  vi.advanceTimersByTime(300)
  expect(ui.editor.getJSON()).toEqual(ui.before)
  expect(ui.editor.commands.undo()).toBe(false)
  ui.escape()
  expect(ui.painter.state()).toBeNull()
})

it('Docs Format Painter double-click while armed cancels the brush', () => {
  const ui = setup()
  ui.painter.click()
  ui.painter.click()
  ui.painter.click()
  ui.painter.doubleClick()
  expect(ui.painter.state()).toBeNull()
  expect(ui.editor.getJSON()).toEqual(ui.before)
})

it('Docs Format Painter waits for keyboard selection to settle and ignores the pickup range', () => {
  const ui = setup()
  ui.painter.click()
  ui.editor.commands.setTextSelection({ from: 1, to: 7 })
  vi.advanceTimersByTime(180)
  expect(ui.painter.state()).not.toBeNull()
  ui.editor.commands.setTextSelection({ from: 9, to: 15 })
  vi.advanceTimersByTime(179)
  expect(ui.bold(1)).toBe(false)
  vi.advanceTimersByTime(1)
  expect(ui.bold(1)).toBe(true)
  expect(ui.painter.state()).toBeNull()
})

it('Docs Format Painter uses a changed drag selection and ignores a drag without one', () => {
  const ui = setup()
  ui.painter.click()
  ui.press()
  ui.release(30)
  ui.flush()
  expect(ui.editor.getJSON()).toEqual(ui.before)
  expect(ui.painter.state()).not.toBeNull()
  ui.press()
  ui.editor.commands.setTextSelection({ from: 9, to: 20 })
  ui.release(40)
  ui.flush()
  expect(ui.editor.state.doc.child(1).content.childCount).toBe(1)
  expect(ui.bold(1)).toBe(true)
})

for (const pending of ['mouse', 'keyboard'] as const) {
  it.each(['escape', 'read-only', 'destroy', 'dispose', 'target', 'toggle'] as const)(
    `Docs Format Painter cancels a pending ${pending} stroke on %s`,
    (stop) => {
      const ui = setup()
      const dom = ui.editor.view.dom
      ui.painter.click()
      if (pending === 'mouse') {
        ui.press()
        ui.release()
      } else ui.editor.commands.setTextSelection({ from: 9, to: 15 })
      const late = [...ui.frames.values()]
      if (stop === 'escape') ui.escape()
      if (stop === 'read-only') ui.editor.setEditable(false)
      if (stop === 'destroy') ui.editor.destroy()
      if (stop === 'dispose') ui.painter.dispose()
      if (stop === 'target') ui.stopTarget()
      if (stop === 'toggle') ui.painter.click()
      expect(ui.painter.state()).toBeNull()
      expect(dom.classList.contains('doc-painter-cursor')).toBe(false)
      // A queued browser callback may already have been delivered when canceled.
      expect(() => {
        for (const callback of late) callback(0)
      }).not.toThrow()
      vi.advanceTimersByTime(500)
      if (!ui.editor.isDestroyed) expect(ui.editor.getJSON()).toEqual(ui.before)
    },
  )
}

it('Docs Format Painter leaves claimed Escape and composition keys to their owner', () => {
  const ui = setup()
  ui.painter.click()
  const claimed = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
  claimed.preventDefault()
  window.dispatchEvent(claimed)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', isComposing: true }))
  expect(ui.painter.state()).not.toBeNull()
  ui.escape()
  expect(ui.painter.state()).toBeNull()
})

it('Docs Format Painter cancels on native Escape in the document before ProseMirror claims it', () => {
  const ui = setup()
  ui.painter.click()
  ui.editor.view.dom.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
      bubbles: true,
      cancelable: true,
    }),
  )
  expect(ui.painter.state()).toBeNull()
  expect(ui.editor.getJSON()).toEqual(ui.before)
})

it('Docs Format Painter ignores a mouse stroke queued before another document edit', () => {
  const ui = setup()
  ui.painter.click()
  ui.press()
  ui.release()
  const late = [...ui.frames.values()]
  ui.editor.commands.insertContent('changed')
  const edited = ui.editor.getJSON()
  for (const callback of late) callback(0)
  vi.advanceTimersByTime(300)
  expect(ui.editor.getJSON()).toEqual(edited)
  expect(ui.painter.state()).toEqual({ locked: false })
})

it.each([true, false])(
  'Docs format commands own only the matching platform keys (Mac: %s)',
  async (isMac) => {
    const ui = setup()
    const commands = createCommandRegistry(formatPainterCommands(ui.painter, isMac))
    const key = (code: string, altKey = false) =>
      new KeyboardEvent('keydown', {
        code,
        shiftKey: true,
        metaKey: isMac,
        ctrlKey: !isMac,
        altKey,
        cancelable: true,
      })
    const copy = key('KeyC')
    await expect(commands.dispatchShortcut(copy, { inEditor: true })).resolves.toBe(true)
    expect(copy.defaultPrevented).toBe(true)
    expect(ui.painter.state()).toBeNull()
    ui.editor.commands.setTextSelection(10)
    const outside = key('KeyV', !isMac)
    await expect(commands.dispatchShortcut(outside, { inEditor: false })).resolves.toBe(false)
    expect(outside.defaultPrevented).toBe(false)
    const claimed = key('KeyV', !isMac)
    claimed.preventDefault()
    await expect(commands.dispatchShortcut(claimed, { inEditor: true })).resolves.toBe(false)
    const wrong = key('KeyV', isMac)
    await expect(commands.dispatchShortcut(wrong, { inEditor: true })).resolves.toBe(false)
    const paste = key('KeyV', !isMac)
    await expect(commands.dispatchShortcut(paste, { inEditor: true })).resolves.toBe(true)
    expect(paste.defaultPrevented).toBe(true)
    expect(ui.bold(1)).toBe(true)
    expect(ui.editor.state.selection.from).toBe(10)
    expect(ui.editor.commands.undo()).toBe(true)
    expect(ui.editor.getJSON()).toEqual(ui.before)
  },
)

it('Docs format commands reject a changed target and release all controller listeners', async () => {
  const ui = setup()
  const commands = createCommandRegistry(formatPainterCommands(ui.painter, false))
  expect(await commands.execute('copy-format')).toBe(true)
  ui.editor.commands.setTextSelection(10)
  ui.stopTarget()
  expect(await commands.execute('paste-format')).toBe(false)
  expect(ui.editor.getJSON()).toEqual(ui.before)
  const off = vi.spyOn(ui.editor, 'off')
  const remove = vi.spyOn(window, 'removeEventListener')
  ui.painter.dispose()
  for (const event of ['selectionUpdate', 'transaction', 'update', 'destroy'])
    expect(off.mock.calls.some(([name]) => name === event)).toBe(true)
  for (const event of ['mouseup', 'keydown'])
    expect(remove.mock.calls.some(([name]) => name === event)).toBe(true)
})
