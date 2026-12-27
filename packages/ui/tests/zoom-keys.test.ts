// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The zoom keys shared by Music, the image editor and SVG (docs/spec/editors.md, Zoom keys).
import { afterEach, describe, expect, it } from 'vitest'
import { editorZoomKey, zoomKey } from '../src/zoom-keys'

const press = (key: string, code: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent('keydown', { key, code, cancelable: true, bubbles: true, ...init })

/** the zoom key `listen` reads when `event` reaches it from `target` */
function readAt(target: EventTarget, event: KeyboardEvent, listen = zoomKey) {
  let seen: string | undefined = 'none'
  const read = (e: Event) => (seen = listen(e as KeyboardEvent))
  window.addEventListener('keydown', read, true)
  target.dispatchEvent(event)
  window.removeEventListener('keydown', read, true)
  return seen
}

afterEach(() => document.body.replaceChildren())

describe('zoom keys', () => {
  it('zoom keys: Ctrl+=, Ctrl+−, Ctrl+0, Ctrl+Alt+0 and Ctrl+Alt+1 by key or key code', () => {
    const ctrl = { ctrlKey: true }
    expect(zoomKey(press('=', 'Equal', ctrl))).toBe('in')
    expect(zoomKey(press('+', 'Equal', { ctrlKey: true, shiftKey: true }))).toBe('in')
    expect(zoomKey(press('+', 'NumpadAdd', ctrl))).toBe('in')
    expect(zoomKey(press('=', 'Equal', { metaKey: true }))).toBe('in')
    expect(zoomKey(press('-', 'Minus', ctrl))).toBe('out')
    expect(zoomKey(press('-', 'NumpadSubtract', ctrl))).toBe('out')
    expect(zoomKey(press('0', 'Digit0', ctrl))).toBe('fit')
    expect(zoomKey(press('0', 'Numpad0', ctrl))).toBe('fit')
    expect(zoomKey(press('0', 'Digit0', { ctrlKey: true, altKey: true }))).toBe('fitWidth')
    expect(zoomKey(press('1', 'Digit1', { ctrlKey: true, altKey: true }))).toBe('actual')
    expect(zoomKey(press('1', 'Digit1', { metaKey: true, altKey: true }))).toBe('actual')
    // another layout's characters on the same keys (AZERTY: à is 0, & is 1, ) is −; a
    // German keyboard's + has a key of its own)
    expect(zoomKey(press('à', 'Digit0', ctrl))).toBe('fit')
    expect(zoomKey(press('&', 'Digit1', { ctrlKey: true, altKey: true }))).toBe('actual')
    expect(zoomKey(press(')', 'Minus', ctrl))).toBe('out')
    expect(zoomKey(press('+', 'BracketRight', ctrl))).toBe('in')
    // Ctrl+1 alone and the keys without Ctrl/⌘ are not zoom keys
    expect(zoomKey(press('1', 'Digit1', ctrl))).toBeUndefined()
    for (const [key, code] of [
      ['+', 'Equal'],
      ['=', 'Equal'],
      ['-', 'Minus'],
      ['0', 'Digit0'],
    ] as const)
      expect(zoomKey(press(key, code))).toBeUndefined()
  })

  it('zoom keys: a field keeps them, a button does not', () => {
    for (const field of [
      Object.assign(document.createElement('input'), { type: 'text' }),
      Object.assign(document.createElement('input'), { type: 'number' }),
      Object.assign(document.createElement('input'), { type: 'range' }),
      document.createElement('textarea'),
      document.createElement('select'),
    ]) {
      document.body.append(field)
      expect(readAt(field, press('=', 'Equal', { ctrlKey: true }))).toBeUndefined()
    }
    const editable = document.body.appendChild(document.createElement('div'))
    editable.setAttribute('contenteditable', 'true')
    expect(readAt(editable, press('=', 'Equal', { ctrlKey: true }))).toBeUndefined()
    const button = document.body.appendChild(document.createElement('button'))
    expect(readAt(button, press('-', 'Minus', { ctrlKey: true }))).toBe('out')
  })

  it("editor zoom keys: inside the editor or on the page's body, not another part of the page, a hidden editor or a modal dialog", () => {
    const root = document.body.appendChild(document.createElement('div'))
    const inside = root.appendChild(document.createElement('button'))
    const outside = document.body.appendChild(document.createElement('button'))
    const listen = (e: KeyboardEvent) => editorZoomKey(e, root)
    const ctrlEqual = () => press('=', 'Equal', { ctrlKey: true })
    expect(readAt(inside, ctrlEqual(), listen)).toBe('in')
    expect(readAt(document.body, ctrlEqual(), listen)).toBe('in')
    expect(readAt(outside, ctrlEqual(), listen)).toBeUndefined()
    const dialog = root.appendChild(document.createElement('div'))
    dialog.setAttribute('aria-modal', 'true')
    const inDialog = dialog.appendChild(document.createElement('button'))
    expect(readAt(inDialog, ctrlEqual(), listen)).toBeUndefined()
    // an editor in a tab behind another
    Object.defineProperty(root, 'checkVisibility', { value: () => false })
    expect(readAt(inside, ctrlEqual(), listen)).toBeUndefined()
    // no editor
    expect(editorZoomKey(ctrlEqual(), null)).toBeUndefined()
  })
})

it('Composition leaves zoom unchanged', () => {
  expect(zoomKey(press('Process', 'Equal', { ctrlKey: true, isComposing: true }))).toBeUndefined()
  expect(zoomKey(press('0', 'Digit0', { metaKey: true, keyCode: 229 }))).toBeUndefined()
})
