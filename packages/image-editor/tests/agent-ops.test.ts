// SPDX-License-Identifier: Apache-2.0
// The image editor's AI ops one by one (docs/spec/image-editor.md, AI): every adjustment
// and filter run through image_apply with values, and the select, layer and paint ops that
// agent.test.ts does not run, each checked on the pixels, the selection or the layers.
import { describe, expect, it, vi } from 'vitest'
import { ADJUSTMENTS, renderOf } from '../src/adjust/registry'
import { applyImageOps, readImage, type ApplyEnv } from '../src/agent'
import {
  addFrame,
  delayOf,
  deleteFrames,
  flattenFrames,
  framesGroup,
  framesOf,
  makeAnimation,
  moveFrame,
  reorderFrames,
  setFrameDelay,
  setLoop,
} from '../src/animation/frames'
import { FILTERS } from '../src/agent/catalog'
import { createPictureAgentSurface } from '../src/agent/surface'
import { makeLayer, PictureDoc } from '../src/doc'
import type { Key } from '../src/i18n'
import { rotateByAngle, rotatedSize } from '../src/rotate/angle'
import { turnImage } from '../src/size/turn'
import type { TextSpec } from '../src/text/commit'
import { blank } from '../src/pixels'
import { at, solid } from './harness'

// the app's image library, as picture_search sees it
const searches: { query: string; options: Record<string, unknown> }[] = []
vi.mock('@gladoffice/templates/picture-library', () => ({
  pictureLibrary: {
    search: async (query: string, options: Record<string, unknown>) => {
      searches.push({ query, options })
      return [{ name: 'cat-001.webp', subject: 'cat', styles: ['photo'], aspect: 1.5 }]
    },
    url: (name: string) => name,
  },
}))

/** a 40 × 30 picture with colours that change along both axes */
function picture(): PictureDoc {
  const p = solid(40, 30, [0, 0, 0, 255])
  for (let y = 0; y < 30; y++)
    for (let x = 0; x < 40; x++)
      p.data.set([(x * 6) % 256, (y * 8) % 256, (x * y * 7) % 256, 255], (y * 40 + x) * 4)
  return new PictureDoc(40, 30, p)
}

const ok = async (doc: PictureDoc, ops: unknown[], env?: ApplyEnv) => {
  const result = await applyImageOps(doc, ops, env)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}

const copy = (p: { width: number; height: number; data: Uint8ClampedArray }) => {
  const out = blank(p.width, p.height)
  out.data.set(p.data)
  return out
}

/** `given` over `base` as the op reads its values: objects key by key, lists item by item */
function over(base: unknown, given: unknown): unknown {
  const object = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v)
  if (Array.isArray(given)) {
    const out = Array.isArray(base) ? [...base] : []
    given.forEach((v, i) => (out[i] = over(out[i], v)))
    return out
  }
  if (object(given) && object(base)) {
    const out = { ...base }
    for (const [k, v] of Object.entries(given)) out[k] = over(out[k], v)
    return out
  }
  return given === undefined ? base : given
}

/** the values each adjustment op is given: none of them its defaults */
const ADJUST_VALUES: Record<string, Record<string, unknown>> = {
  brightnessContrast: { brightness: 40, contrast: 20 },
  hueSaturation: { hue: 90, saturation: -30, lightness: 10 },
  curves: {
    curves: [
      [
        [0, 0],
        [128, 200],
        [255, 255],
      ],
    ],
  },
  invertColors: {},
  desaturate: {},
  levels: { channels: [{ black: 20, white: 200 }] },
  colorBalance: { midtones: [80, 0, -40], preserveLuminosity: false },
  blackAndWhite: { reds: 100, blues: 0 },
  threshold: { level: 100 },
  gradientMap: { colors: 'twoColors', from: '#ff0000', to: '#00ff00' },
  // further adjustments
  photoFilter: { color: '#0066ff', density: 60 },
  channelMixer: { red: { red: 0, green: 100, blue: 0, constant: 0 } },
  selectiveColor: { neutrals: { cyan: 0, magenta: 0, yellow: 0, black: 30 } },
  temperatureTint: { temperature: 60, tint: -20 },
  hslRanges: { master: { hue: 40, saturation: 0, lightness: 0 } },
}

/** the values each filter op is given */
const FILTER_VALUES: Record<string, Record<string, unknown>> = {
  gaussianBlur: { radius: 3 },
  unsharpMask: { amount: 200, radius: 2, threshold: 0 },
  addNoise: { amount: 40 },
  reduceNoise: { strength: 10 },
  pixelate: { cellSize: 4 },
  // further filters
  motionBlur: { angle: 30, blurDistance: 6 },
  highPass: { radius: 2 },
  median: { radius: 2 },
  emboss: { angle: 45, embossHeight: 2, amount: 150 },
  findEdges: {},
  removeScratches: { sensitivity: 100, maxSize: 2 },
  smoothSkin: { amount: 100, size: 2 },
  filmGrain: { amount: 60, size: 1 },
  vignette: { amount: 80, size: 20 },
  lightLeak: { amount: 100, angle: 180, variation: 3 },
  flare: { amount: 100, placeX: 60 },
  rainbow: { amount: 100, size: 40 },
  halation: { amount: 100, radius: 4, threshold: 0 },
  halftone: { cellSize: 6, inks: 'blackAndWhite' },
  glitch: { amount: 100, variation: 2 },
  pencilSketch: { radius: 4 },
  comic: { colorSteps: 3 },
}

describe('adjustment and filter ops', () => {
  it('every adjustment op changes the pixels inside the selection as its values say, in one undo step', async () => {
    expect(Object.keys(ADJUST_VALUES).sort()).toEqual(ADJUSTMENTS.map((d) => d.id).sort())
    for (const def of ADJUSTMENTS) {
      const doc = picture()
      const before = copy(doc.layers[0]!.pixels)
      await ok(doc, [{ op: 'selectRect', x: 0, y: 0, width: 20, height: 30 }])
      await ok(doc, [{ op: def.id, ...ADJUST_VALUES[def.id] }])
      // what the editor's own dialog would make from the same values
      const values = over(def.defaults(), ADJUST_VALUES[def.id])
      const expected = blank(40, 30)
      renderOf(def, values as never)(before, expected)
      const layer = doc.layers[0]!.pixels
      let changed = 0
      for (let y = 0; y < 30; y++)
        for (let x = 0; x < 40; x++) {
          if (x < 20) {
            expect(at(layer, x, y), `${def.id} ${x},${y}`).toEqual(at(expected, x, y))
            if (at(layer, x, y).join() !== at(before, x, y).join()) changed++
          } else expect(at(layer, x, y), `${def.id} outside`).toEqual(at(before, x, y))
        }
      expect(changed, def.id).toBeGreaterThan(50)
      expect(doc.history.steps.at(-1)!.label, def.id).toBe(def.name)
      doc.undo()
      expect([...doc.layers[0]!.pixels.data], def.id).toEqual([...before.data])
    }
  })

  it('invert colours, desaturate and threshold through the op give the exact colours', async () => {
    const doc = new PictureDoc(2, 1, solid(2, 1, [200, 100, 50, 128]))
    await ok(doc, [{ op: 'invertColors' }])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([55, 155, 205, 128])
    await ok(doc, [{ op: 'desaturate' }])
    const [r, g, b] = at(doc.layers[0]!.pixels, 1, 0)
    expect([r, g]).toEqual([b, b])
    await ok(doc, [{ op: 'threshold', level: 250 }])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 0, 0, 128])
  })

  it('every adjustment op with asLayer adds an adjustment layer holding its values', async () => {
    for (const def of ADJUSTMENTS) {
      const doc = picture()
      const before = copy(doc.layers[0]!.pixels)
      await ok(doc, [{ op: def.id, ...ADJUST_VALUES[def.id], asLayer: true }])
      const layer = doc.layers[1]!
      expect(layer.kind, def.id).toBe('adjustment')
      expect(layer.adjustment!.id).toBe(def.id)
      for (const [k, v] of Object.entries(ADJUST_VALUES[def.id]!))
        if (!Array.isArray(v)) expect(layer.adjustment!.values[k], `${def.id}.${k}`).toEqual(v)
      // the pixels below stay; the composite shows the adjustment
      expect([...doc.layers[0]!.pixels.data]).toEqual([...before.data])
      expect([...doc.flatten().data], def.id).not.toEqual([...before.data])
    }
  })

  it('every filter op filters the layer inside the selection with its values, in one undo step', async () => {
    expect(Object.keys(FILTER_VALUES).sort()).toEqual(FILTERS.map((f) => f.name).sort())
    for (const def of FILTERS) {
      const doc = picture()
      // Remove Scratches & Dust changes only marks: three thin lines, light on dark, dark on light
      if (def.name === 'removeScratches')
        for (const y of [5, 15, 25])
          for (let x = 0; x < 40; x++) {
            const p = doc.layers[0]!.pixels.data.subarray((y * 40 + x) * 4)
            p.set(p[0]! + p[1]! + p[2]! < 384 ? [255, 255, 255] : [0, 0, 0])
          }
      // Smooth Skin only skin colours: a light and a slightly darker one in squares
      if (def.name === 'smoothSkin')
        for (let i = 0; i < 1200; i++)
          doc.layers[0]!.pixels.data.set(
            (((i % 40) >> 1) + ((i / 80) >> 0)) % 2 ? [226, 178, 150] : [210, 162, 134],
            i * 4,
          )
      const before = copy(doc.layers[0]!.pixels)
      await ok(doc, [{ op: 'selectRect', x: 0, y: 0, width: 20, height: 30 }])
      await ok(doc, [{ op: def.name, ...FILTER_VALUES[def.name] }])
      const layer = doc.layers[0]!.pixels
      let changed = 0
      for (let y = 0; y < 30; y++)
        for (let x = 0; x < 40; x++)
          if (x >= 20) expect(at(layer, x, y), `${def.name} outside`).toEqual(at(before, x, y))
          else if (at(layer, x, y).join() !== at(before, x, y).join()) changed++
      expect(changed, def.name).toBeGreaterThan(50)
      // the same as the filter's own render with those values (noise aside: it is random)
      if (def.name !== 'addNoise') {
        const expected = blank(40, 30)
        def.render({ ...def.defaults(), ...FILTER_VALUES[def.name] } as never)(before, expected)
        expect(at(layer, 10, 10), def.name).toEqual(at(expected, 10, 10))
        expect(at(layer, 3, 25), def.name).toEqual(at(expected, 3, 25))
      }
      expect(doc.history.steps.at(-1)!.label, def.name).toBe(def.name)
      doc.undo()
      expect([...doc.layers[0]!.pixels.data], def.name).toEqual([...before.data])
    }
  })

  it('a pixelate op of a larger cell makes larger blocks', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'pixelate', cellSize: 8 }])
    const p = doc.layers[0]!.pixels
    expect(at(p, 0, 0)).toEqual(at(p, 7, 7))
    expect(at(p, 0, 0)).not.toEqual(at(p, 8, 0))
  })
})

describe('select ops', () => {
  it('selectAll selects every pixel and selectEllipse the ellipse in its box, adding or subtracting', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'selectAll' }])
    expect(doc.selection!.every((v) => v === 255)).toBe(true)
    await ok(doc, [{ op: 'selectEllipse', x: 0, y: 0, width: 20, height: 20 }])
    // the centre is in, the corner of the box and everything outside it are not
    expect(doc.selection![10 * 40 + 10]).toBe(255)
    expect(doc.selection![0]).toBe(0)
    expect(doc.selection![25 * 40 + 30]).toBe(0)
    await ok(doc, [{ op: 'selectEllipse', x: 20, y: 0, width: 20, height: 20, mode: 'add' }])
    expect(doc.selection![10 * 40 + 30]).toBe(255)
    expect(doc.selection![10 * 40 + 10]).toBe(255)
    await ok(doc, [{ op: 'selectEllipse', x: 0, y: 0, width: 20, height: 20, mode: 'subtract' }])
    expect(doc.selection![10 * 40 + 10]).toBe(0)
    expect(doc.selection![10 * 40 + 30]).toBe(255)
  })

  it('feather softens the selection edge and is rejected without a selection', async () => {
    const doc = picture()
    const none = await applyImageOps(doc, [{ op: 'feather', radius: 4 }])
    expect('failure' in none && none.failure.error).toMatch(/no selection/)
    await ok(doc, [{ op: 'selectRect', x: 10, y: 0, width: 30, height: 30 }])
    expect(doc.selection![15 * 40 + 10]).toBe(255)
    expect(doc.selection![15 * 40 + 8]).toBe(0)
    await ok(doc, [{ op: 'feather', radius: 4 }])
    const edge = doc.selection![15 * 40 + 10]!
    expect(edge).toBeGreaterThan(0)
    expect(edge).toBeLessThan(255)
    // just outside the old edge is now partly selected, far inside still fully
    expect(doc.selection![15 * 40 + 8]).toBeGreaterThan(0)
    expect(doc.selection![15 * 40 + 25]).toBe(255)
    expect(doc.selection![15 * 40 + 2]).toBe(0)
  })

  it('selectSubject with the cut-out model selects what the model keeps', async () => {
    const doc = picture()
    const env: ApplyEnv = {
      subject: async (p) =>
        Uint8Array.from({ length: p.width * p.height }, (_, q) => (q % p.width < 15 ? 255 : 0)),
    }
    await ok(doc, [{ op: 'selectSubject' }], env)
    expect(doc.selection![5 * 40 + 5]).toBe(255)
    expect(doc.selection![5 * 40 + 30]).toBe(0)
  })
})

describe('layer and paint ops', () => {
  it('activeLayer makes the next ops change that layer', async () => {
    const doc = picture()
    await ok(doc, [{ op: 'addLayer', name: 'Top', fill: '#00ff00' }])
    expect(doc.active).toBe(1)
    await ok(doc, [
      { op: 'activeLayer', layer: 0 },
      { op: 'fill', color: '#0000ff' },
    ])
    expect(doc.active).toBe(0)
    expect(at(doc.layers[0]!.pixels, 3, 3)).toEqual([0, 0, 255, 255])
    expect(at(doc.layers[1]!.pixels, 3, 3)).toEqual([0, 255, 0, 255])
    const missing = await applyImageOps(doc, [{ op: 'activeLayer', layer: 9 }])
    expect(missing).toMatchObject({ failure: { reason: 'target_not_found' } })
  })

  it('duplicateLayer copies the pixels above, deleteLayer removes the layer, mergeDown keeps the look', async () => {
    const doc = picture()
    const before = copy(doc.layers[0]!.pixels)
    await ok(doc, [
      { op: 'duplicateLayer', layer: 0 },
      { op: 'renameLayer', layer: 1, name: 'Copy' },
    ])
    expect(doc.layers).toHaveLength(2)
    expect(doc.active).toBe(1)
    expect([...doc.layers[1]!.pixels.data]).toEqual([...before.data])
    await ok(doc, [
      { op: 'addLayer', name: 'Half', fill: '#ffffff' },
      { op: 'setLayer', opacity: 50 },
    ])
    const look = copy(doc.flatten())
    await ok(doc, [{ op: 'mergeDown', layer: 2 }])
    expect(doc.layers).toHaveLength(2)
    for (const [x, y] of [
      [0, 0],
      [17, 9],
      [39, 29],
    ] as const) {
      const got = at(doc.flatten(), x, y)
      const want = at(look, x, y)
      for (let c = 0; c < 4; c++) expect(Math.abs(got[c]! - want[c]!)).toBeLessThanOrEqual(1)
    }
    await ok(doc, [{ op: 'deleteLayer', layer: 0 }])
    expect(doc.layers).toHaveLength(1)
    expect(doc.layers[0]!.name).toBe('Copy')
    doc.undo()
    expect(doc.layers).toHaveLength(2)
    expect([...doc.layers[0]!.pixels.data]).toEqual([...before.data])
  })

  it('gradient paints from one colour to the other inside the selection, linear and radial', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await ok(doc, [{ op: 'gradient', from: [0, 0], to: [39, 0], colors: ['#ff0000', '#0000ff'] }])
    const near = (got: number[], want: number[]) =>
      want.forEach((v, c) => expect(Math.abs(got[c]! - v)).toBeLessThanOrEqual(8))
    near(at(doc.layers[0]!.pixels, 0, 10), [255, 0, 0, 255])
    near(at(doc.layers[0]!.pixels, 39, 10), [0, 0, 255, 255])
    const [r, , b] = at(doc.layers[0]!.pixels, 20, 10)
    expect(r).toBeGreaterThan(90)
    expect(b).toBeGreaterThan(90)
    expect(doc.history.steps.at(-1)!.label).toBe('gradient')
    doc.undo()
    expect(at(doc.layers[0]!.pixels, 20, 10)).toEqual([255, 255, 255, 255])
    doc.redo()
    near(at(doc.layers[0]!.pixels, 39, 10), [0, 0, 255, 255])
    // radial, foreground to background by default, kept to the selection
    const radial = new PictureDoc(40, 30, solid(40, 30, [0, 255, 0, 255]))
    await ok(
      radial,
      [
        { op: 'selectRect', x: 0, y: 0, width: 20, height: 30 },
        { op: 'gradient', from: [10, 15], to: [20, 15], type: 'radial' },
      ],
      {
        colors: { foreground: '#000000', background: '#ffffff' },
      },
    )
    // dark at the centre, lighter outwards, white past the radius
    const grey = (x: number) => at(radial.layers[0]!.pixels, x, 15)[0]!
    expect(grey(10)).toBeLessThan(30)
    expect(grey(10)).toBeLessThan(grey(15))
    expect(grey(15)).toBeLessThan(grey(19))
    near(at(radial.layers[0]!.pixels, 0, 0), [255, 255, 255, 255])
    expect(at(radial.layers[0]!.pixels, 30, 15)).toEqual([0, 255, 0, 255])
  })

  // spec image-editor.md, AI: paint ops paint the layer's pixels, never its mask, even while
  // the mask is the user's paint target (owner decision, 2026-11-17)
  it('fill, gradient and shape paint the pixels, not the mask, while the mask is the target', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [0, 255, 0, 255]))
    await ok(doc, [{ op: 'addMask' }])
    doc.target = 'mask'
    await ok(doc, [
      { op: 'fill', color: '#000000' },
      { op: 'gradient', from: [0, 0], to: [39, 0], colors: ['#000000', '#000000'] },
      { op: 'shape', shape: 'rectangle', x: 0, y: 0, width: 10, height: 10, color: '#000000' },
    ])
    expect(at(doc.layers[0]!.mask!.pixels, 5, 15)[0]).toBe(255)
    expect(at(doc.layers[0]!.pixels, 5, 15)).toEqual([0, 0, 0, 255])
  })

  it('shape paints a filled rectangle or ellipse in its box', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await ok(doc, [
      { op: 'shape', shape: 'rectangle', x: 5, y: 5, width: 10, height: 10, color: '#ff0000' },
    ])
    expect(at(doc.layers[0]!.pixels, 5, 5)).toEqual([255, 0, 0, 255])
    expect(at(doc.layers[0]!.pixels, 14, 14)).toEqual([255, 0, 0, 255])
    expect(at(doc.layers[0]!.pixels, 15, 15)).toEqual([255, 255, 255, 255])
    expect(doc.history.steps.at(-1)!.label).toBe('shapes')
    await ok(doc, [{ op: 'shape', shape: 'ellipse', x: 20, y: 0, width: 20, height: 30 }], {
      colors: { foreground: '#0000ff', background: '#ffffff' },
    })
    expect(at(doc.layers[0]!.pixels, 30, 15)).toEqual([0, 0, 255, 255])
    expect(at(doc.layers[0]!.pixels, 20, 0)).toEqual([255, 255, 255, 255])
    doc.undo()
    expect(at(doc.layers[0]!.pixels, 30, 15)).toEqual([255, 255, 255, 255])
  })

  it('text hands its words, place, size, colour and effects to the text drawing, as one step', async () => {
    const doc = picture()
    const seen: TextSpec[] = []
    const env: ApplyEnv = {
      colors: { foreground: '#123456', background: '#ffffff' },
      text: async (d, spec) => {
        seen.push(spec)
        d.addLayer(solid(40, 30, [0, 0, 0, 0]), spec.value)
      },
    }
    await ok(
      doc,
      [
        {
          op: 'text',
          text: 'Hello',
          x: 4,
          y: 6,
          size: 20,
          bold: true,
          vertical: true,
          strokeWidth: 2,
          shadow: true,
        },
      ],
      env,
    )
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({
      x: 4,
      y: 6,
      value: 'Hello',
      size: 20,
      bold: true,
      color: '#123456',
      font: 'sans-serif',
    })
    expect(seen[0]!.box.extra).toEqual({ vertical: true, strokeWidth: 2, shadow: true })
    expect(doc.layers.map((l) => l.name)).toEqual(['Background', 'Hello'])
    expect(doc.history.size).toBe(1)
    doc.undo()
    expect(doc.layers).toHaveLength(1)
    // without the browser's text drawing (the command line) it says why
    const cli = await applyImageOps(doc, [{ op: 'text', text: 'x', x: 0, y: 0 }])
    expect('failure' in cli && cli.failure.error).toMatch(/needs/)
  })

  it('flip vertical and rotate left turn the picture through the op', async () => {
    const doc = new PictureDoc(4, 2, solid(4, 2, [0, 0, 0, 255]))
    doc.layers[0]!.pixels.data.set([255, 0, 0, 255], 0)
    await ok(doc, [{ op: 'flip', direction: 'vertical' }])
    expect(at(doc.layers[0]!.pixels, 0, 1)).toEqual([255, 0, 0, 255])
    expect(at(doc.layers[0]!.pixels, 0, 0)).toEqual([0, 0, 0, 255])
    await ok(doc, [{ op: 'rotate', direction: 'left' }])
    expect([doc.width, doc.height]).toEqual([2, 4])
    // turned anticlockwise: the bottom-left corner goes to the bottom-right
    expect(at(doc.layers[0]!.pixels, 1, 3)).toEqual([255, 0, 0, 255])
    expect(doc.history.steps.map((s) => s.label)).toEqual(['flipV', 'rotateLeft'])
  })

  it('rotate takes any angle as Image › Rotate by angle… does, and a multiple of 90° losslessly', async () => {
    const make = () => {
      const doc = new PictureDoc(20, 10, solid(20, 10, [255, 0, 0, 255]))
      const top = makeLayer(solid(20, 10, [0, 0, 255, 255]), 'Layer 2')
      top.mask = makeLayer(solid(20, 10, [0, 0, 0, 255]), '')
      doc.layers.push(top)
      return doc
    }
    const copies = (doc: PictureDoc) =>
      doc.layers
        .flatMap((l) => [l.pixels, ...(l.mask ? [l.mask.pixels] : [])])
        .map((p) => [p.width, p.height, ...p.data])
    // 30°: the same pixels as the dialog's code, the canvas grown to the turned bounds
    for (const angle of [30, -45]) {
      const doc = make()
      const by = make()
      const before = copies(doc)
      doc.selection = new Uint8Array(200).fill(255)
      by.selection = new Uint8Array(200).fill(255)
      const result = await ok(doc, [{ op: 'rotate', angle }])
      rotateByAngle(by, angle, 'x' as Key)
      expect([doc.width, doc.height]).toEqual(rotatedSize(20, 10, angle))
      expect(copies(doc)).toEqual(copies(by))
      expect(doc.selection).toEqual(by.selection)
      // transparent corners on the layers, white on the mask
      expect(at(doc.layers[0]!.pixels, 0, 0)[3]).toBe(0)
      expect(at(doc.layers[1]!.mask!.pixels, 0, 0)).toEqual([255, 255, 255, 255])
      expect(JSON.stringify(result)).toContain(`${doc.width} × ${doc.height}`)
      // one undo step that brings everything back
      expect(doc.history.steps.length).toBe(1)
      doc.undo()
      expect([doc.width, doc.height]).toEqual([20, 10])
      expect(copies(doc)).toEqual(before)
    }
    // 90°, −270° and 180°: the lossless turn, named as the Image menu's rows
    for (const [angle, turn, label] of [
      [90, 'right', 'rotateRight'],
      [-270, 'right', 'rotateRight'],
      [-90, 'left', 'rotateLeft'],
      [180, 'half', 'rotate180'],
    ] as const) {
      const doc = make()
      const by = make()
      await ok(doc, [{ op: 'rotate', angle }])
      turnImage(by, turn)
      expect(copies(doc)).toEqual(copies(by))
      expect(doc.history.steps.map((s) => s.label)).toEqual([label])
    }
    // any other angle is one step named as Rotate by angle…, in the user's language when the
    // host gives its late strings (English without them, as on the command line)
    const english = make()
    await ok(english, [{ op: 'rotate', angle: 30 }])
    expect(english.history.steps.map((s) => s.label)).toEqual(['Rotate by angle'])
    const named = make()
    await ok(named, [{ op: 'rotate', angle: 30 }], { late: (key) => `de:${key}` })
    expect(named.history.steps.map((s) => s.label)).toEqual(['de:rotateAngle'])
    // the old form still works
    const old = make()
    await ok(old, [{ op: 'rotate', direction: 'right' }])
    expect([old.width, old.height]).toEqual([10, 20])
  })

  it('rotate is rejected without direction or angle, or with both', async () => {
    for (const op of [
      { op: 'rotate' },
      { op: 'rotate', direction: 'left', angle: 30 },
      { op: 'rotate', angle: 400 },
    ]) {
      const doc = new PictureDoc(4, 2)
      const result = await applyImageOps(doc, [op])
      expect('failure' in result).toBe(true)
      expect([doc.width, doc.height]).toEqual([4, 2])
      expect(doc.history.steps.length).toBe(0)
    }
  })
})

describe('picture_search', () => {
  it('searches the image library with the query, limit and kinds, and rejects an empty query', async () => {
    const doc = picture()
    const surface = createPictureAgentSurface({
      doc: () => doc,
      colors: () => ({ foreground: '#000000', background: '#ffffff' }),
      readsPictures: () => false,
      selectionChanged: () => {},
      finishPending: () => {},
      undo: () => doc.undo(),
    })
    await surface.inspect({})
    await surface.beginRun({ runId: 'r', attachmentIds: [] })
    const run = (input: Record<string, unknown>) =>
      surface.execute({ runId: 'r', call: { id: 's', name: 'picture_search', input } } as never)
    const found = await run({ query: ' cat ', limit: 50, kinds: ['texture'] })
    expect(found.ok && JSON.parse(found.value.output as string)).toEqual({
      pictures: [{ name: 'cat-001.webp', subject: 'cat', styles: ['photo'], aspect: 1.5 }],
    })
    expect(searches.at(-1)).toEqual({ query: 'cat', options: { n: 20, kinds: ['texture'] } })
    const empty = await run({ query: '  ' })
    expect(empty.ok && empty.value.isError).toBe(true)
    // a search changes nothing
    expect(doc.history.size).toBe(0)
    surface.dispose()
  })

  it('picture_search keeps only pictures of the type', async () => {
    const doc = picture()
    const surface = createPictureAgentSurface({
      doc: () => doc,
      colors: () => ({ foreground: '#000000', background: '#ffffff' }),
      readsPictures: () => false,
      selectionChanged: () => {},
      finishPending: () => {},
      undo: () => doc.undo(),
    })
    const inspected = await surface.inspect({})
    const tool = inspected.ok
      ? inspected.value.manifest.tools.find((t) => t.name === 'picture_search')
      : undefined
    const properties = tool?.inputSchema.properties as Record<string, { enum?: string[] }>
    // the Type filter's nine choices
    expect(properties.type!.enum).toHaveLength(9)
    await surface.inspect({})
    await surface.beginRun({ runId: 'r', attachmentIds: [] })
    const run = (input: Record<string, unknown>) =>
      surface.execute({ runId: 'r', call: { id: 's', name: 'picture_search', input } } as never)
    await run({ query: 'cat', type: 'illustration' })
    expect(searches.at(-1)).toEqual({ query: 'cat', options: { n: 8, type: 'illustration' } })
    const bad = await run({ query: 'cat', type: 'watercolour' })
    expect(bad.ok && bad.value.isError).toBe(true)
    surface.dispose()
  })
})

describe('frames ops', () => {
  /** a 4 × 4 picture of three opaque layers: red, green, blue */
  const three = () => {
    const doc = new PictureDoc(4, 4, solid(4, 4, [255, 0, 0, 255]), '1')
    doc.addLayer(solid(4, 4, [0, 255, 0, 255]), '2')
    doc.addLayer(solid(4, 4, [0, 0, 255, 255]), '3')
    doc.history.clear()
    return doc
  }
  const animated = () => {
    const doc = three()
    makeAnimation(doc)
    doc.history.clear()
    return doc
  }
  /** what a frames op may change: the layers' order, names, groups, delays, skips, pixels and the loop */
  const state = (doc: PictureDoc) => ({
    layers: doc.layers.map((l) => ({
      name: l.name,
      kind: l.kind,
      parent: l.parent === undefined ? undefined : doc.layers.findIndex((p) => p.id === l.parent),
      visible: l.visible,
      delay: l.delay,
      anim: l.anim,
      pixel: at(l.pixels, 0, 0),
    })),
    frames: framesOf(doc.layers).map((f) => `${f.name}:${delayOf(f)}`),
    active: doc.active,
  })
  const frameNames = (doc: PictureDoc) => framesOf(doc.layers).map((f) => f.name)

  /** runs the op, checks its one step and that undo restores the picture; returns the doc after it */
  const once = async (doc: PictureDoc, op: Record<string, unknown>, label: string) => {
    const before = state(doc)
    await ok(doc, [op])
    const after = state(doc)
    expect(doc.history.size).toBe(1)
    expect(doc.history.steps[0]!.label).toBe(label)
    doc.undo()
    expect(state(doc)).toEqual(before)
    doc.redo()
    expect(state(doc)).toEqual(after)
    return doc
  }

  it('makeAnimation puts the top-level layers into a Frames group', async () => {
    const doc = await once(three(), { op: 'makeAnimation' }, 'makeAnimation')
    expect(framesGroup(doc.layers)).toMatchObject({
      kind: 'group',
      anim: { loop: 0 },
      name: 'Frames',
    })
    expect(frameNames(doc)).toEqual(['1', '2', '3'])
    const again = await applyImageOps(doc, [{ op: 'makeAnimation' }])
    expect('failure' in again && again.failure.error).toMatch(/animation already/)
  })

  it('setFrameDelay sets the given frames, or every frame', async () => {
    const doc = await once(
      animated(),
      { op: 'setFrameDelay', frames: [1, 3], ms: 250 },
      'stepFrameDelay',
    )
    expect(framesOf(doc.layers).map(delayOf)).toEqual([250, 100, 250])
    await ok(doc, [{ op: 'setFrameDelay', ms: 40 }])
    expect(framesOf(doc.layers).map(delayOf)).toEqual([40, 40, 40])
  })

  it('reorderFrames puts the frames in the new order', async () => {
    const doc = await once(
      animated(),
      { op: 'reorderFrames', order: [3, 1, 2] },
      'stepReorderFrames',
    )
    expect(frameNames(doc)).toEqual(['3', '1', '2'])
  })

  it('addFrame duplicates a frame with its delay right after it', async () => {
    const doc = animated()
    setFrameDelay(doc, [framesOf(doc.layers)[0]!], 300)
    doc.history.clear()
    await once(doc, { op: 'addFrame', after: 1 }, 'addFrame')
    expect(framesOf(doc.layers).map((f) => `${f.name}:${delayOf(f)}`)).toEqual([
      '1:300',
      '1:300',
      '2:100',
      '3:100',
    ])
    expect(doc.layers[doc.active]).toBe(framesOf(doc.layers)[1])
  })

  it('deleteFrame removes a frame and keeps the last one', async () => {
    const doc = await once(animated(), { op: 'deleteFrame', frame: 2 }, 'deleteFrame')
    expect(frameNames(doc)).toEqual(['1', '3'])
    await ok(doc, [{ op: 'deleteFrame', frame: 1 }])
    const last = await applyImageOps(doc, [{ op: 'deleteFrame', frame: 1 }])
    expect('failure' in last && last.failure.error).toMatch(/last frame stays/)
    expect(frameNames(doc)).toEqual(['3'])
  })

  it('setLoop sets how many times it plays', async () => {
    const doc = await once(animated(), { op: 'setLoop', plays: 3 }, 'stepLoop')
    expect(framesGroup(doc.layers)!.anim).toEqual({ loop: 3 })
  })

  it('flattenFrames dissolves the Frames group', async () => {
    const doc = await once(animated(), { op: 'flattenFrames' }, 'flattenFrames')
    expect(framesGroup(doc.layers)).toBeUndefined()
    expect(doc.layers.map((l) => l.name)).toEqual(['1', '2', '3'])
  })

  it('frames ops reject a still picture, missing frames and a bad order without changing it', async () => {
    const reject = async (
      doc: PictureDoc,
      op: Record<string, unknown>,
      error: RegExp,
      reason = 'op_rejected',
    ) => {
      const before = state(doc)
      const result = await applyImageOps(doc, [op])
      expect('failure' in result && result.failure).toMatchObject({
        reason,
        error: expect.stringMatching(error),
      })
      expect('failure' in result && result.failure.usage).toMatch(/^Usage: /)
      expect(state(doc)).toEqual(before)
      expect(doc.history.size).toBe(0)
    }
    for (const op of [
      { op: 'setFrameDelay', ms: 50 },
      { op: 'reorderFrames', order: [1] },
      { op: 'addFrame', after: 1 },
      { op: 'deleteFrame', frame: 1 },
      { op: 'setLoop', plays: 1 },
      { op: 'flattenFrames' },
    ])
      await reject(three(), op, /not an animation: run makeAnimation/)
    const doc = animated()
    await reject(
      doc,
      { op: 'setFrameDelay', frames: [4], ms: 50 },
      /frame 4 does not exist/,
      'target_not_found',
    )
    await reject(doc, { op: 'setFrameDelay', ms: 5 }, /out of range \(10 to 60000\)/)
    await reject(
      doc,
      { op: 'reorderFrames', order: [1, 1, 2] },
      /every frame number from 1 to 3 once/,
    )
    await reject(doc, { op: 'reorderFrames', order: [1, 2] }, /every frame number from 1 to 3 once/)
    await reject(doc, { op: 'addFrame', after: 0 }, /out of range/)
    await reject(doc, { op: 'setLoop', plays: 101 }, /out of range \(0 to 100\)/)
    await reject(doc, { op: 'deleteFrame' }, /frame: required/)
  })

  it("frame ops match the strip's actions", async () => {
    // each op on one picture, the frames.ts function the frame strip calls on a twin
    const cases: [Record<string, unknown>, (doc: PictureDoc) => void][] = [
      [
        { op: 'setFrameDelay', frames: [2], ms: 70 },
        (d) => setFrameDelay(d, [framesOf(d.layers)[1]!], 70),
      ],
      [{ op: 'setFrameDelay', ms: 1234 }, (d) => setFrameDelay(d, framesOf(d.layers), 1234)],
      [{ op: 'reorderFrames', order: [2, 3, 1] }, (d) => moveFrame(d, 0, 2)],
      [
        { op: 'reorderFrames', order: [3, 2, 1] },
        (d) => reorderFrames(d, [...framesOf(d.layers)].reverse()),
      ],
      [{ op: 'addFrame', after: 2 }, (d) => addFrame(d, framesOf(d.layers)[1]!)],
      [{ op: 'deleteFrame', frame: 3 }, (d) => deleteFrames(d, [framesOf(d.layers)[2]!])],
      [{ op: 'setLoop', plays: 1 }, (d) => setLoop(d, 1)],
      [{ op: 'flattenFrames' }, (d) => flattenFrames(d)],
    ]
    for (const [op, strip] of cases) {
      const ai = animated()
      const twin = animated()
      await ok(ai, [op])
      strip(twin)
      expect(state(ai), JSON.stringify(op)).toEqual(state(twin))
      expect(framesGroup(ai.layers)?.anim).toEqual(framesGroup(twin.layers)?.anim)
    }
    const ai = three()
    const twin = three()
    await ok(ai, [{ op: 'makeAnimation' }])
    makeAnimation(twin)
    expect(state(ai)).toEqual(state(twin))
  })

  it('image_read lists the frames, their delays, the skipped ones and the loop', async () => {
    const doc = animated()
    await ok(doc, [
      { op: 'setFrameDelay', frames: [2], ms: 250 },
      { op: 'setLayer', layer: 2, visible: false },
      { op: 'setLoop', plays: 3 },
    ])
    const text = readImage(doc)
    expect(text).toContain(
      'animation (Frames group #3), plays 3 times; frames in play order (number, layer, delay):',
    )
    expect(text).toContain('  1 #0 "1", 100 ms')
    expect(text).toContain('  2 #1 "2", 250 ms')
    expect(text).toContain('  3 #2 "3", 100 ms, skipped (hidden)')
    expect(readImage(doc, 'layers')).toContain('plays 3 times')
    expect(readImage(three())).not.toContain('animation')
  })
})
