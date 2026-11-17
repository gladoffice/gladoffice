// SPDX-License-Identifier: Apache-2.0
// The picture editor's AI ops one by one (docs/spec/image-editor.md, AI): every adjustment
// and filter run through image_apply with values, and the select, layer and paint ops that
// agent.test.ts does not run, each checked on the pixels, the selection or the layers.
import { describe, expect, it, vi } from 'vitest'
import { ADJUSTMENTS, renderOf } from '../src/adjust/registry'
import { applyImageOps, type ApplyEnv } from '../src/agent'
import { FILTERS } from '../src/agent/catalog'
import { createPictureAgentSurface } from '../src/agent/surface'
import { PictureDoc } from '../src/doc'
import type { TextSpec } from '../src/text/commit'
import { blank } from '../src/pixels'
import { at, solid } from './harness'

// the app's picture library, as picture_search sees it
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
}

/** the values each filter op is given */
const FILTER_VALUES: Record<string, Record<string, unknown>> = {
  gaussianBlur: { radius: 3 },
  unsharpMask: { amount: 200, radius: 2, threshold: 0 },
  addNoise: { amount: 40 },
  reduceNoise: { strength: 10 },
  pixelate: { cellSize: 4 },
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

  // BUG (spec image-editor.md, AI: "Fill, gradient and shape paint the layer's pixels, never
  // its mask"): with the mask as the editor's paint target, the ops paint the mask in greys
  // (apply.ts rgbOf and doc.layer). Kept failing until the spec or the code is settled.
  it.fails(
    'fill, gradient and shape paint the pixels, not the mask, while the mask is the target',
    async () => {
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
    },
  )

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
})

describe('picture_search', () => {
  it('searches the picture library with the query, limit and kinds, and rejects an empty query', async () => {
    const doc = picture()
    const surface = createPictureAgentSurface({
      doc: () => doc,
      colors: () => ({ foreground: '#000000', background: '#ffffff' }),
      readsPictures: () => false,
      selectionChanged: () => {},
      finishPending: () => {},
      undo: () => doc.undo(),
    })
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
})
