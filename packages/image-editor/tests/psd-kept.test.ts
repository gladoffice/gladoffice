// SPDX-License-Identifier: Apache-2.0
// What a PSD says that the editor does not draw or has no setting for goes back into the saved
// PSD as it was read (docs/spec/image-editor.md, What a file holds beside the picture).
import { readPsd, writePsdUint8Array, type Layer as PsdLayer, type Psd } from 'ag-psd'
import { describe, expect, it } from 'vitest'
import type { LayerData } from '../src/codec'
import { docFrom } from '../src/doc'
import { carried } from '../src/formats/carry'
import { decodePsd, encodePsd } from '../src/formats/psd'
import { forPsd, fromPsd } from '../src/layers/psd'
import { turnImage } from '../src/size/turn'
import { fitLayersToEditor } from '../src/size/fit-editor'
import { scaleSource } from '../src/size/scale-sources'
import { solid } from './harness'

const [W, H] = [40, 30]
const image = solid(W, H, [10, 20, 30, 255])
const px = (value: number) => ({ units: 'Pixels' as const, value })
const shown = { enabled: true, present: true, showInDialog: true }
const BLACK = { r: 0, g: 0, b: 0 }

/** `layers` opened, changed by `edit` and saved: what the file held, what it holds, what is said */
async function resaved(
  layers: PsdLayer[],
  edit: (layers: LayerData[]) => void = () => {},
  more: Partial<Psd> = {},
) {
  const file = writePsdUint8Array(
    { width: W, height: H, imageData: image, children: layers, ...more },
    { noBackground: true },
  )
  const opened = decodePsd(file)
  const ours = fromPsd(opened.layers)
  edit(ours)
  const bytes = carried(encodePsd(forPsd(ours), W, H, image), file)
  const read = (b: Uint8Array) => readPsd(b, { useImageData: true })
  const [was, now] = [read(file), read(bytes)]
  return { was, now, before: was.children![0]!, after: now.children![0]!, opened }
}
const pixels = (more: PsdLayer): PsdLayer => ({ name: 'a', imageData: image, ...more })

describe('layer effects', () => {
  const dropShadow = [
    {
      ...shown,
      color: BLACK,
      opacity: 0.5,
      angle: 30,
      distance: px(4),
      size: px(6),
      choke: px(40),
      noise: 0.2,
      blendMode: 'normal' as const,
      useGlobalLight: true,
    },
    { ...shown, color: { r: 200, g: 0, b: 0 }, opacity: 1, size: px(2), distance: px(9) },
  ]
  const effects: PsdLayer['effects'] = {
    dropShadow,
    stroke: [
      {
        ...shown,
        position: 'inside',
        fillType: 'color',
        color: { r: 9, g: 9, b: 9 },
        opacity: 1,
        size: px(2),
        blendMode: 'screen',
      },
    ],
    satin: { ...shown, size: px(3), color: BLACK, opacity: 0.5, angle: 10, distance: px(2) },
    bevel: { ...shown, enabled: false, size: px(3) },
  }

  it('go back as they were read, also what is not drawn or switched off', async () => {
    for (const layer of [
      pixels({ effects }),
      pixels({ effects: { ...effects, disabled: true } }),
      { name: 'g', children: [pixels({})], effects },
    ]) {
      const { before, after, opened } = await resaved([layer])
      expect(after.effects).toEqual(before.effects)
      expect(opened.loses).toEqual([])
      expect(opened.undrawn).toEqual(layer.effects!.disabled ? [] : ['effects'])
    }
  })

  it('a changed setting changes only itself', async () => {
    const { before, after } = await resaved([pixels({ effects })], ([layer]) => {
      layer!.style = { dropShadow: { ...layer!.style!.dropShadow!, angle: 90 } }
    })
    const [first, second] = before.effects!.dropShadow!
    expect(after.effects!.dropShadow).toEqual([
      { ...first, angle: 90, useGlobalLight: false },
      second,
    ])
    // the stroke was taken off
    expect(after.effects!.stroke ?? []).toEqual([])
    expect(after.effects!.satin).toEqual(before.effects!.satin)
  })

  it('an effect taken off takes every shown one of its kind with it', async () => {
    const off = { ...dropShadow[1]!, enabled: false }
    const { after } = await resaved(
      [pixels({ effects: { ...effects, dropShadow: [...dropShadow, off] } })],
      ([layer]) => delete layer!.style!.dropShadow,
    )
    expect(after.effects!.dropShadow!.map((e) => e.enabled)).toEqual([false])
  })

  it('an effect of one layer kept and of another lost is named once', async () => {
    const patternOverlay = { ...shown, pattern: { name: 'p', id: 'x' }, opacity: 1 }
    const { opened } = await resaved([pixels({ effects }), pixels({ effects: { patternOverlay } })])
    expect([opened.loses, opened.undrawn]).toEqual([['effects'], []])
  })

  it('a style given to a layer whose effects are switched off shows alone', async () => {
    const { after } = await resaved(
      [pixels({ effects: { ...effects, disabled: true } })],
      ([layer]) => (layer!.style = { colorOverlay: { color: '#ff0000', opacity: 50 } }),
    )
    expect(after.effects!.disabled).toBeFalsy()
    expect(after.effects!.solidFill![0]!.enabled).toBe(true)
    expect(Object.keys(after.effects!)).not.toContain('satin')
  })

  it('an effect with a pattern is named: the pattern is not in the saved file', async () => {
    const patternOverlay = { ...shown, pattern: { name: 'p', id: 'x' }, opacity: 1 }
    const { opened } = await resaved([pixels({ effects: { patternOverlay } })])
    expect(opened.loses).toEqual(['effects'])
  })
})

describe('type layers', () => {
  const text: PsdLayer['text'] = {
    text: 'Hello World\nsecond',
    transform: [2, 0, 0, 2, 5, 12],
    antiAlias: 'crisp',
    style: {
      font: { name: 'MyriadPro-Semibold' },
      fontSize: 6,
      tracking: 120,
      leading: 10,
      autoLeading: false,
      fillColor: { r: 1, g: 2, b: 3 },
    },
    styleRuns: [
      { length: 6, style: { strikethrough: true, fontCaps: 2, baselineShift: 3 } },
      { length: 12, style: { font: { name: 'MyriadPro-Regular' }, horizontalScale: 0.8 } },
    ],
    paragraphStyleRuns: [
      { length: 12, style: { justification: 'center', spaceAfter: 6 } },
      { length: 6, style: { justification: 'right' } },
    ],
  }
  const lettering = solid(W, H, [0, 0, 0, 0])
  lettering.data.set([1, 2, 3, 255], (10 * W + 8) * 4)
  const layer: PsdLayer = { name: 't', imageData: lettering, text }
  it('go back as they were read', async () => {
    const { before, after, opened } = await resaved([layer])
    expect(after.text).toEqual(before.text)
    expect([...opened.loses, ...opened.undrawn]).toEqual([])
  })

  it('a moved text only moves', async () => {
    const { before, after } = await resaved([layer], ([l]) => {
      const moved = solid(W, H, [0, 0, 0, 0])
      moved.data.set([1, 2, 3, 255], (12 * W + 11) * 4)
      l!.pixels = moved
    })
    expect(after.text).toEqual({ ...before.text, transform: [2, 0, 0, 2, 8, 14] })
  })

  it('a turned text only turns', async () => {
    const turn = (l: LayerData) => (l.text = { ...l.text!, transform: [0, 1, -1, 0, 17, 7] })
    const { before, after } = await resaved([layer], ([l]) => turn(l!))
    // about its anchor (5, 12)
    expect(after.text).toEqual({ ...before.text, transform: [0, 2, -2, 0, 5, 12] })
  })

  it('a text of a resized picture is scaled by its transform', async () => {
    const { before, after } = await resaved([layer], ([l]) => {
      l!.text = scaleSource(l!.text!, 1.5)
      const larger = solid(W, H, [0, 0, 0, 0])
      larger.data.set([1, 2, 3, 255], (15 * W + 12) * 4)
      l!.pixels = larger
    })
    expect(after.text).toEqual({ ...before.text, transform: [3, 0, 0, 3, 7.5, 18] })
  })

  it('a text turned into pixels is no type layer', async () => {
    const { after } = await resaved([layer], ([l]) => delete l!.text)
    expect(after.text).toBeUndefined()
  })
})

describe('the layers and the document', () => {
  it('a colour label, knockout, a lock in part and an empty layer stay', async () => {
    const { before, after, now, opened } = await resaved([
      pixels({ layerColor: 'red', knockout: true, protected: { transparency: true } }),
      { name: 'Retouch', opacity: 0.5 },
    ])
    expect(after).toMatchObject({ layerColor: 'red', knockout: true })
    expect(after.protected).toEqual(before.protected)
    expect(now.children![1]!.name).toBe('Retouch')
    expect(opened.undrawn).toEqual(['knockout'])
  })

  it("the editor's own lock and unlock win over the file's", async () => {
    const lock = { transparency: true, composite: true, position: true }
    const open = await resaved([pixels({ protected: lock })], ([l]) => delete l!.locked)
    expect(open.after.protected?.position ?? false).toBe(false)
    const shut = await resaved(
      [pixels({ protected: { transparency: true } })],
      ([l]) => (l!.locked = true),
    )
    expect(shut.after.protected).toMatchObject(lock)
  })

  const artboard = { rect: { top: 0, left: 0, bottom: 20, right: 20 }, presetName: 'iPhone' }
  const board = { name: 'Board', children: [pixels({})], artboard }
  it('an artboard stays until the picture is turned, flipped or cut, and comes back on undo', async () => {
    const { before, after, opened } = await resaved([board])
    expect(before.artboard).toBeDefined()
    expect(after.artboard).toEqual(before.artboard)
    expect(opened.undrawn).toEqual(['artboards'])
    const doc = docFrom({ pixels: image, layers: opened.layers, type: 'psd' }, 'Background')
    const saved = () => {
      const file = encodePsd(doc.layers, doc.width, doc.height, image)
      return readPsd(file, { useImageData: true }).children![0]!.artboard
    }
    for (const turn of ['flipH', 'flipV', 'half'] as const) {
      turnImage(doc, turn)
      expect(saved(), turn).toBeUndefined()
      doc.undo()
      expect(saved(), turn).toEqual(before.artboard)
      doc.redo()
      expect(saved(), turn).toBeUndefined()
      doc.undo()
    }
    turnImage(doc, 'half')
    turnImage(doc, 'half')
    doc.undo()
    expect(saved()).toBeUndefined()
  })

  it('the artboards of a picture that opens scaled down are named as lost', async () => {
    const [w, h] = [5000, 2]
    const wide = solid(w, h, [1, 2, 3, 255])
    const file = writePsdUint8Array({
      width: w,
      height: h,
      imageData: wide,
      children: [{ ...board, children: [{ name: 'a', imageData: wide }] }],
    })
    const opened = decodePsd(file)
    expect([opened.loses, opened.undrawn]).toEqual([['artboards'], []])
    const small = fitLayersToEditor(w, h, opened.layers)
    const saved = encodePsd(
      small.layers,
      small.width,
      small.height,
      solid(small.width, small.height, [1, 2, 3, 255]),
    )
    expect(readPsd(saved, { useImageData: true }).children![0]!.artboard).toBeUndefined()
  })

  it('a file of an empty layer, a fill and an adjustment opens as its picture', async () => {
    const { opened } = await resaved([
      { name: 'Retouch' },
      { name: 'fill', vectorFill: { type: 'color', color: BLACK } },
      { name: 'adjust', adjustment: { type: 'invert' } },
    ])
    expect(opened.layers.map((l) => l.name)).toEqual(['Background'])
    expect([...opened.layers[0]!.pixels.data.subarray(0, 4)]).toEqual([10, 20, 30, 255])
    expect(opened.loses).toEqual(['adjustments'])
    // boards of colour fills only: none is there to be kept
    const fill = { name: 'fill', vectorFill: { type: 'color' as const, color: BLACK } }
    const boards = (await resaved([{ ...board, children: [fill] }])).opened
    expect(boards.layers.map((l) => l.name)).toEqual(['Background'])
    expect([boards.loses, boards.undrawn]).toEqual([['adjustments'], []])
  })

  const imageResources = {
    globalAngle: 45,
    globalAltitude: 60,
    pixelAspectRatio: { aspect: 1.5 },
    gridAndGuidesInformation: {
      grid: { horizontal: 200, vertical: 100 },
      guides: [{ location: 2, direction: 'vertical' as const, color: { r: 255, g: 0, b: 9 } }],
    },
  }
  it('the light, the grid, the pixel shape and the guides stay', async () => {
    const { was, now, opened } = await resaved([pixels({})], undefined, { imageResources })
    const [a, b] = [was.imageResources!, now.imageResources!]
    expect([b.globalAngle, b.globalAltitude]).toEqual([45, 60])
    expect(b.pixelAspectRatio).toEqual(a.pixelAspectRatio)
    expect(a.gridAndGuidesInformation).toMatchObject(imageResources.gridAndGuidesInformation)
    expect(b.gridAndGuidesInformation).toEqual(a.gridAndGuidesInformation)
    expect([opened.loses, opened.undrawn]).toEqual([[], ['guides']])
  })

  it('the guides of a picture cut, turned or at another size are not kept', () => {
    const psd = { width: W, height: H, imageData: image, children: [pixels({})], imageResources }
    const file = writePsdUint8Array(psd)
    const { layers } = decodePsd(file)
    const saved = (bytes: Uint8Array, moved: boolean) =>
      readPsd(carried(bytes, file, false, moved), { useImageData: true }).imageResources!
        .gridAndGuidesInformation!
    const same = () => encodePsd(layers, W, H, image)
    expect(saved(same(), false).guides).toHaveLength(1)
    expect(saved(same(), true)).toMatchObject({ grid: { horizontal: 200 }, guides: [] })
    const small = solid(20, 15, [1, 2, 3, 255])
    const smaller = encodePsd([{ ...layers[0]!, pixels: small }], 20, 15, small)
    expect(saved(smaller, false)).toMatchObject({ grid: { horizontal: 200 }, guides: [] })
    // a picture that opens scaled down
    const wide = solid(5000, 2, [1, 2, 3, 255])
    const large = writePsdUint8Array({
      ...psd,
      width: 5000,
      height: 2,
      imageData: wide,
      children: [{ name: 'a', imageData: wide }],
    })
    const opened = decodePsd(large)
    expect([opened.loses, opened.undrawn]).toEqual([['guides'], []])
  })
})

describe('adjustment layers', () => {
  const channel = { a: 315, b: 345, c: 15, d: 45, hue: 40, saturation: 20, lightness: 0 }
  const stop = (color: { r: number; g: number; b: number }, location: number) => ({
    color,
    location,
    midpoint: 0.5,
  })
  const ALL: [NonNullable<PsdLayer['adjustment']>, boolean][] = [
    [
      {
        type: 'hue/saturation',
        master: { hue: 10, saturation: 5, lightness: 0 },
        reds: { ...channel, c: 30 },
      },
      true,
    ],
    [
      { type: 'hue/saturation', master: { hue: 10, saturation: 5, lightness: 0 }, reds: channel },
      false,
    ],
    [{ type: 'hue/saturation', master: { hue: 10, saturation: 5, lightness: 0 } }, false],
    [
      {
        type: 'gradient map',
        gradientType: 'solid',
        name: 'x',
        dither: true,
        reverse: true,
        smoothness: 1,
        colorStops: [stop(BLACK, 0), stop({ r: 200, g: 0, b: 60 }, 0.5), stop(BLACK, 1)],
        opacityStops: [
          { opacity: 1, location: 0, midpoint: 0.5 },
          { opacity: 1, location: 1, midpoint: 0.5 },
        ],
      },
      true,
    ],
    [
      {
        type: 'brightness/contrast',
        brightness: 50,
        contrast: 20,
        meanValue: 127,
        useLegacy: true,
        labColorOnly: false,
      },
      false,
    ],
    [{ type: 'photo filter', color: { l: 67, a: 32, b: 100 }, density: 25 }, true],
  ]

  it('go back as they were read, and one drawn in part is told', async () => {
    for (const [adjustment, inPart] of ALL) {
      const { before, after, opened } = await resaved([{ name: 'adjust', adjustment }, pixels({})])
      expect(after.adjustment).toEqual(before.adjustment)
      expect(opened.undrawn).toEqual(inPart ? ['adjustmentParts'] : [])
    }
  })

  it('a channel mixer no longer monochrome is saved as the editor shows it', async () => {
    const zero = { red: 0, green: 0, blue: 0, constant: 0 }
    const gray = { red: 40, green: 40, blue: 20, constant: 0 }
    const { after } = await resaved(
      [
        {
          name: 'adjust',
          adjustment: {
            type: 'channel mixer',
            monochrome: true,
            gray,
            red: zero,
            green: zero,
            blue: zero,
          },
        },
        pixels({}),
      ],
      ([layer]) => (layer!.adjustment!.values.monochrome = false),
    )
    expect(after.adjustment).toMatchObject({ monochrome: false, red: gray })
  })

  it('a new colour on a noise gradient map makes it a plain one', async () => {
    const noise = {
      type: 'gradient map',
      gradientType: 'noise',
      min: [0, 0, 0, 0],
      max: [1, 1, 1, 1],
    }
    const adjustment = noise as unknown as NonNullable<PsdLayer['adjustment']>
    const { before, after } = await resaved([{ name: 'a', adjustment }, pixels({})])
    expect(after.adjustment).toEqual(before.adjustment)
    const red = await resaved(
      [{ name: 'a', adjustment }, pixels({})],
      ([layer]) => (layer!.adjustment!.values.from = '#ff0000'),
    )
    expect(red.after.adjustment).toMatchObject({ gradientType: 'solid' })
  })

  it('a changed value changes only itself', async () => {
    const { before, after } = await resaved(
      [{ name: 'adjust', adjustment: ALL[0]![0] }, pixels({})],
      ([layer]) => (layer!.adjustment!.values.hue = 90),
    )
    const was = before.adjustment as { master: object }
    expect(after.adjustment).toEqual({ ...was, master: { ...was.master, hue: 90 } })
  })
})
