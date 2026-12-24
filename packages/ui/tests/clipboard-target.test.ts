// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Canvas clipboard keys in Safari (docs/spec/editors/design-editing.md).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clipboardTarget } from '../src/clipboard-target'

let canvas: HTMLElement
let dispose: () => void

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML =
    '<div id="canvas" tabindex="-1"></div><input id="field"><div aria-modal="true"><button id="modal"></button></div>'
  canvas = document.getElementById('canvas')!
  dispose = clipboardTarget(canvas)
})
afterEach(() => {
  dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const target = () => canvas.querySelector('textarea')!
const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit, on: Element = document.body) => {
  const e = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init })
  on.dispatchEvent(e)
  return e
}
const ctrl = (k: string) => key('keydown', { key: k, ctrlKey: true }, document.activeElement!)

it('Ctrl+V on a non-editable focus moves the focus to the target until its paste', () => {
  canvas.focus()
  ctrl('v')
  expect(document.activeElement).toBe(target())
  target().dispatchEvent(new Event('paste', { bubbles: true }))
  expect(document.activeElement).toBe(target())
  vi.runAllTimers()
  expect(document.activeElement).toBe(canvas)
  // ⌘ on a Mac, and from the page itself (no focus)
  ;(document.activeElement as HTMLElement).blur()
  key('keydown', { key: 'v', metaKey: true })
  expect(document.activeElement).toBe(target())
  target().dispatchEvent(new Event('paste', { bubbles: true }))
  vi.runAllTimers()
  expect(document.activeElement).toBe(document.body)
})

it('Ctrl+C, X and V on a layout without Latin letters move the focus by the place of the key', () => {
  for (const [key, code] of [
    ['с', 'KeyC'],
    ['ч', 'KeyX'],
    ['м', 'KeyV'],
  ] as const) {
    canvas.focus()
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key, code, ctrlKey: true, bubbles: true }))
    expect(document.activeElement, code).toBe(target())
    vi.runAllTimers()
    target().blur()
  }
  // Dvorak's J is on the C place
  canvas.focus()
  canvas.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'j', code: 'KeyC', ctrlKey: true, bubbles: true }),
  )
  expect(document.activeElement).toBe(canvas)
})

it('a key on an editable or in a modal dialog keeps the focus', () => {
  for (const id of ['field', 'modal']) {
    const el = document.getElementById(id)!
    el.focus()
    ctrl('v')
    expect(document.activeElement).toBe(el)
  }
  canvas.focus()
  key('keydown', { key: 'v', ctrlKey: true, shiftKey: true }, canvas)
  key('keydown', { key: 'z', ctrlKey: true }, canvas)
  expect(document.activeElement).toBe(canvas)
})

it('a modal dialog that holds the canvas moves the focus to its target', () => {
  dispose()
  const modal = document.querySelector('[aria-modal="true"]')!
  const inner = document.createElement('div')
  inner.tabIndex = -1
  modal.append(inner)
  dispose = clipboardTarget(inner)
  inner.focus()
  ctrl('v')
  expect(document.activeElement).toBe(inner.querySelector('textarea'))
})

it('the target enables Copy and Cut without a selected range, as Safari asks', () => {
  for (const type of ['beforecopy', 'beforecut']) {
    const e = new Event(type, { bubbles: true, cancelable: true })
    target().dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
  }
})

it('a clipboard key another handler took keeps the focus', () => {
  canvas.addEventListener('keydown', (e) => e.preventDefault())
  canvas.focus()
  ctrl('v')
  expect(document.activeElement).toBe(canvas)
})

it('copy with selected text keeps the focus', () => {
  canvas.focus()
  // jsdom's Selection has no text
  vi.spyOn(document, 'getSelection').mockReturnValue({
    toString: () => 'Label',
  } as Selection)
  ctrl('c')
  expect(document.activeElement).toBe(canvas)
  // a paste needs no selection
  ctrl('v')
  expect(document.activeElement).toBe(target())
})

it('the focus comes back on keyup when no event came', () => {
  canvas.focus()
  ctrl('x')
  expect(document.activeElement).toBe(target())
  key('keyup', { key: 'x', ctrlKey: true }, target())
  expect(document.activeElement).toBe(canvas)
  expect(target().value).toBe('')
})
