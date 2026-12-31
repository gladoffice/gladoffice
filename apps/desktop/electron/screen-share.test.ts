// SPDX-License-Identifier: Apache-2.0
// Sharing the screen (docs/spec/desktop-electron.md, Security model), without Electron.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ScreenShare, type ShareSource } from './screen-share'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const SCREEN = { id: 'screen:1:0', name: 'Screen 2', display_id: '7' }
const WINDOW = { id: 'window:5:0', name: 'Notes', display_id: '' }

function share(
  choice: ShareSource | null,
  { wayland = false, sources = [SCREEN, WINDOW] as ShareSource[] } = {},
) {
  const pointer = { x: 0, y: 0 }
  const choose = vi.fn(async () => choice)
  const made = new ScreenShare({
    sources: async () => sources,
    choose,
    // the second screen, right of the first
    bounds: (id) => (id === '7' ? { x: 1000, y: 0, width: 2000, height: 1000 } : undefined),
    pointer: () => ({ ...pointer }),
    wayland,
  })
  return { share: made, choose, pointer }
}

it('the screen or window chosen is shared, and closing the menu shares nothing', async () => {
  expect(await share(WINDOW).share.pick()).toBe(WINDOW)
  expect(await share(null).share.pick()).toBeNull()
})

it("Wayland's own picker is not followed by ours", async () => {
  const { share: made, choose } = share(null, { wayland: true, sources: [SCREEN] })
  expect(await made.pick()).toBe(SCREEN)
  expect(choose).not.toHaveBeenCalled()
  expect(made.start()).toBe(false)
  // several to choose from: nobody has asked yet
  const open = share(WINDOW, { wayland: true })
  expect(await open.share.pick()).toBe(WINDOW)
  expect(open.choose).toHaveBeenCalled()
})

it('the pointer is noted on the chosen screen only, and only after a choice', async () => {
  const { share: made, pointer } = share(SCREEN)
  expect(made.start()).toBe(false)
  await made.pick()
  Object.assign(pointer, { x: 1000, y: 500 })
  expect(made.start()).toBe(true)
  vi.advanceTimersByTime(200)
  Object.assign(pointer, { x: 2000, y: 500 })
  vi.advanceTimersByTime(300)
  // on the other screen
  pointer.x = 500
  vi.advanceTimersByTime(100)
  expect(made.stop()).toEqual([[300, 0.5, 0.5]])
  // the choice was for one recording
  expect(made.start()).toBe(false)
  const window = share(WINDOW)
  await window.share.pick()
  expect(window.share.start()).toBe(false)
})

it('the notes end by themselves', async () => {
  const { share: made } = share(SCREEN)
  await made.pick()
  made.start()
  expect(vi.getTimerCount()).toBe(1)
  vi.advanceTimersByTime(601_000)
  expect(vi.getTimerCount()).toBe(0)
})
