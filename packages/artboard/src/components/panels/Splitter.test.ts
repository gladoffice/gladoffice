// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A pane's resize handle (docs/spec/editors.md, Resizable panes).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { SIDE_PANEL } from './paneSize'
import Splitter from './Splitter.svelte'

afterEach(() => {
  localStorage.clear()
  document.body.replaceChildren()
})

const key = (handle: HTMLElement, k: string) => {
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
  flushSync()
}

it('End stops at the room the window leaves, and the handle says so', () => {
  render(Splitter, {
    props: { pane: SIDE_PANEL, kind: 'design', label: 'Resize', value: 300, max: 400 },
  })
  const handle = document.querySelector<HTMLElement>('[role="separator"]')!
  expect(handle.getAttribute('aria-valuemax')).toBe('400')
  key(handle, 'End')
  expect(handle.getAttribute('aria-valuenow')).toBe('400')
  expect(localStorage.getItem('gladoffice.artboard.panelWidth:design')).toBe('400')
})

it('a kept size larger than the room shows as the room, and is not overwritten', () => {
  localStorage.setItem('gladoffice.artboard.panelWidth:design', '560')
  render(Splitter, {
    props: { pane: SIDE_PANEL, kind: 'design', label: 'Resize', value: 0, max: 400 },
  })
  const handle = document.querySelector<HTMLElement>('[role="separator"]')!
  expect(handle.getAttribute('aria-valuenow')).toBe('400')
  expect(localStorage.getItem('gladoffice.artboard.panelWidth:design')).toBe('560')
})

it("a document that changes kind takes that kind's size, and keeps the old kind's", async () => {
  localStorage.setItem('gladoffice.artboard.panelWidth:app', '420')
  const view = render(Splitter, {
    props: { pane: SIDE_PANEL, kind: 'site', label: 'Resize', value: 0 },
  })
  const handle = document.querySelector<HTMLElement>('[role="separator"]')!
  expect(handle.getAttribute('aria-valuenow')).toBe('300')
  await view.rerender({ pane: SIDE_PANEL, kind: 'app', label: 'Resize', value: 0 })
  flushSync()
  expect(handle.getAttribute('aria-valuenow')).toBe('420')
  key(handle, 'ArrowRight')
  expect(localStorage.getItem('gladoffice.artboard.panelWidth:app')).toBe('436')
  expect(localStorage.getItem('gladoffice.artboard.panelWidth:site')).toBeNull()
})
