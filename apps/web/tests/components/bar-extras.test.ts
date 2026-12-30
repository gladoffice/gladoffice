// SPDX-License-Identifier: Apache-2.0
// The wheel over the top bar's tabs (docs/spec/shell.md, Tabs › The active tab stays in view).
import { afterEach, expect, it } from 'vitest'
import '../../src/bar-extras'

function strip(direction = 'ltr') {
  document.body.innerHTML = `<div class="tab-strip" style="direction: ${direction}"><button>A</button></div>`
  return document.querySelector<HTMLElement>('.tab-strip')!
}
const wheel = (tabs: HTMLElement, init: WheelEventInit) =>
  tabs.firstElementChild!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, ...init }))

afterEach(() => document.body.replaceChildren())

it('the wheel over the tabs scrolls a full strip, down towards the last tab', () => {
  const tabs = strip()
  wheel(tabs, { deltaY: 100 })
  expect(tabs.scrollLeft).toBe(100)
  // Firefox counts lines
  wheel(tabs, { deltaY: 3, deltaMode: 1 })
  expect(tabs.scrollLeft).toBe(148)
  wheel(tabs, { deltaY: -100 })
  expect(tabs.scrollLeft).toBe(48)
  const mirrored = strip('rtl')
  wheel(mirrored, { deltaY: 100 })
  expect(mirrored.scrollLeft).toBe(-100)
})

it("a sideways, shifted or zooming wheel over the tabs stays the browser's", () => {
  const tabs = strip()
  wheel(tabs, { deltaX: 10, deltaY: 2 })
  wheel(tabs, { deltaY: 100, shiftKey: true })
  wheel(tabs, { deltaY: 100, ctrlKey: true })
  expect(tabs.scrollLeft).toBe(0)
})
