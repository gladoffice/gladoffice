// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Image size… (docs/spec/image-editor.md, Full image editor → Formats).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import * as model from '../src/layers/model'
import { adjust } from '../src/packs/adjust'
import { libraryPack } from '../src/packs/library'
import { size } from '../src/packs/size'
import { blank } from '../src/pixels'
import { imageSize, resizePixels } from '../src/size/resize'
import type { ShapeSource } from '../src/shape/model'
import type { TextSource } from '../src/text/commit'
import { textExtra } from '../src/text/extra'
import { textToPsd } from '../src/formats/psd-text'
import { at, clickMenu, mountEditor, openSubmenu, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('Image size', () => {
  it('a percent typed and dropped with Escape changes no side', async () => {
    const doc = new PictureDoc(40, 20, solid(40, 20, [200, 0, 0, 255]))
    const { $ } = mountEditor({ doc, packs: [size] })
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-command-imageSize]')!)
    await waitFor(() => expect($('[data-pe-size-width]')).not.toBeNull(), { timeout: 10_000 })
    await fireEvent.click($('[data-pe-size-keep]')!)
    await fireEvent.input($('[data-pe-size-width]')!, { target: { value: '80' } })
    const percent = $<HTMLInputElement>('[data-pe-size-percent]')!
    await fireEvent.input(percent, { target: { value: '150' } })
    await fireEvent.keyDown(percent, { key: 'Escape' })
    await fireEvent.click($('[data-pe-size-ok]')!)
    expect([doc.width, doc.height]).toEqual([80, 20])
  })

  it('image size resizes every layer and keeps proportions', async () => {
    const doc = new PictureDoc(40, 20, solid(40, 20, [200, 0, 0, 255]))
    // a second layer: its left half blue, its right half transparent
    const top = blank(40, 20)
    for (let y = 0; y < 20; y++)
      for (let x = 0; x < 20; x++) top.data.set([0, 0, 255, 255], (y * 40 + x) * 4)
    doc.addLayer(top, 'Top')
    model.install(doc)
    model.addMask(doc)
    model.groupLayer(doc, 'Group')
    expect(doc.layers.map((l) => l.kind ?? 'pixels')).toEqual(['pixels', 'pixels', 'group'])
    const before = doc.history.steps.length

    const { edit, $ } = mountEditor({ doc, packs: [size] })
    // the full Layers panel loads for the group
    await waitFor(() => expect($('[data-pe-full-layers]')).not.toBeNull(), { timeout: 10_000 })
    await clickMenu($, 'image')
    expect($('[data-pe-command-imageSize]')!.textContent!.trim()).toBe('Image size… Ctrl+Alt+I')
    await fireEvent.click($('[data-pe-command-imageSize]')!)
    await waitFor(() => expect($('[data-pe-size-width]')).not.toBeNull(), { timeout: 10_000 })
    const width = $<HTMLInputElement>('[data-pe-size-width]')!
    const height = $<HTMLInputElement>('[data-pe-size-height]')!
    expect([width.value, height.value]).toEqual(['40', '20'])
    // Keep proportions: the height follows the width, and the percent shows it
    await fireEvent.input(width, { target: { value: '10' } })
    expect(height.value).toBe('5')
    expect($<HTMLInputElement>('[data-pe-size-percent]')!.value).toBe('25')
    await fireEvent.click($('[data-pe-size-ok]')!)
    expect($('[data-pe-dialog]')).toBeNull()

    expect([doc.width, doc.height]).toEqual([10, 5])
    expect(doc.history.steps.length).toBe(before + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('imageSize')
    const [bottom, upper, group] = doc.layers
    expect([bottom!.pixels.width, bottom!.pixels.height]).toEqual([10, 5])
    expect([upper!.pixels.width, upper!.pixels.height]).toEqual([10, 5])
    expect([upper!.mask!.pixels.width, upper!.mask!.pixels.height]).toEqual([10, 5])
    // a group keeps no pixels of its own
    expect(group!.pixels.width).toBe(0)
    expect(at(bottom!.pixels, 5, 2)).toEqual([200, 0, 0, 255])
    expect(at(upper!.pixels, 1, 2)).toEqual([0, 0, 255, 255])
    expect(at(upper!.pixels, 8, 2)[3]).toBe(0)
    // the flattened picture still composites the group and the mask
    expect(at(doc.flatten(), 1, 2)).toEqual([0, 0, 255, 255])

    // one undo step brings the size and every buffer back
    await edit(() => doc.undo())
    expect([doc.width, doc.height]).toEqual([40, 20])
    expect([upper!.mask!.pixels.width, upper!.pixels.width]).toEqual([40, 40])
    await edit(() => doc.redo())
    expect([doc.width, doc.height]).toEqual([10, 5])

    // without Keep proportions each side is its own
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-command-imageSize]')!)
    await waitFor(() => expect($('[data-pe-size-keep]')).not.toBeNull())
    await fireEvent.click($('[data-pe-size-keep]')!)
    await fireEvent.input($('[data-pe-size-width]')!, { target: { value: '30' } })
    expect($<HTMLInputElement>('[data-pe-size-height]')!.value).toBe('5')
    await fireEvent.click($('[data-pe-size-ok]')!)
    expect([doc.width, doc.height]).toEqual([30, 5])
  })

  it('the Image menu reads Adjustments ▸, the sizes, Image rotation ▸, then Remove background… and Recognize text…', async () => {
    const { $ } = mountEditor({ packs: [adjust, size, libraryPack(() => {})] })
    await clickMenu($, 'image')
    // each group's commands, the groups parted by the separators
    const groups = (menu: Element) => {
      const out: string[][] = [[]]
      for (const item of menu.querySelectorAll(
        ':scope > [data-command], :scope > [role="separator"]',
      ))
        if (item.getAttribute('role') === 'separator') out.push([])
        else out.at(-1)!.push(item.getAttribute('data-command')!.replace('image.image.', ''))
      return out
    }
    const top = await vi.waitFor(() => {
      const found = groups($('[data-pe-menu="image"]')!)
      if (found[0]![0] !== 'adjustments') throw new Error('the submenu rows are not drawn yet')
      return found
    })
    expect(top).toEqual([
      ['adjustments'],
      ['imageSize', 'upscale', 'canvasSize', 'fit-canvas'],
      ['image-rotation'],
      ['remove-background', 'recognise-text'],
      ['pixel-art'],
      ['libraryInsert'],
    ])
    for (const id of ['adjustments', 'image-rotation']) {
      const row = $(`[data-pe-${id}]`)!
      expect(row.getAttribute('aria-haspopup')).toBe('menu')
      expect(row.getAttribute('role')).toBe('menuitem')
    }
    expect($('[data-pe-adjustments]')!.textContent).toContain('Adjustments')
    expect($('[data-pe-image-rotation]')!.textContent).toContain('Image rotation')
    // Adjustments: Photoshop's order and groups, the shortcuts in the rows
    await openSubmenu($, 'adjustments')
    expect(groups($('[data-menubar-submenu]')!)).toEqual([
      ['brightnessContrast', 'levels', 'curves'],
      [
        'hueSaturation',
        'hslRanges',
        'temperatureTint',
        'colorBalance',
        'blackAndWhite',
        'photoFilter',
        'channelMixer',
      ],
      ['invertColors', 'threshold', 'gradientMap', 'selectiveColor'],
      ['desaturate'],
    ])
    expect($('[data-pe-command-levels]')!.textContent!.trim()).toBe('Levels… Ctrl+L')
    expect($('[data-pe-command-desaturate]')!.textContent!.trim()).toBe('Desaturate Ctrl+Shift+U')
    // Image rotation: the turns, then the flips
    await openSubmenu($, 'image-rotation')
    expect($('[data-pe-command-levels]')).toBeNull()
    expect(groups($('[data-menubar-submenu]')!)).toEqual([
      ['rotate-180', 'rotate-right', 'rotate-left', 'rotate-angle'],
      ['flip-horizontal', 'flip-vertical'],
    ])
  })

  it('canvas size extends and cuts every layer and mask about the anchor in one undo step', async () => {
    const doc = new PictureDoc(4, 2, solid(4, 2, [200, 0, 0, 255]))
    model.install(doc)
    model.addMask(doc)
    doc.target = 'pixels'
    doc.selection = new Uint8Array(8).fill(255)
    const before = doc.history.steps.length
    const { edit, $ } = mountEditor({ doc, packs: [size] })
    await clickMenu($, 'image')
    expect($('[data-pe-command-canvasSize]')!.textContent!.trim()).toBe('Canvas size… Ctrl+Alt+C')
    await fireEvent.click($('[data-pe-command-canvasSize]')!)
    await waitFor(() => expect($('[data-pe-canvas-width]')).not.toBeNull(), { timeout: 10_000 })
    expect($<HTMLInputElement>('[data-pe-canvas-width]')!.value).toBe('4')
    // the centre is the anchor at the start; the top-left one is chosen
    expect($('[data-pe-anchor="4"]')!.getAttribute('aria-checked')).toBe('true')
    await fireEvent.click($('[data-pe-anchor="0"]')!)
    await fireEvent.input($('[data-pe-canvas-width]')!, { target: { value: '6' } })
    await fireEvent.input($('[data-pe-canvas-height]')!, { target: { value: '3' } })
    await fireEvent.click($('[data-pe-canvas-ok]')!)
    expect([doc.width, doc.height]).toEqual([6, 3])
    const layer = doc.layers[0]!
    // the old picture at the top left, nothing scaled; the new area transparent, the mask's white
    expect(at(layer.pixels, 3, 1)).toEqual([200, 0, 0, 255])
    expect(at(layer.pixels, 4, 1)[3]).toBe(0)
    expect(at(layer.pixels, 0, 2)[3]).toBe(0)
    expect(at(layer.mask!.pixels, 5, 2)).toEqual([255, 255, 255, 255])
    // the selection moves with the picture
    expect([...doc.selection!]).toEqual([
      255, 255, 255, 255, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0,
    ])
    expect(doc.history.steps.length).toBe(before + 1)
    expect(doc.history.steps.at(-1)!.label).toBe('canvasSize')

    // a smaller canvas about the centre cuts the edges
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-command-canvasSize]')!)
    await waitFor(() => expect($('[data-pe-canvas-width]')).not.toBeNull())
    await fireEvent.input($('[data-pe-canvas-width]')!, { target: { value: '4' } })
    await fireEvent.input($('[data-pe-canvas-height]')!, { target: { value: '1' } })
    await fireEvent.click($('[data-pe-canvas-ok]')!)
    expect([doc.width, doc.height]).toEqual([4, 1])
    // columns 1 to 4 of row 1: red to the old edge, then the transparent extension
    expect(at(layer.pixels, 2, 0)).toEqual([200, 0, 0, 255])
    expect(at(layer.pixels, 3, 0)[3]).toBe(0)

    // undo brings back each size and every buffer
    await edit(() => doc.undo())
    expect([doc.width, doc.height]).toEqual([6, 3])
    await edit(() => doc.undo())
    expect([doc.width, doc.height]).toEqual([4, 2])
    expect([layer.pixels.width, layer.mask!.pixels.width]).toEqual([4, 4])
  })

  it('shrinking averages every pixel (halving steps), enlarging interpolates', () => {
    // a 1-pixel checkerboard: a skipping resize would keep black or white, ours keeps grey
    const check = blank(64, 64)
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++)
        check.data.set((x + y) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * 64 + x) * 4)
    const small = resizePixels(check, 8, 8)
    expect([small.width, small.height]).toEqual([8, 8])
    for (let i = 0; i < small.data.length; i += 4)
      expect(Math.abs(small.data[i]! - 128)).toBeLessThan(3)
    const big = resizePixels(solid(2, 1, [10, 20, 30, 255]), 6, 3)
    expect(at(big, 5, 2)).toEqual([10, 20, 30, 255])
  })
})

/** a picture with a text layer and a shape layer, their sources as the tools leave them */
function withSources() {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  const text = {
    spec: {
      value: 'Hi',
      x: 4,
      y: 6,
      size: 12,
      font: 'Arial',
      bold: false,
      color: '#000000',
      // the Text options: a 4 px stroke, a shadow 8 px right and 2 px up with a 3 px blur
      box: {
        extra: {
          strokeWidth: 4,
          shadow: true,
          shadowX: 8,
          shadowY: -2,
          shadowBlur: 3,
          shadowOpacity: 50,
        },
        css: '',
      },
    },
    box: [4, 6, 28, 21],
  } as unknown as TextSource
  const shape: ShapeSource = {
    geometry: { kind: 'rounded', box: [10, 5, 30, 25], radius: 4 },
    fill: '#ff0000',
    stroke: { color: '#000000', width: 2 },
  }
  doc.addLayer(blank(40, 30), 'Text').text = text
  doc.addLayer(blank(40, 30), 'Shape').shape = shape
  return { doc, text, shape, steps: doc.history.steps.length }
}

describe('Image size and the text and shape sources', () => {
  it('a resize that keeps the proportions scales the text and shape sources with the picture, in one step', () => {
    const { doc, text, shape, steps } = withSources()
    imageSize(doc, 80, 60)
    expect(doc.history.steps).toHaveLength(steps + 1)
    const scaledText = doc.layers[1]!.text!
    expect([scaledText.spec.x, scaledText.spec.y, scaledText.spec.size]).toEqual([8, 12, 24])
    // every length of its Text options too, so its next edit draws them as the resize did
    expect(scaledText.spec.box.extra).toEqual({
      strokeWidth: 8,
      shadow: true,
      shadowX: 16,
      shadowY: -4,
      shadowBlur: 6,
      shadowOpacity: 50,
    })
    expect(scaledText.box).toEqual([8, 12, 56, 42])
    // a shape stays a shape: its geometry and its stroke at the new size
    expect(doc.layers[2]!.shape).toEqual({
      geometry: { kind: 'rounded', box: [20, 10, 60, 50], radius: 8 },
      fill: '#ff0000',
      stroke: { color: '#000000', width: 4 },
    })
    doc.undo()
    expect([doc.width, doc.layers[1]!.text, doc.layers[2]!.shape]).toEqual([40, text, shape])
    expect(doc.layers[1]!.text).toBe(text)
    doc.redo()
    expect(doc.layers[1]!.text).toBe(scaledText)
    expect(doc.layers[2]!.shape!.stroke!.width).toBe(4)
  })

  it('a resize that changes the proportions keeps the text source and rasterizes the shapes, as before', () => {
    const { doc, text } = withSources()
    imageSize(doc, 80, 30)
    expect(doc.layers[1]!.text).toBe(text)
    expect(doc.layers[2]!.shape).toBeUndefined()
  })

  it('Keep proportions with the height typed: the height is the master, the sources still scale', async () => {
    // 100 × 300; height 200 makes the width 67 (66.7 rounded), whose own height would be 201
    const doc = new PictureDoc(100, 300, solid(100, 300, [255, 255, 255, 255]))
    const shape: ShapeSource = {
      geometry: { kind: 'rect', box: [0, 30, 60, 90] },
      fill: '#ff0000',
      stroke: null,
    }
    doc.addLayer(blank(100, 300), 'Shape').shape = shape
    const { $ } = mountEditor({ doc, packs: [size] })
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-command-imageSize]')!)
    await waitFor(() => expect($('[data-pe-size-height]')).not.toBeNull(), { timeout: 10_000 })
    await fireEvent.input($('[data-pe-size-height]')!, { target: { value: '200' } })
    expect($<HTMLInputElement>('[data-pe-size-width]')!.value).toBe('67')
    await fireEvent.click($('[data-pe-size-ok]')!)
    expect([doc.width, doc.height]).toEqual([67, 200])
    // a shape stays a shape, scaled by the height's factor (2/3)
    expect(doc.layers[1]!.shape!.geometry).toEqual({ kind: 'rect', box: [0, 20, 40, 60] })
  })

  it('a resize capped at the largest side is not uniform: the sources are handled as for one that changes the proportions', () => {
    // 3000 × 100 at 200 %: the width is capped at 4096, the height is 200
    const doc = new PictureDoc(3000, 100, blank(3000, 100))
    const shape: ShapeSource = {
      geometry: { kind: 'rect', box: [2500, 10, 2600, 60] },
      fill: '#ff0000',
      stroke: null,
    }
    doc.addLayer(blank(3000, 100), 'Shape').shape = shape
    imageSize(doc, 4096, 200, [200, 100])
    expect([doc.width, doc.height]).toEqual([4096, 200])
    expect(doc.layers[1]!.shape).toBeUndefined()
  })

  it('a text stroke scaled up keeps its width when drawn again and in a PSD (up to 250 px)', () => {
    const { doc } = withSources()
    // a 40 px stroke at 200 %
    ;(doc.layers[1]!.text!.spec.box.extra as Record<string, unknown>).strokeWidth = 40
    imageSize(doc, 80, 60)
    const scaled = doc.layers[1]!.text!
    expect(textExtra(scaled.spec.box.extra).strokeWidth).toBe(80)
    expect(JSON.stringify(textToPsd(scaled, doc.layers[1]!.pixels))).toContain('"outlineWidth":80')
  })

  it('Keep proportions: the check rounds as the dialog does (640 × 480, width 338 is 338 × 254, uniform)', async () => {
    // 480 × 338 / 640 is 253.5 (254); 480 × (338 / 640) is 253.49999999999997 (253)
    const doc = new PictureDoc(640, 480, solid(640, 480, [255, 255, 255, 255]))
    const shape: ShapeSource = {
      geometry: { kind: 'rect', box: [0, 0, 64, 48] },
      fill: '#ff0000',
      stroke: null,
    }
    doc.addLayer(blank(640, 480), 'Shape').shape = shape
    const { $ } = mountEditor({ doc, packs: [size] })
    await clickMenu($, 'image')
    await fireEvent.click($('[data-pe-command-imageSize]')!)
    await waitFor(() => expect($('[data-pe-size-width]')).not.toBeNull(), { timeout: 10_000 })
    await fireEvent.input($('[data-pe-size-width]')!, { target: { value: '338' } })
    expect($<HTMLInputElement>('[data-pe-size-height]')!.value).toBe('254')
    await fireEvent.click($('[data-pe-size-ok]')!)
    expect([doc.width, doc.height]).toEqual([338, 254])
    expect(doc.layers[1]!.shape).toBeDefined()
  })
})
