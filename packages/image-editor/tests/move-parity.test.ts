// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Move tool as in Photoshop and Photopea (docs/spec/image-editor.md, Tools › Move: Layer
// bounds, Double-click on a text, Shift and Alt-drag).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { layerBounds } from '../src/editor/move-handles'
import { at, boxMask, found, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(() => {
  stubBrowser()
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0))
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const RED = [255, 0, 0, 255]
const CLEAR = [0, 0, 0, 0]
const labels = (doc: PictureDoc) => doc.history.steps.map((s) => s.label)

/** a white 40 × 30 picture with a red square at 4–10 × 4–10 on the layer above (active) */
function picture() {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  const red = solid(40, 30, CLEAR)
  for (let y = 4; y < 10; y++) for (let x = 4; x < 10; x++) red.data.set(RED, (y * 40 + x) * 4)
  doc.addLayer(red, 'red')
  return doc
}
/** the 40 × 30 picture sits at (180, 135) at 100 % */
const pt = (x: number, y: number) => ({ clientX: 180 + x, clientY: 135 + y })
async function drag(
  canvas: HTMLElement,
  from: [number, number],
  to: [number, number],
  init: Record<string, unknown> = {},
) {
  await fireEvent.pointerDown(canvas, {
    ...pt(...from),
    button: 0,
    buttons: 1,
    pointerId: 1,
    ...init,
  })
  await fireEvent.pointerMove(canvas, { ...pt(...to), buttons: 1, pointerId: 1, ...init })
  await fireEvent.pointerUp(canvas, { ...pt(...to), button: 0, pointerId: 1, ...init })
}

describe('Move: layer bounds', () => {
  it("without a selection the free transform's frame is the layer's content box", async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    await fireEvent.click(await found($, '[data-pe-transform]', 3000))
    // its bottom-right corner is the square's (10, 10), not the picture's (40, 30): dragged to (16, 16), the square doubles
    await drag($('[data-pe-canvas]')!, [10, 10], [16, 16])
    await fireEvent.click(await found($, '[data-pe-transform-apply]', 3000))
    await waitFor(() => expect(labels(doc).at(-1)).toBe('freeTransform'))
    expect(at(doc.layer.pixels, 14, 14)).toEqual(RED)
    expect(at(doc.layer.pixels, 17, 17)[3]).toBe(0)
  })

  it('a flip turns a small layer about its own centre', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]', 3000))
    await fireEvent.click(await found($, '[data-pe-transform-apply]', 3000))
    await waitFor(() => expect(labels(doc).at(-1)).toBe('freeTransform'))
    // about the square's centre it stays where it was (about the picture's it would sit at 30–36)
    expect(at(doc.layer.pixels, 5, 5)).toEqual(RED)
    expect(at(doc.layer.pixels, 32, 5)[3]).toBe(0)
  })

  it("the active layer's bounds show with the Move tool and follow the layer", () => {
    const doc = picture()
    expect(layerBounds(doc)).toEqual([4, 4, 10, 10])
    doc.edit('brush', (p) => p.data.set(RED, (20 * 40 + 30) * 4))
    expect(layerBounds(doc)).toEqual([4, 4, 31, 21])
    // none for a hidden or an empty layer
    doc.layer.visible = false
    expect(layerBounds(doc)).toBeNull()
    doc.addLayer(solid(40, 30, CLEAR), 'empty')
    expect(layerBounds(doc)).toBeNull()
  })

  it('an empty layer does not move', async () => {
    const doc = picture()
    doc.addLayer(solid(40, 30, CLEAR), 'empty')
    const { $ } = mountEditor({ doc })
    await press('v')
    const steps = labels(doc).length
    // Ctrl/⌘: the active (empty) layer, not the square under the pointer
    await drag($('[data-pe-canvas]')!, [6, 6], [12, 6], { ctrlKey: true })
    await press('ArrowRight')
    expect(labels(doc)).toHaveLength(steps)
  })
})

describe('Move: drags', () => {
  it('Shift keeps a drag horizontal, vertical or at 45°', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    // mostly right, a little down: horizontal
    await drag($('[data-pe-canvas]')!, [6, 6], [16, 8], { shiftKey: true })
    expect(at(doc.layer.pixels, 14, 4)).toEqual(RED)
    expect(at(doc.layer.pixels, 14, 11)[3]).toBe(0)
    // about as far down as right: 45°
    await drag($('[data-pe-canvas]')!, [16, 6], [21, 12], { shiftKey: true })
    expect(at(doc.layer.pixels, 20, 10)).toEqual(RED)
    expect(at(doc.layer.pixels, 14, 4)[3]).toBe(0)
    // 2 right and 1 up: on the diagonal in whole pixels, 2 and 2, never 2 and 1
    await drag($('[data-pe-canvas]')!, [20, 10], [22, 9], { shiftKey: true })
    expect(at(doc.layer.pixels, 22, 8)).toEqual(RED)
    expect(at(doc.layer.pixels, 22, 14)[3]).toBe(0)
  })

  it('Alt-drag moves a duplicate of the layer in one undo step', async () => {
    const doc = picture()
    const { edit, $ } = mountEditor({ doc })
    await press('v')
    const steps = labels(doc).length
    // an Alt-click without a drag changes nothing
    await drag($('[data-pe-canvas]')!, [6, 6], [6, 6], { altKey: true })
    expect(doc.layers).toHaveLength(2)
    await drag($('[data-pe-canvas]')!, [6, 6], [26, 6], { altKey: true })
    expect(doc.layers).toHaveLength(3)
    expect(doc.active).toBe(2)
    expect(at(doc.layers[1]!.pixels, 6, 6)).toEqual(RED)
    expect(at(doc.layers[2]!.pixels, 26, 6)).toEqual(RED)
    expect(at(doc.layers[2]!.pixels, 6, 6)[3]).toBe(0)
    expect(labels(doc)).toHaveLength(steps + 1)
    await edit(() => doc.undo())
    expect(doc.layers).toHaveLength(2)
    expect(at(doc.layers[1]!.pixels, 6, 6)).toEqual(RED)
  })

  it('Alt-drag with a selection copies its pixels', async () => {
    const doc = picture()
    doc.selection = boxMask(40, 30, [4, 4, 10, 10])
    const { $ } = mountEditor({ doc })
    await press('v')
    await drag($('[data-pe-canvas]')!, [6, 6], [26, 6], { altKey: true })
    expect(doc.layers).toHaveLength(2)
    expect(at(doc.layer.pixels, 6, 6)).toEqual(RED)
    expect(at(doc.layer.pixels, 26, 6)).toEqual(RED)
    expect(labels(doc).at(-1)).toBe('move')
  })
})

/** a white 40 × 30 picture, active, with the text Hello at 10–30 × 10–20 on the layer above */
function textPicture() {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  const layer = doc.addLayer(solid(40, 30, CLEAR), 'Hello', 'text')
  layer.text = {
    spec: {
      x: 10,
      y: 10,
      value: 'Hello',
      font: 'Georgia',
      size: 8,
      bold: false,
      color: '#00ff00',
      box: { extra: {}, css: '' },
    },
    box: [10, 10, 30, 20],
  }
  doc.active = 0
  return doc
}

/** a click on the text whose press happened at `time` (ms), however late a busy machine sends it */
async function clickAt(canvas: HTMLElement, time: number) {
  const down = new MouseEvent('pointerdown', { ...pt(15, 15), button: 0, bubbles: true })
  Object.defineProperties(down, { timeStamp: { value: time }, pointerId: { value: 1 } })
  await fireEvent(canvas, down)
  await fireEvent.pointerUp(canvas, { ...pt(15, 15), button: 0, pointerId: 1 })
}

describe('Move: double-click on a text', () => {
  it('a double-click on a text with the Move tool opens its text box and Move comes back when it closes', async () => {
    const doc = textPicture()
    const layer = doc.layers[1]!
    const { $ } = mountEditor({ doc })
    await press('v')
    const canvas = $('[data-pe-canvas]')!
    await clickAt(canvas, 10_000)
    await clickAt(canvas, 10_100)
    const box = await found($, '[data-pe-text]', 3000)
    expect((box.textContent ?? '').replaceAll('​', '')).toBe('Hello')
    expect(doc.active).toBe(1)
    expect(
      $('[data-pe-tool="text"][aria-pressed="true"], [data-tool="text"][aria-pressed="true"]'),
    ).not.toBeNull()
    await fireEvent.keyDown(box, { key: 'Escape' })
    await waitFor(() => expect($('[data-pe-text]')).toBeNull())
    expect(layer.text!.spec.value).toBe('Hello')
    expect(
      $('[data-pe-tool="move"][aria-pressed="true"], [data-tool="move"][aria-pressed="true"]'),
    ).not.toBeNull()
    // a double-click right after the box closed opens it again: its clicks count anew
    await clickAt(canvas, 10_200)
    await clickAt(canvas, 10_300)
    expect(await found($, '[data-pe-text]', 3000)).not.toBeNull()
  })

  it('the time between the clicks counts, not when a slow device handles them', async () => {
    const { $ } = mountEditor({ doc: textPicture() })
    await press('v')
    const canvas = $('[data-pe-canvas]')!
    const handled = vi.spyOn(performance, 'now')
    const click = (time: number, handledAt: number) => {
      handled.mockReturnValue(handledAt)
      return clickAt(canvas, time)
    }
    // 900 ms apart, handled 200 ms apart: two single clicks
    await click(10_000, 10_000)
    await click(10_900, 10_200)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect($('[data-pe-text]')).toBeNull()
    // 200 ms apart, handled 900 ms apart: a double-click
    await click(20_000, 20_000)
    await click(20_200, 20_900)
    expect(await found($, '[data-pe-text]', 3000)).not.toBeNull()
  })
})
