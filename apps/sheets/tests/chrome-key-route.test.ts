// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { isChromeShortcut } from '../src/renderer/chrome-key-route'

afterEach(() => document.body.replaceChildren())

const chord = (target: EventTarget, key = 'b') => ({
  key,
  ctrlKey: false,
  metaKey: true,
  defaultPrevented: false,
  isComposing: false,
  target,
})

it('a chord on a ribbon tab, or with nothing focused after a press in Safari, goes to the grid', () => {
  document.body.innerHTML =
    '<div class="excel-header"><button>Insert</button><input aria-label="Font size"></div>'
  expect(isChromeShortcut(chord(document.querySelector('button')!))).toBe(true)
  // Safari focuses no button on a click: the key arrives at the body
  expect(isChromeShortcut(chord(document.body))).toBe(true)
  expect(isChromeShortcut(chord(document.querySelector('input')!))).toBe(false)
  expect(isChromeShortcut({ ...chord(document.body), metaKey: false })).toBe(false)
  expect(isChromeShortcut(chord(document.body, 'Meta'))).toBe(false)
})
