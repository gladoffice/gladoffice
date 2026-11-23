// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The view tools before a zoom group's Zoom out (docs/spec/editors.md, View tools).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import ViewTools from '../src/svelte/ViewTools.svelte'
import { LONG_PRESS_MS } from '../src/press-menu'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (vi.isFakeTimers()) vi.runOnlyPendingTimers()
  vi.useRealTimers()
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

function setup(tool: 'hand' | 'zoom' | null = null, zoomOut = false) {
  const calls: string[] = []
  host = mount(ViewTools, {
    target: document.body,
    props: {
      tool,
      zoomOut,
      labels: { hand: 'Hand', zoom: 'Zoom', zoomIn: 'Zoom in', zoomOut: 'Zoom out' },
      titles: { hand: 'Hand (H)', zoom: 'Zoom (Z)' },
      onHand: () => calls.push('hand'),
      onZoom: () => calls.push('zoom'),
      onZoomMode: (out: boolean) => calls.push(out ? 'mode:out' : 'mode:in'),
    },
  })
  flushSync()
  const $ = (s: string) => document.querySelector<HTMLElement>(s)
  return { calls, $ }
}

const pointer = (type: string, target: Element) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, isPrimary: true }),
  )

it('the view tools show Hand and Zoom, the current one pressed, and a click chooses it', () => {
  const { calls, $ } = setup('zoom')
  const hand = $('[data-view-tool="hand"]')!
  const zoom = $('[data-view-tool="zoom"]')!
  expect(hand.getAttribute('aria-pressed')).toBe('false')
  expect(zoom.getAttribute('aria-pressed')).toBe('true')
  expect(hand.title).toBe('Hand (H)')
  expect(zoom.title).toBe('Zoom (Z)')
  hand.click()
  zoom.click()
  expect(calls).toEqual(['hand', 'zoom'])
})

it('a long press on Zoom opens its menu and a release on Zoom out sets the mode', () => {
  vi.useFakeTimers()
  const { calls, $ } = setup()
  const zoom = $('[data-view-tool="zoom"]')!
  pointer('pointerdown', zoom)
  vi.advanceTimersByTime(LONG_PRESS_MS)
  flushSync()
  expect($('[data-view-zoom-menu]')).not.toBeNull()
  expect(zoom.getAttribute('aria-expanded')).toBe('true')
  pointer('pointerup', $('[data-view-zoom-mode="out"]')!)
  flushSync()
  expect(calls).toEqual(['mode:out', 'zoom'])
  expect($('[data-view-zoom-menu]')).toBeNull()
  // a short press chooses the Zoom tool without the menu
  pointer('pointerdown', zoom)
  pointer('pointerup', zoom)
  vi.advanceTimersByTime(LONG_PRESS_MS)
  flushSync()
  expect(calls).toEqual(['mode:out', 'zoom', 'zoom'])
  expect($('[data-view-zoom-menu]')).toBeNull()
})

it('in the Zoom out mode the button shows the zoom-out icon', () => {
  const { $ } = setup('zoom', true)
  // no vertical bar of the plus
  expect($('[data-view-tool="zoom"]')!.querySelectorAll('line')).toHaveLength(2)
})

it('the zoom menu moves with the arrow keys and Escape closes it and focuses Zoom', async () => {
  const { $ } = setup()
  const zoom = $('[data-view-tool="zoom"]')!
  zoom.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  await vi.waitFor(() => expect(document.activeElement?.getAttribute('data-view-zoom-mode')).toBe('in'))
  const menu = $('[data-view-zoom-menu]')!
  expect(menu.classList.contains('gladoffice-menu')).toBe(true)
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  expect(document.activeElement?.getAttribute('data-view-zoom-mode')).toBe('out')
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  flushSync()
  expect($('[data-view-zoom-menu]')).toBeNull()
  expect(document.activeElement).toBe(zoom)
})
