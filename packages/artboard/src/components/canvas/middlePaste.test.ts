// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Canvas navigation: a middle-button drag pans and never pastes (docs/spec/editors.md).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { guardMiddlePaste, MIDDLE_PASTE_MS } from './middlePaste'

let canvas: HTMLElement
let editable: HTMLElement
let dispose: () => void
const pasted = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  canvas = document.createElement('div')
  editable = document.createElement('div')
  editable.setAttribute('contenteditable', 'true')
  canvas.append(editable)
  document.body.append(canvas)
  dispose = guardMiddlePaste(canvas)
  document.addEventListener('paste', pasted)
  pasted.mockClear()
})
afterEach(() => {
  dispose()
  document.removeEventListener('paste', pasted)
  canvas.remove()
  vi.useRealTimers()
})

const mouse = (target: EventTarget, type: string, button = 1) => {
  const e = new MouseEvent(type, { button, bubbles: true, cancelable: true })
  target.dispatchEvent(e)
  return e
}
const paste = (target: EventTarget = document.body) => {
  const e = new Event('paste', { bubbles: true, cancelable: true })
  target.dispatchEvent(e)
  return e
}

it('a paste while the middle button is down is cancelled', () => {
  expect(mouse(canvas, 'pointerdown').defaultPrevented).toBe(true)
  expect(paste().defaultPrevented).toBe(true)
  expect(pasted).not.toHaveBeenCalled()
})

it('a paste just after a middle release is cancelled', () => {
  mouse(canvas, 'pointerdown')
  expect(mouse(window, 'mouseup').defaultPrevented).toBe(true)
  vi.advanceTimersByTime(MIDDLE_PASTE_MS - 100)
  expect(mouse(canvas, 'auxclick').defaultPrevented).toBe(true)
  expect(paste().defaultPrevented).toBe(true)
  expect(pasted).not.toHaveBeenCalled()
})

it('a paste after the window is not cancelled', () => {
  mouse(canvas, 'pointerdown')
  mouse(window, 'pointerup')
  vi.advanceTimersByTime(MIDDLE_PASTE_MS + 1)
  expect(paste().defaultPrevented).toBe(false)
  expect(pasted).toHaveBeenCalledOnce()
})

it('a keyboard paste right after a middle release is not cancelled', () => {
  mouse(canvas, 'pointerdown')
  mouse(window, 'pointerup')
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV', key: 'v', ctrlKey: true }))
  expect(paste().defaultPrevented).toBe(false)
  expect(pasted).toHaveBeenCalledOnce()
})

it('a middle press inside an editable is not guarded', () => {
  expect(mouse(editable, 'pointerdown').defaultPrevented).toBe(false)
  mouse(window, 'pointerup')
  expect(paste(editable).defaultPrevented).toBe(false)
  expect(pasted).toHaveBeenCalledOnce()
})

it('a left press does not guard', () => {
  mouse(canvas, 'pointerdown', 0)
  expect(paste().defaultPrevented).toBe(false)
})
