// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Pixels outside the canvas (docs/spec/image-editor.md, Pixels outside the canvas).
import { cleanup, fireEvent, waitFor } from '@testing-library/svelte'
import { readPsd } from 'ag-psd'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps, imageOpCatalogBody } from '../src/agent'
import type { ApplyEnv } from '../src/agent/apply'
import { makeLayer, PictureDoc } from '../src/doc'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { contentBounds, LARGEST_LAYER } from '../src/whole'
import { canvasSize } from '../src/size/canvas'
import { fitCanvas } from '../src/size/fit'
import { readImage } from '../src/agent/read'
import type { Pixels } from '../src/pixels'
import { revealAll } from '../src/size/reframe'
import { upscaleSteps } from '../src/size/upscale'
import { imageSize } from '../src/size/resize'
import { rotateByAngle } from '../src/rotate/angle'
import { turnImage } from '../src/size/turn'
import { at, clickMenu, found, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const RED = [255, 0, 0, 255]
const WHITE = [255, 255, 255, 255]
const CLEAR = [0, 0, 0, 0]

const ok = async (doc: PictureDoc, ops: unknown[], env: ApplyEnv = {}) => {
  const result = await applyImageOps(doc, ops, env)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}

/** a white 40 × 30 picture with a red 6 × 4 block at 4–10 × 4–8 on the layer above (active) */
function picture() {
  const doc = new PictureDoc(40, 30, solid(40, 30, WHITE))
  const red = solid(40, 30, CLEAR)
  for (let y = 4; y < 8; y++) for (let x = 4; x < 10; x++) red.data.set(RED, (y * 40 + x) * 4)
  doc.addLayer(red, 'red')
  return doc
}
const red = (doc: PictureDoc) => doc.layers[1]!

describe('pixels outside the canvas', () => {
  it('moving a layer off the canvas and back keeps its pixels', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40 }])
    expect(at(red(doc).pixels, 9, 4)[3]).toBe(0)
    expect(contentBounds(red(doc))).toEqual([44, 4, 50, 8])
    await ok(doc, [{ op: 'move', dx: -40 }])
    expect(red(doc).outside).toBeUndefined()
    expect(at(red(doc).pixels, 4, 4)).toEqual(RED)
    expect(at(red(doc).pixels, 9, 7)).toEqual(RED)
    expect(contentBounds(red(doc))).toEqual([4, 4, 10, 8])
  })

  it('a move past the edge is one undo step that undo and redo restore with the outside', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 33 }])
    expect(contentBounds(red(doc))).toEqual([37, 4, 43, 8])
    expect(red(doc).outside).toBeDefined()
    doc.undo()
    expect(red(doc).outside).toBeUndefined()
    expect(contentBounds(red(doc))).toEqual([4, 4, 10, 8])
    doc.redo()
    expect(contentBounds(red(doc))).toEqual([37, 4, 43, 8])
  })

  it('Reveal All grows the canvas to the union of the layer bounds', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40, dy: -10 }])
    expect(revealAll(doc)).toBe(true)
    expect([doc.width, doc.height]).toEqual([50, 36])
    // the canvas grew 6 px at the top: the block is at 44–50 × 0–4
    expect(at(red(doc).pixels, 44, 0)).toEqual(RED)
    expect(red(doc).outside).toBeUndefined()
    expect(doc.history.steps.at(-1)!.label).toBe('revealAll')
    doc.undo()
    expect([doc.width, doc.height]).toEqual([40, 30])
    expect(contentBounds(red(doc))).toEqual([44, -6, 50, -2])
  })

  it('Reveal All with nothing outside records no step', () => {
    const doc = picture()
    const steps = doc.history.steps.length
    expect(revealAll(doc)).toBe(false)
    expect(doc.history.steps.length).toBe(steps)
  })

  it('Fit canvas to content grows to content outside the canvas', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, CLEAR))
    for (let y = 4; y < 8; y++)
      for (let x = 4; x < 10; x++) doc.layers[0]!.pixels.data.set(RED, (y * 40 + x) * 4)
    await ok(doc, [{ op: 'move', dx: -8 }])
    fitCanvas(doc)
    expect([doc.width, doc.height]).toEqual([6, 4])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual(RED)
    expect(doc.layers[0]!.outside).toBeUndefined()
  })

  it('Canvas size keeps the pixels it cuts off', () => {
    const doc = picture()
    canvasSize(doc, 5, 30, 2)
    expect(doc.width).toBe(5)
    expect(contentBounds(red(doc))).toEqual([-31, 4, -25, 8])
    canvasSize(doc, 40, 30, 2)
    expect(at(red(doc).pixels, 4, 4)).toEqual(RED)
    expect(red(doc).outside).toBeUndefined()
  })

  it('a crop keeps the pixels outside the frame unless Delete cropped pixels', async () => {
    const kept = picture()
    await ok(kept, [{ op: 'crop', x: 20, y: 0, width: 20, height: 30 }])
    expect(contentBounds(red(kept))).toEqual([-16, 4, -10, 8])
    const deleted = picture()
    await ok(deleted, [{ op: 'crop', x: 20, y: 0, width: 20, height: 30, deleteCropped: true }])
    expect(contentBounds(red(deleted))).toBeNull()
    const crop = imageOpCatalogBody().ops.find((e) => e.op === 'crop')!
    expect(JSON.stringify(crop)).toContain('deleteCropped')
  })

  it('a crop keeps what the old canvas kept, however far past the new edge', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 4000 }])
    const kept = contentBounds(red(doc))
    expect(kept).toEqual([4004, 4, 4010, 8])
    await ok(doc, [{ op: 'crop', x: 0, y: 0, width: 10, height: 30 }])
    expect(contentBounds(red(doc))).toEqual(kept)
    // and Canvas size back to 40 brings back the same layer
    canvasSize(doc, 40, 30, 0)
    expect(contentBounds(red(doc))).toEqual(kept)
  })

  it('Image size lines the outside up with the canvas part, its ends rounded as the canvas’s', () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, RED))
    // red from 7 px left of the canvas to 7 px right of it
    doc.layers[0]!.outside = { x: -7, y: 0, pixels: solid(54, 30, RED) }
    imageSize(doc, 30, 23, [30, 40], 'nearest')
    // -7 × 0.75 = -5.25 and 47 × 0.75 = 35.25: -5 to 35, no column more or less
    expect(contentBounds(doc.layers[0]!)).toEqual([-5, 0, 35, 23])
  })

  it('the history counts the outside a step replaces and the one it sets, each once', async () => {
    const doc = picture()
    // an outside the layer came with (as a file's), made by no step
    red(doc).outside = { x: 40, y: 0, pixels: solid(1000, 30, RED) }
    const start = doc.history.bytes
    await ok(doc, [{ op: 'move', dx: -1 }])
    const size = () => red(doc).outside!.pixels.data.byteLength
    const tiles = doc.history.steps.at(-1)!.bytes
    const first = start + 1000 * 30 * 4 + size()
    expect(doc.history.bytes).toBe(tiles + first)
    // the second step replaces the outside the first one set
    await ok(doc, [{ op: 'move', dx: -1 }])
    expect(doc.history.bytes).toBe(2 * tiles + first + size())
  })

  it('Image size scales the outside with the picture', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40 }])
    imageSize(doc, 20, 15)
    expect(contentBounds(red(doc))).toEqual([22, 2, 25, 4])
    doc.undo()
    expect(contentBounds(red(doc))).toEqual([44, 4, 50, 8])
  })

  it('Rotate by angle turns the outside about the canvas centre', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40 }])
    rotateByAngle(doc, 30, 'rotateRight')
    // the block's centre (47, 6) turns 30° about (20, 15) and lands about (52.9, 28.7) on 50 × 46
    expect([doc.width, doc.height]).toEqual([50, 46])
    const b = contentBounds(red(doc))!
    expect(Math.abs((b[0] + b[2]) / 2 - 52.9)).toBeLessThan(1.5)
    expect(Math.abs((b[1] + b[3]) / 2 - 28.7)).toBeLessThan(1.5)
    expect(red(doc).outside).toBeDefined()
  })

  it('Rotate by angle brings outside pixels that turn into the grown canvas onto it', async () => {
    const doc = picture()
    // the block all above the top edge, at 4–10 × -6 – -2
    await ok(doc, [{ op: 'move', dx: 0, dy: -10 }])
    const alpha = () => {
      const l = red(doc)
      let sum = 0
      for (const p of [l.pixels, l.outside?.pixels])
        if (p) for (let i = 3; i < p.data.length; i += 4) sum += p.data[i]!
      return sum / 255
    }
    expect(alpha()).toBe(24)
    rotateByAngle(doc, 30, 'rotateRight')
    // nothing is lost: the turned block keeps about its area, part of it on the canvas
    expect(Math.abs(alpha() - 24)).toBeLessThan(3)
  })

  it('a straightened crop keeps the pixels outside the frame unless Delete cropped pixels', async () => {
    const kept = picture()
    await ok(kept, [{ op: 'crop', x: 20, y: 5, width: 15, height: 15, angle: 10 }])
    expect(red(kept).outside).toBeDefined()
    expect(contentBounds(red(kept))![2]).toBeLessThanOrEqual(0)
    const deleted = picture()
    await ok(deleted, [
      { op: 'crop', x: 20, y: 5, width: 15, height: 15, angle: 10, deleteCropped: true },
    ])
    expect(contentBounds(red(deleted))).toBeNull()
  })

  it("Pixelate's cells on a layer with pixels outside the canvas start at the canvas's corner, as the preview's", async () => {
    const doc = picture()
    // the block at -3–3 × 4–8: 3 px of it outside the left edge
    await ok(doc, [{ op: 'move', dx: -7 }])
    await ok(doc, [{ op: 'pixelate', cellSize: 4 }])
    // the canvas cell 0–4 × 4–8 holds three red columns of four, as on the canvas alone
    expect(at(red(doc).pixels, 3, 5)[3]).toBe(at(red(doc).pixels, 0, 5)[3])
    expect(at(red(doc).pixels, 4, 5)[3]).toBe(0)
  })

  it('adjustments and filters change the pixels outside the canvas when nothing is selected', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40 }])
    await ok(doc, [{ op: 'desaturate' }])
    await ok(doc, [{ op: 'move', dx: -40 }])
    const grey = at(red(doc).pixels, 5, 5)
    expect(grey[0]).toBe(grey[1])
    expect(grey[3]).toBe(255)
    await ok(doc, [{ op: 'move', dx: 40 }])
    await ok(doc, [{ op: 'gaussianBlur', radius: 2 }])
    // the blur spreads the block across the outside, within the layer's box (canvas and outside)
    const b = contentBounds(red(doc))!
    expect(b[0]).toBeLessThan(44)
    expect(b[2]).toBe(50)
    // with a selection only the selected canvas pixels change
    const sel = picture()
    await ok(sel, [{ op: 'move', dx: 40 }])
    const before = red(sel).outside
    await ok(sel, [{ op: 'selectRect', x: 0, y: 0, width: 10, height: 10 }, { op: 'desaturate' }])
    expect(red(sel).outside).toBe(before)
  })

  it('a look and Auto Enhance change the whole layer in the app’s worker too, a vignette its canvas part alone', async () => {
    const inverted = async (_name: string, _values: unknown, src: Pixels) => {
      const data = src.data.map((v, i) => (i % 4 === 3 ? v : 255 - v))
      return { width: src.width, height: src.height, data }
    }
    const CYAN = [0, 255, 255, 255]
    for (const op of [{ op: 'applyLook', look: 'warm' }, { op: 'autoEnhance' }]) {
      const doc = picture()
      await ok(doc, [{ op: 'move', dx: 33 }])
      await ok(doc, [op], { filter: inverted })
      // the block at 37–43 × 4–8 stays in place on both sides of the edge
      expect(contentBounds(red(doc))).toEqual([37, 4, 43, 8])
      expect(at(red(doc).pixels, 38, 5)).toEqual(CYAN)
      const o = red(doc).outside!
      expect(at(o.pixels, 41 - o.x, 5 - o.y)).toEqual(CYAN)
    }
    // laid out on the picture's frame: the canvas part as with no pixels outside
    for (const op of [{ op: 'vignette' }, { op: 'applyLook', look: 'vintageFilm' }]) {
      const doc = picture()
      await ok(doc, [{ op: 'move', dx: 33 }])
      const before = red(doc).outside
      const alone = picture()
      red(alone).pixels.data.set(red(doc).pixels.data)
      await ok(doc, [op])
      await ok(alone, [{ ...op, layer: 1 }])
      expect(red(doc).outside).toBe(before)
      expect(red(doc).pixels.data).toEqual(red(alone).pixels.data)
    }
  })

  it('merging down keeps both layers’ pixels outside the canvas', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40 }])
    doc.mergeDown(1)
    expect(doc.layers).toHaveLength(1)
    expect(contentBounds(doc.layers[0]!)).toEqual([0, 0, 50, 30])
    doc.undo()
    expect(doc.layers[0]!.outside).toBeUndefined()
    expect(contentBounds(red(doc))).toEqual([44, 4, 50, 8])
  })

  it('merging down hides what the upper layer’s mask hides outside the canvas', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40 }])
    // the mask hides the block's left half past the edge (black at 44–47)
    const mask = makeLayer(solid(40, 30, WHITE), '')
    const hide = solid(10, 10, WHITE)
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 3; x++) hide.data.set([0, 0, 0, 255], (y * 10 + x) * 4)
    mask.outside = { x: 44, y: 0, pixels: hide }
    red(doc).mask = mask
    doc.mergeDown(1)
    expect(contentBounds(doc.layers[0]!)).toEqual([0, 0, 50, 30])
    // what is kept past the edge starts where the mask stops hiding
    const o = doc.layers[0]!.outside!
    expect([o.x, o.y]).toEqual([47, 4])
    expect(at(o.pixels, 48 - o.x, 5 - o.y)).toEqual(RED)
  })

  it('a nudge that would leave nothing of the layer keeps the run’s last place and its step', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [0, 0, 0, 0]))
    const box = () => contentBounds(doc.layer)
    doc.layer.outside = { x: LARGEST_LAYER.side - 14, y: 0, pixels: solid(4, 4, RED) }
    const start = box()!
    mountEditor({ doc })
    await press('v')
    await press('ArrowRight', { shiftKey: true })
    const last = [start[0] + 10, 0, start[2] + 10, 4]
    await waitFor(() => expect(box()).toEqual(last))
    await press('ArrowRight', { shiftKey: true })
    // a nudge the other way lands after it, so it is no longer on its way
    await press('ArrowLeft')
    await waitFor(() => expect(box()).toEqual([last[0]! - 1, 0, last[2]! - 1, 4]))
    expect(doc.history.steps).toHaveLength(1)
    await press('z', { ctrlKey: true })
    await waitFor(() => expect(box()).toEqual(start))
  })

  it('a nudge and a free transform refused as too far from the canvas say so', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [0, 0, 0, 0]))
    doc.layer.outside = { x: LARGEST_LAYER.side - 4, y: 0, pixels: solid(4, 4, RED) }
    const start = contentBounds(doc.layer)!
    const { $ } = mountEditor({ doc })
    const says = () =>
      waitFor(() => expect($('.pe-notice')!.textContent).toContain('far from the canvas'))
    await press('v')
    await press('ArrowRight', { shiftKey: true })
    await says()
    cleanup()
    const again = mountEditor({ doc }).$
    await press('t', { ctrlKey: true })
    await waitFor(() => expect(again('[data-pe-transform-apply]')).not.toBeNull())
    expect(again('.pe-notice')!.textContent).toBe('')
    await press('ArrowRight', { shiftKey: true })
    await press('Enter')
    await waitFor(() => expect(again('.pe-notice')!.textContent).toContain('far from the canvas'))
    expect(contentBounds(doc.layer)).toEqual(start)
    expect(doc.history.steps).toHaveLength(0)
  })

  it('the Move tool’s nudges take a layer past the edge and back, and Image › Reveal All shows it', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    for (let i = 0; i < 4; i++) await press('ArrowRight', { shiftKey: true })
    await waitFor(() => expect(contentBounds(red(doc))).toEqual([44, 4, 50, 8]))
    expect(at(red(doc).pixels, 9, 4)[3]).toBe(0)
    for (let i = 0; i < 4; i++) await press('ArrowLeft', { shiftKey: true })
    await waitFor(() => expect(at(red(doc).pixels, 4, 4)).toEqual(RED))
    expect(red(doc).outside).toBeUndefined()
    await press('ArrowRight', { shiftKey: true })
    await press('ArrowRight', { shiftKey: true })
    await press('ArrowRight', { shiftKey: true })
    await waitFor(() => expect(contentBounds(red(doc))).toEqual([34, 4, 40, 8]))
    await press('ArrowRight', { shiftKey: true })
    await waitFor(() => expect(red(doc).outside).toBeDefined())
    await clickMenu($, 'image')
    await fireEvent.click(await found($, '[data-pe-reveal-all]', 3000))
    await waitFor(() => expect(doc.width).toBe(50))
    expect(at(red(doc).pixels, 49, 7)).toEqual(RED)
    expect(doc.history.steps.at(-1)!.label).toBe('revealAll')
  })

  it('rotating the image turns the outside', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40 }])
    turnImage(doc, 'right')
    // (x, y) turns to (h − 1 − y, x): the block at 44–50 × 4–8 lands at 22–26 × 44–50
    expect(contentBounds(red(doc))).toEqual([22, 44, 26, 50])
    turnImage(doc, 'left')
    expect(contentBounds(red(doc))).toEqual([44, 4, 50, 8])
  })

  it('a PSD round-trip keeps a layer’s pixels outside the canvas', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 33, dy: -2 }])
    const back = decodePsd(encodePsd(doc.layers, doc.width, doc.height, doc.flatten()))
    const layer = back.layers[1]!
    expect(contentBounds(layer)).toEqual([37, 2, 43, 6])
    expect(at(layer.pixels, 37, 2)).toEqual(RED)
    expect(layer.outside!.pixels.data.some((v, i) => i % 4 === 3 && v === 255)).toBe(true)
  })

  it('a PSD round-trip keeps a layer mask’s pixels outside the canvas', () => {
    const doc = picture()
    const mask = makeLayer(solid(40, 30, WHITE), '')
    mask.outside = { x: 40, y: 0, pixels: solid(5, 30, [0, 0, 0, 255]) }
    red(doc).mask = mask
    const back = decodePsd(encodePsd(doc.layers, doc.width, doc.height, doc.flatten()))
    const kept = back.layers[1]!.mask!
    expect(at(kept.pixels, 39, 0)).toEqual(WHITE)
    expect(kept.outside).toMatchObject({ x: 40, y: 0 })
    expect(at(kept.outside!.pixels, 4, 29)).toEqual([0, 0, 0, 255])
    // a mask without pixels outside the canvas is written as before
    const plain = picture()
    red(plain).mask = makeLayer(solid(40, 30, WHITE), '')
    const again = decodePsd(encodePsd(plain.layers, 40, 30, plain.flatten()))
    expect(again.layers[1]!.mask!.outside).toBeUndefined()
    // on a layer with pixels outside the canvas, white round it, so Photoshop shows them
    red(plain).outside = { x: 40, y: 0, pixels: solid(3, 30, RED) }
    const psd = readPsd(encodePsd(plain.layers, 40, 30, plain.flatten()), {
      skipCompositeImageData: true,
      skipThumbnail: true,
    })
    expect(psd.children![1]!.mask).toMatchObject({ left: 0, right: 40, defaultColor: 255 })
  })

  it('Layer via copy without a selection, Smart Upscale of another layer and image_read keep the pixels outside the canvas', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40 }])
    expect(readImage(doc, 'layers')).toContain('box [44, 4, 50, 8]')
    await ok(doc, [{ op: 'layerViaCopy' }])
    expect(contentBounds(doc.layers[2]!)).toEqual([44, 4, 50, 8])
    // the white background upscaled twice: the red layers scale with their outside
    doc.active = 0
    upscaleSteps(doc, doc.layers[0]!, 2, solid(80, 60, WHITE), 'upscale')
    // 44–50 × 4–8 twice, give or take the smooth resampler's pixel
    const b = contentBounds(red(doc))!
    expect(b[0]).toBeGreaterThanOrEqual(87)
    expect(b[2]).toBeLessThanOrEqual(101)
    expect(b[2]).toBeGreaterThanOrEqual(99)
  })

  it('revealAll grows the canvas as Image › Reveal All does', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'move', dx: 40 }])
    expect((await ok(doc, [{ op: 'revealAll' }])).summary[0]).toBe('canvas revealed: 50 × 30')
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'revealAll' })
    expect((await ok(doc, [{ op: 'revealAll' }])).summary[0]).toMatch(/nothing lies outside/)
  })
})
