// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Pixel art (docs/spec/image-editor.md, Pixel art; Document, Zoom and pan): crisp pixels above
// 100 %, and the per-picture Pixel art mode: Image › Pixel art, turned on by itself for a small
// opened picture (remembered off for the session), the Pencil, the tools' pixel options and
// the grid.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { resize } from '../src/doc-steps'
import { paint } from '../src/packs/paint'
import { pixel } from '../src/packs/pixel'
import { gridLines } from '../src/pixel/mode'
import { resizePixels } from '../src/size/resize'
import { smooth } from '../src/view'
import { clickMenu, found, mountEditor, solid, stubBrowser } from './harness'

/** a picture opened from a file (the hosts mark an opened picture with its key) */
function opened(width: number, height: number, key: string): PictureDoc {
  const doc = new PictureDoc(width, height, solid(width, height, [0, 0, 0, 255]))
  doc.openedAs = key
  return doc
}

const notice = ($: (s: string) => HTMLElement | null) => $('.pe-notice')!

/** Image › Pixel art, chosen from the menu bar; its row's state after the click */
async function toggleMode($: (s: string) => HTMLElement | null): Promise<void> {
  await clickMenu($, 'image')
  const row = await found($, '[data-pe-pixel-art]', 10_000)
  expect(row.getAttribute('role')).toBe('menuitemcheckbox')
  await fireEvent.click(row)
}

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('pixel art', () => {
  it('above 100 % the canvas draws pixels without smoothing, at or below it smoothed', () => {
    expect(smooth(0.25)).toBe(true)
    expect(smooth(1)).toBe(true)
    expect(smooth(1.01)).toBe(false)
    expect(smooth(1.5)).toBe(false)
    expect(smooth(8)).toBe(false)
  })

  it('Image › Pixel art turns the mode on and off without an undo step', async () => {
    const { doc, $ } = mountEditor()
    expect(doc.pixelArt).toBe(false)
    await toggleMode($)
    await waitFor(() => expect(doc.pixelArt).toBe(true))
    await clickMenu($, 'image')
    expect((await found($, '[data-pe-pixel-art]')).getAttribute('aria-checked')).toBe('true')
    await fireEvent.click($('[data-pe-pixel-art]')!)
    await waitFor(() => expect(doc.pixelArt).toBe(false))
    expect(doc.history.steps).toHaveLength(0)
    expect(doc.dirty).toBe(false)
  }, 30_000)

  it('a picture of at most 256 × 256 px opens in pixel art mode with a notice that can be dismissed', async () => {
    const { doc, $ } = mountEditor({ doc: opened(256, 64, 'sprite.png'), packs: [pixel, paint] })
    await waitFor(() => expect(doc.pixelArt).toBe(true), { timeout: 10_000 })
    await waitFor(() => expect(notice($).textContent).toBe('Pixel art mode on'))
    expect(notice($).hidden).toBe(false)
    const close = await found($, '[data-pe-notice-close]')
    await fireEvent.click(close)
    expect(notice($).hidden).toBe(true)
    expect($('[data-pe-notice-close]')).toBeNull()
  }, 30_000)

  it('a larger picture and a new image open without it', async () => {
    const big = mountEditor({ doc: opened(257, 16, 'wide.png'), packs: [pixel] })
    // a new image of a small size (the start card's) is not an opened picture
    const fresh = mountEditor({ doc: new PictureDoc(16, 16), packs: [pixel] })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(big.doc.pixelArt).toBe(false)
    expect(fresh.doc.pixelArt).toBe(false)
    expect(notice(big.$).hidden).toBe(true)
  })

  it('turning the mode off is remembered for that picture in the session', async () => {
    const first = mountEditor({ doc: opened(32, 32, 'remembered.png'), packs: [pixel] })
    await waitFor(() => expect(first.doc.pixelArt).toBe(true), { timeout: 10_000 })
    await toggleMode(first.$)
    await waitFor(() => expect(first.doc.pixelArt).toBe(false))
    first.unmount()
    const again = mountEditor({ doc: opened(32, 32, 'remembered.png'), packs: [pixel] })
    // another picture of the same name but another size is judged afresh
    const other = mountEditor({ doc: opened(48, 32, 'remembered.png'), packs: [pixel] })
    await waitFor(() => expect(other.doc.pixelArt).toBe(true), { timeout: 10_000 })
    expect(again.doc.pixelArt).toBe(false)
    expect(notice(again.$).hidden).toBe(true)
  }, 30_000)

  it("the mode makes the Pencil the Brush group's tool and sets the tools' pixel options", async () => {
    const { $ } = mountEditor({ packs: [pixel, paint] })
    const brush = () => $('[data-pe-group="brush"]')!
    expect(brush().dataset.peTool).toBe('brush')
    expect(brush().getAttribute('aria-pressed')).toBe('true')
    await toggleMode($)
    await waitFor(() => expect(brush().dataset.peTool).toBe('pencil'), { timeout: 10_000 })
    // the Brush was the current tool, so the Pencil is now
    expect(brush().getAttribute('aria-pressed')).toBe('true')
    expect((await found<HTMLInputElement>($, '[data-pe-pencil-size]', 10_000)).value).toBe('1')
    // the eraser's Pixel option is on with the mode
    await fireEvent.keyDown(document.body, { key: 'e', bubbles: true })
    expect((await found<HTMLInputElement>($, '[data-pe-eraser-pixel]', 10_000)).checked).toBe(true)
    // off: the Brush comes back and the option goes off
    await toggleMode($)
    await waitFor(() => expect(brush().dataset.peTool).toBe('brush'), { timeout: 10_000 })
    expect(($('[data-pe-eraser-pixel]') as HTMLInputElement).checked).toBe(false)
  }, 30_000)

  it('the pixel grid shows from 800 % and its button hides it', async () => {
    // the lines of a 4 × 3 picture at 800 % from (10, 20), inside a 100 × 100 view
    const lines = gridLines({ zoom: 8, x: 10, y: 20 }, 4, 3, 100, 100)
    expect(lines!.x).toEqual([10, 18, 26, 34, 42])
    expect(lines!.y).toEqual([20, 28, 36, 44])
    // below 800 % none
    expect(gridLines({ zoom: 7.9, x: 0, y: 0 }, 4, 3, 100, 100)).toBeNull()
    // only the edges in view
    expect(gridLines({ zoom: 10, x: -25, y: 0 }, 10, 1, 30, 30)!.x).toEqual([5, 15, 25])
    // the status bar's button, while the mode is on
    const { $ } = mountEditor({ packs: [pixel] })
    expect($('[data-pe-pixel-grid]')).toBeNull()
    await toggleMode($)
    const button = await found($, '[data-pe-pixel-grid]', 10_000)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(button)
    expect(button.getAttribute('aria-pressed')).toBe('false')
  }, 30_000)

  // review findings (Codex, 2026-12-04)
  it('turning the mode off is remembered by the size the picture opened at', async () => {
    const first = mountEditor({ doc: opened(16, 16, 'resized.png'), packs: [pixel] })
    await waitFor(() => expect(first.doc.pixelArt).toBe(true), { timeout: 10_000 })
    // resized before the mode is turned off
    await first.edit(() =>
      resize(first.doc, 32, 32, (p) => resizePixels(p, 32, 32, 'nearest'), 'imageSize'),
    )
    await toggleMode(first.$)
    await waitFor(() => expect(first.doc.pixelArt).toBe(false))
    first.unmount()
    const again = mountEditor({ doc: opened(16, 16, 'resized.png'), packs: [pixel] })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(again.doc.pixelArt).toBe(false)
  }, 30_000)

  it('a press before the mode has loaded paints nothing with the soft brush', async () => {
    const { doc, $ } = mountEditor({ doc: opened(16, 16, 'cold.png'), packs: [pixel] })
    // at once, before the mode's module has arrived
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 200,
      clientY: 150,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerUp(canvas, {
      clientX: 200,
      clientY: 150,
      button: 0,
      buttons: 0,
      pointerId: 1,
    })
    expect(doc.history.steps.map((s) => s.label)).not.toContain('brush')
    await waitFor(() => expect(doc.pixelArt).toBe(true), { timeout: 10_000 })
  }, 30_000)

  it("a rejected AI batch that turns the mode on leaves the tools' settings as they were", async () => {
    const { doc, $, edit } = mountEditor({ packs: [pixel, paint] })
    await fireEvent.keyDown(document.body, { key: 'g', bubbles: true })
    await fireEvent.keyDown(document.body, { key: 'G', shiftKey: true, bubbles: true })
    const tolerance = await found<HTMLInputElement>($, '[data-pe-tolerance]', 10_000)
    await fireEvent.input(tolerance, { target: { value: '42' } })
    const { applyImageOps } = await import('../src/agent')
    // an agent's batch runs in a turn of the document's queue (Busy)
    const result = await edit(() =>
      applyImageOps(doc, [
        { op: 'pixelArt', on: true },
        { op: 'setPixels', pixels: [{ x: 99, y: 0, color: '#ffffff' }] },
      ]),
    )
    expect('failure' in result).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(doc.pixelArt).toBe(false)
    expect(($('[data-pe-tolerance]') as HTMLInputElement).value).toBe('42')
  }, 30_000)

  it('the pencil asks before it paints on a locked layer', async () => {
    const doc = new PictureDoc(16, 16, solid(16, 16, [0, 0, 0, 255]))
    doc.layer.locked = true
    const { $ } = mountEditor({ doc, packs: [pixel] })
    await toggleMode($)
    await waitFor(() => expect($('[data-pe-group="brush"]')!.dataset.peTool).toBe('pencil'), {
      timeout: 10_000,
    })
    await waitFor(() => expect($('[data-pe-pencil-size]')).not.toBeNull(), { timeout: 10_000 })
    const canvas = $('[data-pe-canvas]')!
    await fireEvent.pointerDown(canvas, {
      clientX: 200,
      clientY: 150,
      button: 0,
      buttons: 1,
      pointerId: 1,
    })
    await fireEvent.pointerUp(canvas, {
      clientX: 200,
      clientY: 150,
      button: 0,
      buttons: 0,
      pointerId: 1,
    })
    expect(doc.history.steps).toHaveLength(0)
    expect(notice($).textContent).toBe('The layer is locked.')
  }, 30_000)
})
