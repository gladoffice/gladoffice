// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The buttons of a pending operation (docs/spec/image-editor.md, Pending operations, Move and
// Crop): a free transform's Flip, Rotate, Apply and Cancel, and Crop's Swap, Apply and Cancel,
// each checked on the picture and its history.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { select } from '../src/packs/select'
import { at, found, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const RED = [255, 0, 0, 255]
const WHITE = [255, 255, 255, 255]
/** a white 40 × 30 picture with a red pixel at (0, 0) */
function picture() {
  const pixels = solid(40, 30, WHITE)
  pixels.data.set(RED, 0)
  return new PictureDoc(40, 30, pixels)
}
const labels = (doc: PictureDoc) =>
  doc.history.steps.slice(0, doc.history.position).map((s) => s.label)
/** the 40 × 30 picture sits at (180, 135) at 100 %: a drag in picture pixels on the canvas */
async function dragOn(canvas: HTMLElement, from: [number, number], to: [number, number]) {
  await fireEvent.pointerDown(canvas, {
    clientX: 180 + from[0],
    clientY: 135 + from[1],
    button: 0,
    buttons: 1,
    pointerId: 1,
  })
  await fireEvent.pointerMove(canvas, {
    clientX: 180 + to[0],
    clientY: 135 + to[1],
    buttons: 1,
    pointerId: 1,
  })
  await fireEvent.pointerUp(canvas, {
    clientX: 180 + to[0],
    clientY: 135 + to[1],
    button: 0,
    pointerId: 1,
  })
}

describe('free transform buttons', () => {
  it('Flip vertically and Apply mirror the layer as one Free transform step', async () => {
    const doc = picture()
    const { edit, $ } = mountEditor({ doc })
    await press('v')
    await fireEvent.click(await found($, '.pe-options [aria-label="Flip vertically"]'))
    expect($('[data-pe-transform-apply]')).not.toBeNull()
    await fireEvent.click($('[data-pe-transform-apply]')!)
    expect($('[data-pe-transform-apply]')).toBeNull()
    expect(at(doc.layer.pixels, 0, 29)).toEqual(RED)
    expect(at(doc.layer.pixels, 0, 0)).toEqual(WHITE)
    expect(labels(doc)).toEqual(['freeTransform'])
    await edit(() => doc.undo())
    expect(at(doc.layer.pixels, 0, 0)).toEqual(RED)
  })

  it('Rotate 90° right and left turn the layer about its centre, and Cancel drops the whole transform', async () => {
    // a square picture, so a quarter turn keeps it inside the canvas
    const pixels = solid(30, 30, WHITE)
    pixels.data.set(RED, 0)
    const doc = new PictureDoc(30, 30, pixels)
    const { $ } = mountEditor({ doc })
    await press('v')
    await fireEvent.click(await found($, '.pe-options [aria-label="Rotate 90° right"]'))
    await fireEvent.click($('[data-pe-transform-apply]')!)
    // clockwise: the top-left corner goes to the top-right
    expect(at(doc.layer.pixels, 29, 0)).toEqual(RED)
    expect(at(doc.layer.pixels, 0, 0)).toEqual(WHITE)
    await fireEvent.click($('.pe-options [aria-label="Rotate 90° left"]')!)
    await fireEvent.click($('[data-pe-transform-apply]')!)
    expect(at(doc.layer.pixels, 0, 0)).toEqual(RED)
    expect(labels(doc)).toEqual(['freeTransform', 'freeTransform'])
    // Cancel: nothing is kept, no step
    await fireEvent.click($('.pe-options [aria-label="Rotate 90° left"]')!)
    expect(at(doc.layer.pixels, 0, 29)).toEqual(RED)
    await fireEvent.click($('.pe-options [data-pe-cancel]')!)
    expect($('[data-pe-transform-apply]')).toBeNull()
    expect(at(doc.layer.pixels, 0, 0)).toEqual(RED)
    expect(labels(doc)).toEqual(['freeTransform', 'freeTransform'])
  })
})

describe('crop buttons', () => {
  it('Apply crops to the frame and Cancel puts the frame back on the whole picture', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc, packs: [select] })
    const canvas = $('[data-pe-canvas]')!
    await press('c')
    await waitFor(() => expect($('[data-pe-crop-apply]')).not.toBeNull())
    expect($<HTMLButtonElement>('[data-pe-crop-apply]')!.disabled).toBe(true)
    await dragOn(canvas, [40, 30], [30, 20])
    await waitFor(() => expect($<HTMLButtonElement>('[data-pe-crop-apply]')!.disabled).toBe(false))
    await fireEvent.click($('.pe-options [data-pe-cancel]')!)
    await waitFor(() => expect($<HTMLButtonElement>('[data-pe-crop-apply]')!.disabled).toBe(true))
    expect([doc.width, doc.height]).toEqual([40, 30])
    expect(labels(doc)).toEqual([])
    await dragOn(canvas, [40, 30], [30, 20])
    await waitFor(() => expect($<HTMLButtonElement>('[data-pe-crop-apply]')!.disabled).toBe(false))
    await fireEvent.click($('[data-pe-crop-apply]')!)
    expect([doc.width, doc.height]).toEqual([30, 20])
    expect(at(doc.layer.pixels, 0, 0)).toEqual(RED)
    expect(labels(doc)).toEqual(['crop'])
  })

  it('Swap width and height turns an aspect preset on its side', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc, packs: [select] })
    await press('c')
    await waitFor(() => expect($('[data-pe-crop-aspect]')).not.toBeNull())
    await fireEvent.change($('[data-pe-crop-aspect]')!, { target: { value: '4:3' } })
    await fireEvent.click($('.pe-options [aria-label="Swap width and height"]')!)
    await waitFor(() => expect($<HTMLButtonElement>('[data-pe-crop-apply]')!.disabled).toBe(false))
    await fireEvent.click($('[data-pe-crop-apply]')!)
    // 3:4 inside 40 × 30: the full height, three quarters of it wide
    expect(doc.height).toBe(30)
    expect(Math.abs(doc.width - 22.5)).toBeLessThanOrEqual(1)
    expect(labels(doc)).toEqual(['crop'])
  })
})
