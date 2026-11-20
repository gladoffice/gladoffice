// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Rotate and flip the image (docs/spec/image-editor.md, Rotate and flip the image).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeLayer, PictureDoc } from '../src/doc'
import { blank, type Pixels } from '../src/pixels'
import { fitCanvas } from '../src/size/fit'
import { turnImage } from '../src/size/turn'
import { at, clickMenu, found, openSubmenu, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** a picture whose every pixel tells where it is: [x, y, n, 255] */
function numbered(width: number, height: number, n: number): Pixels {
  const p = blank(width, height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) p.data.set([x, y, n, 255], (y * width + x) * 4)
  return p
}

/** a picture of three layers (one with a mask) and an adjustment layer */
function picture(): PictureDoc {
  const doc = new PictureDoc(4, 3, numbered(4, 3, 0))
  const second = makeLayer(numbered(4, 3, 1), 'Layer 2')
  second.mask = makeLayer(numbered(4, 3, 2), '')
  doc.layers.push(second, { ...makeLayer(blank(0, 0), 'Levels'), kind: 'adjustment', adjustment: { id: 'levels', values: {} } })
  return doc
}

const copies = (doc: PictureDoc) => doc.layers.flatMap((l) => [l.pixels, ...(l.mask ? [l.mask.pixels] : [])]).map((p) => ({ ...p, data: [...p.data] }))

describe('rotate and flip the image', () => {
  it('rotating the image turns every layer and swaps the canvas sides in one undo step', () => {
    const doc = picture()
    const before = copies(doc)
    turnImage(doc, 'right')
    expect([doc.width, doc.height]).toEqual([3, 4])
    expect(doc.history.steps.map((s) => s.label)).toEqual(['rotateRight'])
    // clockwise: the old bottom-left corner (0, 2) is the new top-left corner
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 2, 0, 255])
    expect(at(doc.layers[0]!.pixels, 2, 0)).toEqual([0, 0, 0, 255])
    expect(at(doc.layers[1]!.pixels, 2, 3)).toEqual([3, 0, 1, 255])
    expect(at(doc.layers[1]!.mask!.pixels, 2, 3)).toEqual([3, 0, 2, 255])
    // the adjustment layer has no pixels and stays so
    expect([doc.layers[2]!.pixels.width, doc.layers[2]!.pixels.height]).toEqual([0, 0])
    doc.undo()
    expect([doc.width, doc.height]).toEqual([4, 3])
    expect(copies(doc)).toEqual(before)
    doc.redo()
    expect([doc.width, doc.height]).toEqual([3, 4])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 2, 0, 255])

    turnImage(doc, 'left')
    expect([doc.width, doc.height]).toEqual([4, 3])
    expect(copies(doc)).toEqual(before)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['rotateRight', 'rotateLeft'])
  })

  it('flipping the image mirrors every layer and the selection', () => {
    const doc = picture()
    const selection = new Uint8Array(12)
    selection[0] = 255 // (0, 0)
    selection[5] = 128 // (1, 1)
    doc.selection = selection
    turnImage(doc, 'flipH')
    expect([doc.width, doc.height]).toEqual([4, 3])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([3, 0, 0, 255])
    expect(at(doc.layers[1]!.mask!.pixels, 3, 2)).toEqual([0, 2, 2, 255])
    expect(doc.selection![3]).toBe(255)
    expect(doc.selection![6]).toBe(128)
    expect([...doc.selection!].filter(Boolean).length).toBe(2)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['flipH'])
    doc.undo()
    expect(doc.selection).toBe(selection)
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 0, 0, 255])
    doc.redo()
    expect(doc.selection![3]).toBe(255)

    turnImage(doc, 'flipV')
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([3, 2, 0, 255])
    expect(doc.selection![2 * 4 + 3]).toBe(255)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['flipH', 'flipV'])
  })

  it('rotating 180° turns every layer mask with its layer', () => {
    const doc = picture()
    doc.selection = new Uint8Array(12).fill(0)
    doc.selection[4] = 255 // (0, 1)
    turnImage(doc, 'half')
    expect([doc.width, doc.height]).toEqual([4, 3])
    expect(at(doc.layers[1]!.pixels, 0, 0)).toEqual([3, 2, 1, 255])
    expect(at(doc.layers[1]!.mask!.pixels, 0, 0)).toEqual([3, 2, 2, 255])
    expect(doc.selection![1 * 4 + 3]).toBe(255)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['rotate180'])
  })

  it('the Image menu turns the image after applying a pending transform', async () => {
    const pic = solid(40, 30, [255, 255, 255, 255])
    pic.data.set([255, 0, 0, 255], 0)
    const { doc, $, root } = mountEditor({ doc: new PictureDoc(40, 30, pic) })
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]', 3000))
    expect($('[data-pe-transform-apply]')).not.toBeNull()
    await clickMenu($, 'image')
    await openSubmenu($, 'image-rotation')
    const rows = [...document.querySelectorAll('[data-menubar-submenu] [role="menuitem"]')].map((r) => r.textContent?.trim())
    for (const name of ['Rotate 90° left', 'Rotate 90° right', 'Rotate 180°', 'Flip horizontally', 'Flip vertically'])
      expect(rows.some((r) => r?.startsWith(name))).toBe(true)
    await fireEvent.click(document.querySelector('[data-pe-rotate-right]')!)
    await waitFor(() => expect([doc.width, doc.height]).toEqual([30, 40]))
    expect(doc.history.steps.map((s) => s.label)).toEqual(['freeTransform', 'rotateRight'])
    expect(root.querySelector('[data-pe-transform-apply]')).toBeNull()
    // the red pixel went to (39, 0) by the flip, then clockwise to (29, 39)
    expect(at(doc.layer.pixels, 29, 39)).toEqual([255, 0, 0, 255])
  })
})

describe('fit canvas to content', () => {
  it('fitting the canvas trims the transparent edges of every layer in one undo step', () => {
    const doc = new PictureDoc(10, 8)
    doc.layers[0]!.pixels.data.set([255, 0, 0, 255], (2 * 10 + 3) * 4) // (3, 2)
    const top = makeLayer(blank(10, 8), 'Layer 2')
    top.visible = false
    top.pixels.data.set([0, 0, 255, 10], (5 * 10 + 6) * 4) // (6, 5), hidden but content
    top.mask = makeLayer(numbered(10, 8, 9), '')
    doc.layers.push(top)
    const selection = new Uint8Array(80)
    selection[0] = 255 // (0, 0): cut away
    selection[3 * 10 + 4] = 200 // (4, 3): kept, at (1, 1)
    doc.selection = selection
    fitCanvas(doc)
    expect([doc.width, doc.height]).toEqual([4, 4])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([255, 0, 0, 255])
    expect(at(doc.layers[1]!.pixels, 3, 3)).toEqual([0, 0, 255, 10])
    expect(at(doc.layers[1]!.mask!.pixels, 0, 0)).toEqual([3, 2, 9, 255])
    expect(doc.selection![1 * 4 + 1]).toBe(200)
    expect([...doc.selection!].filter(Boolean).length).toBe(1)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['fitCanvas'])
    doc.undo()
    expect([doc.width, doc.height]).toEqual([10, 8])
    expect(doc.selection).toBe(selection)
    expect(at(doc.layers[0]!.pixels, 3, 2)).toEqual([255, 0, 0, 255])
  })

  it('fitting the canvas leaves an empty or a full picture as it is', () => {
    const empty = new PictureDoc(10, 8)
    fitCanvas(empty)
    expect([empty.width, empty.height]).toEqual([10, 8])
    expect(empty.history.steps.length).toBe(0)
    const full = new PictureDoc(10, 8, solid(10, 8, [1, 2, 3, 255]))
    fitCanvas(full)
    expect([full.width, full.height]).toEqual([10, 8])
    expect(full.history.steps.length).toBe(0)
  })
})
