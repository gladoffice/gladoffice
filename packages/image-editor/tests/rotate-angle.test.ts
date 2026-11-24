// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Rotate by angle (docs/spec/image-editor.md, Rotate and flip the image › Rotate by angle…).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeLayer, PictureDoc } from '../src/doc'
import type { Key } from '../src/i18n'
import { keyTable } from '../src/keys'
import { warp } from '../src/packs/warp'
import { blank, type Pixels } from '../src/pixels'
import { rotateByAngle, rotatedSize } from '../src/rotate/angle'
import { turnImage } from '../src/size/turn'
import { at, clickMenu, found, openSubmenu, mountEditor, press, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const LABEL = 'Rotate by angle' as Key

/** a picture whose every pixel tells where it is: [x, y, n, 255] */
function numbered(width: number, height: number, n: number): Pixels {
  const p = blank(width, height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) p.data.set([x, y, n, 255], (y * width + x) * 4)
  return p
}

/** an opaque red picture with a black (hiding) mask on a second layer, and an adjustment layer */
function picture(width = 20, height = 10): PictureDoc {
  const doc = new PictureDoc(width, height, solid(width, height, [255, 0, 0, 255]))
  const second = makeLayer(numbered(width, height, 1), 'Layer 2')
  second.mask = makeLayer(solid(width, height, [0, 0, 0, 255]), '')
  doc.layers.push(second, { ...makeLayer(blank(0, 0), 'Levels'), kind: 'adjustment', adjustment: { id: 'levels', values: {} } })
  return doc
}

const copies = (doc: PictureDoc) =>
  doc.layers.flatMap((l) => [l.pixels, ...(l.mask ? [l.mask.pixels] : [])]).map((p) => ({ ...p, data: [...p.data] }))

describe('rotate by angle', () => {
  it('the rotated canvas is the turned image\'s bounding box', () => {
    // 1200 · cos 30° + 800 · sin 30° = 1439.2…, 1200 · sin 30° + 800 · cos 30° = 1292.8…
    expect(rotatedSize(1200, 800, 30)).toEqual([1440, 1293])
    expect(rotatedSize(1200, 800, -30)).toEqual([1440, 1293])
    expect(rotatedSize(10, 10, 45)).toEqual([15, 15])
    // whole multiples of 90° are exact, with no rounding up from float noise
    expect(rotatedSize(1200, 800, 90)).toEqual([800, 1200])
    expect(rotatedSize(1200, 800, 180)).toEqual([1200, 800])
    expect(rotatedSize(1200, 800, -270)).toEqual([800, 1200])
    // a thin picture may get narrower than it was
    expect(rotatedSize(100, 1, 45)).toEqual([72, 72])
  })

  it('rotating by an angle grows the canvas with transparent corners on the layers and white corners on the masks', () => {
    const doc = picture()
    rotateByAngle(doc, 30, LABEL)
    expect([doc.width, doc.height]).toEqual(rotatedSize(20, 10, 30))
    const [w, h] = [doc.width, doc.height]
    const cx = Math.floor(w / 2)
    const cy = Math.floor(h / 2)
    // the centre keeps the picture; the new corners are empty
    expect(at(doc.layers[0]!.pixels, cx, cy)).toEqual([255, 0, 0, 255])
    for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]] as const) {
      expect(at(doc.layers[0]!.pixels, x, y)[3]).toBe(0)
      expect(at(doc.layers[1]!.pixels, x, y)[3]).toBe(0)
      expect(at(doc.layers[1]!.mask!.pixels, x, y)).toEqual([255, 255, 255, 255])
    }
    expect(at(doc.layers[1]!.mask!.pixels, cx, cy)).toEqual([0, 0, 0, 255])
    // every mask pixel stays opaque, its edge blended towards white
    const mask = doc.layers[1]!.mask!.pixels
    for (let i = 3; i < mask.data.length; i += 4) expect(mask.data[i]).toBe(255)
    // the adjustment layer has no pixels and stays so
    expect([doc.layers[2]!.pixels.width, doc.layers[2]!.pixels.height]).toEqual([0, 0])
    // nothing is cut: the four corners of the old picture are still drawn
    const red = doc.layers[0]!.pixels
    let drawn = 0
    for (let i = 3; i < red.data.length; i += 4) if (red.data[i]! > 127) drawn++
    expect(Math.abs(drawn - 200)).toBeLessThan(20)
  })

  it('rotating by an angle is one undo step that undo and redo restore exactly', () => {
    const doc = picture()
    const before = copies(doc)
    rotateByAngle(doc, -12.5, LABEL)
    const after = copies(doc)
    const size = [doc.width, doc.height]
    expect(size).toEqual(rotatedSize(20, 10, -12.5))
    expect(doc.history.steps.map((s) => s.label)).toEqual([LABEL])
    doc.undo()
    expect([doc.width, doc.height]).toEqual([20, 10])
    expect(copies(doc)).toEqual(before)
    doc.redo()
    expect([doc.width, doc.height]).toEqual(size)
    expect(copies(doc)).toEqual(after)
  })

  it('multiples of 90° take the lossless turn', () => {
    for (const [angle, turn] of [
      [90, 'right'],
      [-270, 'right'],
      [-90, 'left'],
      [270, 'left'],
      [180, 'half'],
      [-180, 'half'],
    ] as const) {
      const doc = picture(4, 3)
      const by = picture(4, 3)
      rotateByAngle(doc, angle, LABEL)
      turnImage(by, turn)
      expect(copies(doc)).toEqual(copies(by))
      expect([doc.width, doc.height]).toEqual([by.width, by.height])
      expect(doc.history.steps.map((s) => s.label)).toEqual([LABEL])
    }
    for (const angle of [0, 360, -360]) {
      const doc = picture(4, 3)
      rotateByAngle(doc, angle, LABEL)
      expect(doc.history.steps.length).toBe(0)
    }
  })

  it('the selection turns with the image', () => {
    const doc = picture()
    const selection = new Uint8Array(200).fill(255)
    doc.selection = selection
    rotateByAngle(doc, 45, LABEL)
    const [w, h] = [doc.width, doc.height]
    expect(doc.selection!.length).toBe(w * h)
    expect(doc.selection![Math.floor(h / 2) * w + Math.floor(w / 2)]).toBe(255)
    expect(doc.selection![0]).toBe(0)
    doc.undo()
    expect(doc.selection).toBe(selection)
  })

  it('Image › Rotate by angle… applies a pending transform and rotates on OK', async () => {
    const pic = solid(40, 30, [255, 255, 255, 255])
    const { doc, $, root } = mountEditor({ doc: new PictureDoc(40, 30, pic) })
    await press('v')
    await fireEvent.click(await found($, '[data-pe-flip-h]'))
    expect($('[data-pe-transform-apply]')).not.toBeNull()
    await clickMenu($, 'image')
    await openSubmenu($, 'image-rotation')
    const rows = [...document.querySelectorAll('[data-menubar-submenu] [role="menuitem"]')].map((r) => r.textContent?.trim() ?? '')
    // Image › Image rotation: 180°, 90° right, 90° left, Rotate by angle…, then the flips
    const at180 = rows.findIndex((r) => r.startsWith('Rotate 180°'))
    expect(rows[at180 + 3]).toMatch(/^Rotate by angle…/)
    expect(rows[at180 + 4]).toMatch(/^Flip horizontally/)
    await fireEvent.click(document.querySelector('[data-pe-rotate-angle]')!)
    // the pending transform is applied when the row is chosen
    await waitFor(() => expect(root.querySelector('[data-pe-transform-apply]')).toBeNull())
    const field = await found<HTMLInputElement>($, '[data-pe-rotate-angle-value]', 3000)
    await fireEvent.input(field, { target: { value: '30' } })
    await fireEvent.click(await found($, '[data-pe-rotate-angle-ok]'))
    await waitFor(() => expect([doc.width, doc.height]).toEqual(rotatedSize(40, 30, 30)))
    expect(doc.history.steps.map((s) => s.label)).toEqual(['freeTransform', 'Rotate by angle'])
  })
})

describe('the Move tool\'s Transform button', () => {
  it('the Move tool\'s Transform button starts the free transform after Warp and the hint shows only while it is pending', async () => {
    const { $ } = mountEditor({ packs: [warp] })
    await press('v')
    const button = await found($, '[data-pe-transform]', 3000)
    expect(button.textContent).toBe('Transform')
    expect(button.title).toBe('Transform (Ctrl+T, Ctrl+Alt+Shift+T)')
    // right after the Warp mode's button in the DOM too, so Tab follows what shows
    expect($('[data-pe-mode="meshWarp"]')!.nextElementSibling).toBe(button)
    expect($('[data-pe-transform-hint]')).toBeNull()
    expect($('[data-pe-options]')!.textContent).not.toContain('Drag a handle')
    await fireEvent.click(button)
    await waitFor(() => expect($('[data-pe-transform-apply]')).not.toBeNull())
    expect($('[data-pe-transform-hint]')!.textContent).toBe('Drag a handle to scale, Shift keeps proportions; drag outside a corner to rotate, inside to move')
    // Cancel and Apply, then the hint, after the Transform button
    expect(button.nextElementSibling!.querySelector('[data-pe-transform-apply]')).not.toBeNull()
    expect(button.nextElementSibling!.nextElementSibling!.hasAttribute('data-pe-transform-hint')).toBe(true)
    await fireEvent.click($('[data-pe-transform-apply]')!)
    await waitFor(() => expect($('[data-pe-transform-hint]')).toBeNull())
  })

  it('the free transform\'s keys are Ctrl/⌘+T and Ctrl/⌘+Alt+Shift+T', async () => {
    expect(keyTable([], []).find((r) => r.id === 'freeTransform')!.keys).toEqual(['Mod+T', 'Mod+Alt+Shift+T'])
    const { $ } = mountEditor()
    await press('t', { ctrlKey: true, altKey: true })
    await new Promise((r) => setTimeout(r, 50))
    expect($('[data-pe-transform-apply]')).toBeNull()
    await press('T', { ctrlKey: true, altKey: true, shiftKey: true })
    await waitFor(() => expect($('[data-pe-transform-apply]')).not.toBeNull())
  })
})

describe('the Move tool\'s Rotate by angle', () => {
  it('the Move tool\'s Rotate by angle… turns the free transform\'s frame, applied with Apply', async () => {
    const { doc, $ } = mountEditor()
    await press('v')
    const button = await found($, '[data-pe-rotate-frame]', 3000)
    expect(button.title).toBe('Rotate by angle…')
    // its icon is our own angle (∠ with its arc), not a rotate arrow
    expect([...button.querySelectorAll('svg path')].map((p) => p.getAttribute('d'))).toEqual(['M21 20H3L17 6', 'M11 20a8 8 0 0 0-2.34-5.66'])
    // right after Rotate 90° right
    expect(button.previousElementSibling!.getAttribute('title')).toBe('Rotate 90° right')
    await fireEvent.click(button)
    const field = await found<HTMLInputElement>($, '[data-pe-rotate-angle-value]', 3000)
    await fireEvent.input(field, { target: { value: '30' } })
    await fireEvent.click(await found($, '[data-pe-rotate-angle-ok]'))
    // a pending frame, not a change of the image
    await waitFor(() => expect($('[data-pe-transform-apply]')).not.toBeNull())
    expect([doc.width, doc.height]).toEqual([40, 30])
    expect(doc.history.steps.length).toBe(0)
    await fireEvent.click($('[data-pe-transform-apply]')!)
    await waitFor(() => expect(doc.history.steps.map((s) => s.label)).toEqual(['freeTransform']))
    expect([doc.width, doc.height]).toEqual([40, 30])
    // the layer turned about its centre: its corners are empty now, its centre kept
    expect(at(doc.layer.pixels, 0, 0)[3]).toBe(0)
    expect(at(doc.layer.pixels, 20, 15)).toEqual([255, 255, 255, 255])
  })
})
