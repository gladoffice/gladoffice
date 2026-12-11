// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The resizable panes' sizes (docs/spec/editors.md, Resizable panes).
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CANVAS_MIN_WIDTH,
  NOTES,
  RAIL,
  SIDE_PANEL,
  clampSize,
  readSize,
  roomNextFrame,
  rowRoom,
  shownSize,
  writeSize,
} from './paneSize'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('pane sizes', () => {
  it('the rail width is clamped and remembered per kind', () => {
    expect(clampSize(RAIL, 10)).toBe(RAIL.min)
    expect(clampSize(RAIL, 9999)).toBe(RAIL.max)
    expect(clampSize(RAIL, 250.6)).toBe(251)
    expect(clampSize(RAIL, Number.NaN)).toBe(RAIL.default)

    expect(readSize(RAIL, 'deck')).toBe(RAIL.default)
    writeSize(RAIL, 'deck', 300)
    writeSize(RAIL, 'site', 1000)
    expect(readSize(RAIL, 'deck')).toBe(300)
    expect(readSize(RAIL, 'site')).toBe(RAIL.max)
    expect(readSize(RAIL, 'design')).toBe(RAIL.default)
    // a stored value that is out of bounds or not a number
    localStorage.setItem('gladoffice.artboard.railWidth:deck', '50')
    expect(readSize(RAIL, 'deck')).toBe(RAIL.min)
    localStorage.setItem('gladoffice.artboard.railWidth:deck', 'wide')
    expect(readSize(RAIL, 'deck')).toBe(RAIL.default)
  })

  it('the side panel width and the notes height are clamped and remembered per kind', () => {
    expect([SIDE_PANEL.min, SIDE_PANEL.default, SIDE_PANEL.max]).toEqual([260, 300, 560])
    expect([NOTES.min, NOTES.default, NOTES.max]).toEqual([64, 112, 400])
    writeSize(SIDE_PANEL, 'design', 420)
    writeSize(SIDE_PANEL, 'site', 100)
    writeSize(NOTES, 'deck', 9999)
    expect(readSize(SIDE_PANEL, 'design')).toBe(420)
    expect(readSize(SIDE_PANEL, 'site')).toBe(SIDE_PANEL.min)
    expect(readSize(SIDE_PANEL, 'deck')).toBe(SIDE_PANEL.default)
    expect(readSize(NOTES, 'deck')).toBe(NOTES.max)
    // each pane has its own key: the rail's width is not the panel's
    expect(localStorage.getItem('gladoffice.artboard.panelWidth:design')).toBe('420')
    expect(localStorage.getItem('gladoffice.artboard.notesHeight:deck')).toBe('400')
    expect(readSize(RAIL, 'design')).toBe(RAIL.default)
  })

  it('blocked storage falls back to the default and never throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readSize(RAIL, 'deck')).toBe(RAIL.default)
    expect(() => writeSize(RAIL, 'deck', 300)).not.toThrow()
    // the size the storage refused lasts for the visit
    expect(readSize(RAIL, 'deck')).toBe(300)
    expect(readSize(NOTES, 'deck')).toBe(NOTES.default)
  })

  it('the side panel and the rail never take the canvas: each is bounded by the room left', () => {
    // a 1024 px editor: 68 px of icon rail, then panel + rail + canvas in 956 px
    const room = rowRoom(956, SIDE_PANEL.max, RAIL.max)
    const panel = shownSize(SIDE_PANEL, SIDE_PANEL.max, room.panel)
    const rail = shownSize(RAIL, RAIL.max, room.rail)
    expect(956 - panel - rail).toBeGreaterThanOrEqual(CANVAS_MIN_WIDTH)
    expect(rail).toBeGreaterThanOrEqual(RAIL.min)
    // sizes that fit are shown as chosen
    const roomy = rowRoom(1800, 300, 196)
    expect([shownSize(SIDE_PANEL, 300, roomy.panel), shownSize(RAIL, 196, roomy.rail)]).toEqual([
      300, 196,
    ])
    // a pane that is not shown leaves its room to the other
    expect(rowRoom(956, null, RAIL.max).rail).toBe(956 - CANVAS_MIN_WIDTH)
  })

  it('a shown size never drops below the pane minimum', () => {
    expect(shownSize(NOTES, 400, 30)).toBe(NOTES.min)
    expect(shownSize(NOTES, 112, Infinity)).toBe(112)
  })

  it("a pane's room takes effect in the next frame", () => {
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(
      (callback) => frames.push(callback) + 40,
    )
    const cancel = vi.spyOn(window, 'cancelAnimationFrame')
    const applied: number[] = []
    roomNextFrame(300, (room) => applied.push(room))
    // not inside the frame the sizes were measured in
    expect(applied).toEqual([])
    frames.shift()!(0)
    expect(applied).toEqual([300])
    // a newer measurement replaces one not yet applied: the effect's cleanup cancels it
    const stop = roomNextFrame(200, (room) => applied.push(room))
    stop()
    expect(cancel).toHaveBeenCalledWith(41)
  })
})
