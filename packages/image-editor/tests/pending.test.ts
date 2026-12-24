// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Pending operations (docs/spec/image-editor.md, Pending operations): Ctrl/⌘+Z steps back
// inside a free transform, a crop or a warp before the history, never past it; a tool switch,
// another action or a click outside applies it without a question.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { adjust } from '../src/packs/adjust'
import { select } from '../src/packs/select'
import { transformPixels, type Quad } from '../src/transform'
import { at, boxMask, clickMenu, found, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const RED = [255, 0, 0, 255]
const undoKey = () => press('z', { ctrlKey: true })
const redoKey = () => press('Z', { ctrlKey: true, shiftKey: true })
/** an arrow key, its move landed (a nudge's code loads on use): the red pixel is at (x, y) */
async function nudged(doc: PictureDoc, x: number, y: number) {
  await press('ArrowRight')
  await waitFor(() => expect(at(doc.layer.pixels, x, y)).toEqual(RED))
}
/** a white 40 × 30 picture with a red pixel at (0, 0), after one earlier step (a grey pixel at (20, 15)) */
function picture() {
  const pixels = solid(40, 30, [255, 255, 255, 255])
  pixels.data.set(RED, 0)
  const doc = new PictureDoc(40, 30, pixels)
  doc.edit(
    'brush',
    (p) => p.data.set([9, 9, 9, 255], (15 * 40 + 20) * 4),
    doc.layer,
    [20, 15, 21, 16],
  )
  return doc
}
/** the 40 × 30 picture sits at (180, 135) at 100 %: a drag in picture pixels on the canvas */
async function dragOn(
  canvas: HTMLElement,
  from: [number, number],
  to: [number, number],
  extra: Record<string, unknown> = {},
) {
  await fireEvent.pointerDown(canvas, {
    clientX: 180 + from[0],
    clientY: 135 + from[1],
    button: 0,
    buttons: 1,
    pointerId: 1,
    ...extra,
  })
  await fireEvent.pointerMove(canvas, {
    clientX: 180 + to[0],
    clientY: 135 + to[1],
    buttons: 1,
    pointerId: 1,
    ...extra,
  })
  await fireEvent.pointerUp(canvas, {
    clientX: 180 + to[0],
    clientY: 135 + to[1],
    button: 0,
    pointerId: 1,
    ...extra,
  })
}
const click = (canvas: HTMLElement, x: number, y: number) => dragOn(canvas, [x, y], [x, y])
const labels = (doc: PictureDoc) =>
  doc.history.steps.slice(0, doc.history.position).map((s) => s.label)

describe('free transform', () => {
  it('Ctrl+Z inside a free transform undoes its last adjustment, then cancels it', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]', 10_000))
    await fireEvent.click($('.pe-options [aria-label="Flip vertically"]')!)
    expect(at(doc.layer.pixels, 39, 29)).toEqual(RED)
    // the flip back: still pending
    await undoKey()
    expect(at(doc.layer.pixels, 39, 0)).toEqual(RED)
    expect(at(doc.layer.pixels, 39, 29)).toEqual([255, 255, 255, 255])
    expect($('[data-pe-transform-apply]')).not.toBeNull()
    // no adjustment left: still pending at the start
    await undoKey()
    expect(at(doc.layer.pixels, 0, 0)).toEqual(RED)
    expect($('[data-pe-transform-apply]')).not.toBeNull()
    // the transform is cancelled, the earlier step stays
    await undoKey()
    expect($('[data-pe-transform-apply]')).toBeNull()
    expect(at(doc.layer.pixels, 0, 0)).toEqual(RED)
    expect(at(doc.layer.pixels, 20, 15)).toEqual([9, 9, 9, 255])
    expect(labels(doc)).toEqual(['brush'])
    // only now does Ctrl+Z undo it
    await undoKey()
    expect(labels(doc)).toEqual([])
    expect(at(doc.layer.pixels, 20, 15)).toEqual([255, 255, 255, 255])
  })

  it("Ctrl+Shift+Z and Ctrl+Y redo a transform's adjustments", async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]', 10_000))
    await fireEvent.click($('.pe-options [aria-label="Flip vertically"]')!)
    await undoKey()
    await undoKey()
    expect(at(doc.layer.pixels, 0, 0)).toEqual(RED)
    await redoKey()
    expect(at(doc.layer.pixels, 39, 0)).toEqual(RED)
    await press('y', { ctrlKey: true })
    expect(at(doc.layer.pixels, 39, 29)).toEqual(RED)
    // nothing more to redo: the history's undone steps are not touched
    await redoKey()
    expect(at(doc.layer.pixels, 39, 29)).toEqual(RED)
    // a new adjustment drops the ones stepped back
    await undoKey()
    await fireEvent.click($('.pe-options [aria-label="Flip vertically"]')!)
    await redoKey()
    expect(at(doc.layer.pixels, 39, 29)).toEqual(RED)
    // Enter applies it as one step; Escape before it would have cancelled the whole
    await press('Enter')
    expect(labels(doc)).toEqual(['brush', 'freeTransform'])
    await undoKey()
    expect(at(doc.layer.pixels, 0, 0)).toEqual(RED)
    expect(labels(doc)).toEqual(['brush'])
  })

  it('Escape cancels the whole free transform', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]', 10_000))
    await fireEvent.click($('.pe-options [aria-label="Flip vertically"]')!)
    await press('Escape')
    expect($('[data-pe-transform-apply]')).toBeNull()
    expect(at(doc.layer.pixels, 0, 0)).toEqual(RED)
    expect(labels(doc)).toEqual(['brush'])
  })

  it('another action commits a pending transform first', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc })
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]', 10_000))
    await press('n', { ctrlKey: true, shiftKey: true })
    expect(labels(doc)).toEqual(['brush', 'freeTransform', 'newLayer'])
    await waitFor(() => expect($('[data-pe-transform-apply]')).toBeNull())
    expect(at(doc.layers[0]!.pixels, 39, 0)).toEqual(RED)
    // undo takes back the new layer alone
    await undoKey()
    expect(labels(doc)).toEqual(['brush', 'freeTransform'])
    expect(at(doc.layers[0]!.pixels, 39, 0)).toEqual(RED)
  })

  it('a click outside the transform frame commits it', async () => {
    const pixels = solid(40, 30, [255, 255, 255, 255])
    pixels.data.set(RED, (5 * 40 + 5) * 4)
    const doc = new PictureDoc(40, 30, pixels)
    doc.selection = boxMask(40, 30, [5, 5, 15, 15])
    const { $ } = mountEditor({ doc })
    const canvas = $('[data-pe-canvas]')!
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]', 10_000))
    expect(at(doc.layer.pixels, 14, 5)).toEqual(RED)
    // a click inside the frame moves nothing and keeps it pending
    await click(canvas, 10, 10)
    expect($('[data-pe-transform-apply]')).not.toBeNull()
    expect(doc.history.steps.length).toBe(0)
    // a click outside applies it
    await click(canvas, 30, 25)
    expect($('[data-pe-transform-apply]')).toBeNull()
    expect(labels(doc)).toEqual(['freeTransform'])
    expect(at(doc.layer.pixels, 14, 5)).toEqual(RED)
  })

  it('a transform resamples once at commit', async () => {
    // a checkerboard of 1 px cells: any extra resampling greys it
    const pixels = solid(40, 30, [255, 255, 255, 255])
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 40; x++)
        if ((x + y) % 2) pixels.data.set([0, 0, 0, 255], (y * 40 + x) * 4)
    const original = { width: 40, height: 30, data: new Uint8ClampedArray(pixels.data) }
    const doc = new PictureDoc(40, 30, pixels)
    const { $ } = mountEditor({ doc })
    const canvas = $('[data-pe-canvas]')!
    await press('T', { ctrlKey: true, altKey: true, shiftKey: true })
    await waitFor(() => expect($('[data-pe-transform-apply]')).not.toBeNull())
    // two adjustments of the bottom-right corner (each scales about the top-left one): in to (30, 20), then out to (35, 25)
    await dragOn(canvas, [40, 30], [30, 20])
    await dragOn(canvas, [30, 20], [35, 25])
    await press('Enter')
    expect(labels(doc)).toEqual(['freeTransform'])
    // the same as one transform of the original onto the final corners
    const quad: Quad = [
      [0, 0],
      [35, 0],
      [35, 25],
      [0, 25],
    ]
    transformPixels(original, null, [0, 0, 40, 30], quad)
    expect([...doc.layer.pixels.data]).toEqual([...original.data])
  })
})

describe('move', () => {
  it('a Move drag and a run of nudges are one undo step each', async () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const pixels = solid(40, 30, [0, 0, 0, 0])
    pixels.data.set(RED, (10 * 40 + 10) * 4)
    const doc = new PictureDoc(40, 30, pixels)
    const { $ } = mountEditor({ doc })
    const canvas = $('[data-pe-canvas]')!
    await press('v')
    // a drag is applied on release: no Apply
    await dragOn(canvas, [10, 10], [15, 12])
    expect(labels(doc)).toEqual(['move'])
    expect($('[data-pe-transform-apply]')).toBeNull()
    expect(at(doc.layer.pixels, 15, 12)).toEqual(RED)
    // a click without a drag changes nothing
    await click(canvas, 20, 20)
    expect(labels(doc)).toEqual(['move'])
    // three nudges within a second: one more step
    now += 2000
    for (let i = 0; i < 3; i++) {
      await nudged(doc, 16 + i, 12)
      now += 300
    }
    expect(labels(doc)).toEqual(['move', 'move'])
    expect(at(doc.layer.pixels, 18, 12)).toEqual(RED)
    await undoKey()
    expect(at(doc.layer.pixels, 15, 12)).toEqual(RED)
    await undoKey()
    expect(at(doc.layer.pixels, 10, 10)).toEqual(RED)
    expect(labels(doc)).toEqual([])
  })

  it('a run of nudges keeps the pixels of one step, not of every nudge', async () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const pixels = solid(40, 30, [0, 0, 0, 0])
    pixels.data.set(RED, (10 * 40 + 10) * 4)
    const doc = new PictureDoc(40, 30, pixels)
    mountEditor({ doc })
    await press('v')
    await nudged(doc, 11, 10)
    const one = doc.history.bytes
    for (let i = 0; i < 19; i++) {
      now += 100
      await nudged(doc, 12 + i, 10)
    }
    expect(labels(doc)).toEqual(['move'])
    expect(at(doc.layer.pixels, 30, 10)).toEqual(RED)
    expect(doc.history.bytes).toBe(one)
    await undoKey()
    expect(at(doc.layer.pixels, 10, 10)).toEqual(RED)
    expect(at(doc.layer.pixels, 30, 10)).toEqual([0, 0, 0, 0])
    await redoKey()
    expect(at(doc.layer.pixels, 30, 10)).toEqual(RED)
  })

  it('a run of slow nudges is still one undo step: the second counts from the end of the last', async () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const pixels = solid(40, 30, [0, 0, 0, 0])
    pixels.data.set(RED, (10 * 40 + 10) * 4)
    const doc = new PictureDoc(40, 30, pixels)
    // each nudge takes 1.5 s to apply (a large layer on a slow machine)
    const commitInto = doc.commitInto.bind(doc)
    doc.commitInto = (edit, step) => {
      now += 1500
      return commitInto(edit, step)
    }
    mountEditor({ doc })
    await press('v')
    for (let i = 0; i < 3; i++) {
      await nudged(doc, 11 + i, 10)
      now += 100
    }
    expect(labels(doc)).toEqual(['move'])
    expect(at(doc.layer.pixels, 13, 10)).toEqual(RED)
    // a pause of more than a second after the last one starts a new step
    now += 1100
    await nudged(doc, 14, 10)
    expect(labels(doc)).toEqual(['move', 'move'])
  })
})

describe('crop', () => {
  it('Ctrl+Z never skips past a pending crop', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc, packs: [select] })
    const canvas = $('[data-pe-canvas]')!
    await press('c')
    await waitFor(() => expect($('[data-pe-crop-apply]')).not.toBeNull())
    await dragOn(canvas, [40, 30], [30, 20])
    await dragOn(canvas, [30, 20], [20, 10])
    // the second drag stepped back, then the first: the crop is still pending
    await undoKey()
    await undoKey()
    expect(labels(doc)).toEqual(['brush'])
    await waitFor(() => expect($<HTMLButtonElement>('[data-pe-crop-apply]')!.disabled).toBe(true))
    // the next Ctrl+Z cancels the crop, the one after that undoes the earlier step
    await undoKey()
    expect(labels(doc)).toEqual(['brush'])
    await undoKey()
    expect(labels(doc)).toEqual([])
    // redo inside a crop puts back a drag, and Enter crops to it
    await redoKey()
    expect(labels(doc)).toEqual(['brush'])
    await dragOn(canvas, [40, 30], [30, 20])
    await dragOn(canvas, [30, 20], [20, 10])
    await undoKey()
    await undoKey()
    await redoKey()
    await press('Enter')
    expect([doc.width, doc.height]).toEqual([30, 20])
    expect(labels(doc)).toEqual(['brush', 'crop'])
  })

  it('switching tools commits a pending crop without asking', async () => {
    const doc = picture()
    const { $, root } = mountEditor({ doc, packs: [select] })
    const canvas = $('[data-pe-canvas]')!
    await press('c')
    await waitFor(() => expect($('[data-pe-crop-apply]')).not.toBeNull())
    await dragOn(canvas, [40, 30], [30, 20])
    await press('b')
    await waitFor(() =>
      expect(
        root.querySelector('[data-pe-group][aria-pressed="true"]')?.getAttribute('data-pe-tool'),
      ).toBe('brush'),
    )
    expect($('[data-pe-dialog]')).toBeNull()
    expect([doc.width, doc.height]).toEqual([30, 20])
    expect(labels(doc)).toEqual(['brush', 'crop'])
    // Escape in Crop cancels the whole frame
    await press('c')
    await dragOn(canvas, [30, 20], [20, 10])
    await press('Escape')
    await press('b')
    expect([doc.width, doc.height]).toEqual([30, 20])
    expect(labels(doc)).toEqual(['brush', 'crop'])
  })
})

describe('Edit menu and History panel', () => {
  it("the Edit menu's Undo and Redo follow a pending operation", async () => {
    const { $, root } = mountEditor()
    const row = (name: string) =>
      root.querySelector<HTMLButtonElement>(`[data-pe-menu="edit"] [data-pe-${name}]`)!
    const openEdit = async () => {
      await clickMenu($, 'edit')
      await waitFor(() => expect(root.querySelector('[data-pe-menu="edit"]')).not.toBeNull())
    }
    await openEdit()
    expect(row('undo').disabled).toBe(true)
    expect(row('redo').disabled).toBe(true)
    await press('Escape')
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]', 10_000))
    await openEdit()
    expect(row('undo').disabled).toBe(false)
    expect(row('redo').disabled).toBe(true)
    await fireEvent.click(row('undo'))
    // the flip is stepped back; the transform is still pending, with the flip to redo
    expect($('[data-pe-transform-apply]')).not.toBeNull()
    await openEdit()
    expect(row('undo').disabled).toBe(false)
    expect(row('redo').disabled).toBe(false)
    await fireEvent.click(row('redo'))
    await openEdit()
    expect(row('redo').disabled).toBe(true)
  })

  it('the History panel is disabled while an operation is pending', async () => {
    const doc = picture()
    const { $ } = mountEditor({ doc, packs: [adjust] })
    const rows = () => [
      ...$('[data-pe-panel="history"]')!.querySelectorAll<HTMLButtonElement>('button'),
    ]
    await waitFor(() => expect(rows().length).toBe(2))
    expect(rows().every((r) => !r.disabled)).toBe(true)
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]', 10_000))
    await waitFor(() => expect(rows().every((r) => r.disabled)).toBe(true))
    await press('Enter')
    await waitFor(() => expect(rows().length).toBe(3))
    await waitFor(() => expect(rows().every((r) => !r.disabled)).toBe(true))
  })
})
