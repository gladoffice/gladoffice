// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The strokes and outlines of image_apply (docs/spec/image-editor.md, AI → Strokes and
// outlines): brush, eraser and smudge along points, lasso, polygonal lasso and quick
// selection from points, and content-aware fill of the selection, each run by the tool's
// own code.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps, imageOpCatalogBody, inProcessFill, type ApplyEnv } from '../src/agent'
import { createPictureAgentSurface } from '../src/agent/surface'
import { drawnBrushMedia } from '../src/brush/draw-media'
import { BRUSH_FIELDS } from '../src/brush/fields'
import { BRUSH_PRESETS } from '../src/brush/presets'
import { en as lateEn } from '../src/late/locales/en'
import { en as mainEn } from '../src/locales/en'
import { PictureDoc } from '../src/doc'
import { paint } from '../src/packs/paint'
import { blank, type Pixels } from '../src/pixels'
import { bounds, combine, lassoMask, type SelectMode } from '../src/selection'
import type { ToolContext, ToolPointer } from '../src/tools/context'
import { polygonLasso } from '../src/tools/polygon-lasso'
import { quickSelect } from '../src/tools/quick-select'
import { opGroupTopics, readGuide } from '@gladoffice/platform/op-catalog'
import { at, boxMask, found, mountEditor, solid, stubBrowser } from './harness'

const ok = async (doc: PictureDoc, ops: unknown[], env: ApplyEnv = { fill: inProcessFill }) => {
  const result = await applyImageOps(doc, ops, env)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}
const same = (a: Uint8ClampedArray | Uint8Array, b: Uint8ClampedArray | Uint8Array) =>
  expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
const selected = (doc: PictureDoc, x: number, y: number) => doc.selection?.[y * doc.width + x] ?? 0

/** 80 × 30, every pixel its own colour: the editor fits it at 100 %, its top-left corner at (160, 135) */
function ramp(w = 80, h = 30): Pixels {
  const px = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) px.data.set([3 * x, 8 * y, 100, 255], (y * w + x) * 4)
  return px
}

/** 40 × 30: a slightly noisy red left half (x < 20), a blue right half */
function twoHalves(): Pixels {
  const px = blank(40, 30)
  for (let y = 0; y < 30; y++)
    for (let x = 0; x < 40; x++) {
      const n = ((x * 7 + y * 13) % 5) * 4
      px.data.set(x < 20 ? [200 + n, 30 + n, 30, 255] : [30, 40, 200 + n, 255], (y * 40 + x) * 4)
    }
  return px
}

const PATH: [number, number][] = [
  [10, 15],
  [24, 10],
  [40, 18],
  [60, 14],
]

describe('paint strokes', () => {
  beforeEach(stubBrowser)
  afterEach(() => vi.restoreAllMocks())

  /** the tool's stroke along PATH on the editor's canvas, with no smoothing */
  async function byHand(choose: ($: (s: string) => HTMLElement | null) => Promise<void>) {
    const { doc, $, unmount } = mountEditor({ doc: new PictureDoc(80, 30, ramp()), packs: [paint] })
    await choose($)
    const smoothing = await found<HTMLInputElement>($, '[data-pe-smoothing]', 5000)
    await fireEvent.input(smoothing, { target: { value: '0' } })
    const canvas = $('[data-pe-canvas]')!
    const event = ([x, y]: [number, number], buttons = 1) => ({
      clientX: 160 + x,
      clientY: 135 + y,
      button: 0,
      buttons,
      pointerId: 1,
    })
    await fireEvent.pointerDown(canvas, event(PATH[0]!))
    for (const p of PATH.slice(1)) await fireEvent.pointerMove(canvas, event(p))
    await fireEvent.pointerUp(canvas, event(PATH.at(-1)!, 0))
    expect(doc.history.steps).toHaveLength(1)
    // the next tool's keys go to the next editor only
    unmount()
    return doc.layers[0]!.pixels.data
  }
  const key = (k: string, group: string) => async ($: (s: string) => HTMLElement | null) => {
    await fireEvent.keyDown(document.body, { key: k, bubbles: true })
    await waitFor(
      () => expect($(`[data-pe-group="${group}"]`)!.getAttribute('aria-pressed')).toBe('true'),
      { timeout: 10_000 },
    )
  }

  it('brush, eraser and smudge paint the same pixels as the tools for the same stroke', async () => {
    const smudge = async ($: (s: string) => HTMLElement | null) => {
      await fireEvent.contextMenu($('[data-pe-group="blur"]')!)
      await vi.waitFor(() => expect($('[data-pe-flyout-tool="smudge"]')).not.toBeNull(), {
        timeout: 10_000,
      })
      await fireEvent.click($('[data-pe-flyout-tool="smudge"]')!)
    }
    for (const [op, choose] of [
      // the brush is the tool the editor starts with
      [
        'brush',
        async ($: (s: string) => HTMLElement | null) =>
          expect($('[data-pe-group="brush"]')!.getAttribute('aria-pressed')).toBe('true'),
      ],
      ['eraser', key('e', 'eraser')],
      ['smudge', smudge],
    ] as const) {
      const tool = await byHand(choose)
      const agent = new PictureDoc(80, 30, ramp())
      await ok(agent, [{ op, points: PATH }])
      same(agent.layers[0]!.pixels.data, tool)
      expect(
        agent.layers[0]!.pixels.data.some((v, i) => v !== ramp().data[i]),
        op,
      ).toBe(true)
      expect(agent.history.steps.at(-1)!.label, op).toBe(op)
      agent.undo()
      same(agent.layers[0]!.pixels.data, ramp().data)
    }
  }, 30_000)

  it('brush with a tip and taper paints as the tool with the same options', async () => {
    const set = async ($: (s: string) => HTMLElement | null, field: string, value: string) =>
      fireEvent.input(await found<HTMLInputElement>($, `[data-pe-${field}]`, 5000), {
        target: { value },
      })
    const tool = await byHand(async ($) => {
      // the options bar's Brush settings, its fields in the Shape & taper section
      await fireEvent.click($('[data-pe-brush-settings]')!)
      await set($, 'roundness', '30')
      await set($, 'angle', '90')
      await set($, 'taper-start', '6')
      await set($, 'taper-end', '12')
      await fireEvent.click(
        await found<HTMLInputElement>($, '[data-pe-angle-follows-stroke]', 5000),
      )
    })
    const agent = new PictureDoc(80, 30, ramp())
    await ok(agent, [
      {
        op: 'brush',
        points: PATH,
        tip: { roundness: 30, angle: 90, angleFollowsStroke: true },
        dynamics: { taperStart: 6, taperEnd: 12 },
      },
    ])
    same(agent.layers[0]!.pixels.data, tool)
    // and not as the round brush paints
    const round = new PictureDoc(80, 30, ramp())
    await ok(round, [{ op: 'brush', points: PATH }])
    expect(Buffer.from(round.layers[0]!.pixels.data).equals(Buffer.from(tool))).toBe(false)
  }, 30_000)

  it('a brush op with a preset paints as the tool with that preset chosen', async () => {
    // jsdom decodes no WebP: the tool's tip and paper are the drawn ones the files hold
    await drawnBrushMedia('charcoal')
    await drawnBrushMedia('smooth')
    const tool = await byHand(async ($) => {
      await fireEvent.click(await found($, '[data-pe-brush-preset]', 5000))
      await fireEvent.click(await found($, '[data-pe-preset="charcoal"]', 5000))
      await vi.waitFor(() => expect($('[data-pe-preset-picker]')).toBeNull())
    })
    const agent = new PictureDoc(80, 30, ramp())
    // the tool's tip and paper load on first use; the op loads them itself
    await ok(agent, [{ op: 'brush', points: PATH, preset: 'charcoal' }], {
      fill: inProcessFill,
      brushMedia: drawnBrushMedia,
    })
    const round = new PictureDoc(80, 30, ramp())
    await ok(round, [{ op: 'brush', points: PATH }])
    expect(Buffer.from(round.layers[0]!.pixels.data).equals(Buffer.from(tool))).toBe(false)
    same(agent.layers[0]!.pixels.data, tool)
  }, 30_000)

  it('an eraser op with preset round erases as the Eraser tool on Round', async () => {
    const named = new PictureDoc(80, 30, ramp())
    await ok(named, [{ op: 'eraser', points: PATH, preset: 'round' }])
    const plain = new PictureDoc(80, 30, ramp())
    await ok(plain, [{ op: 'eraser', points: PATH }])
    same(named.layers[0]!.pixels.data, plain.layers[0]!.pixels.data)
  })

  it('a point without a pressure is at full pressure beside one with a pressure', async () => {
    const width = async (points: number[][]) => {
      const doc = new PictureDoc(120, 60, solid(120, 60, [255, 255, 255, 255]))
      await ok(doc, [{ op: 'brush', points, size: 30, color: '#000000' }])
      const column = (x: number) =>
        Array.from({ length: 60 }, (_, y) => doc.layers[0]!.pixels.data[(y * 120 + x) * 4]!).filter(
          (v) => v < 128,
        ).length
      return [column(20), column(60), column(100)]
    }
    const [a, b, c] = await width([
      [20, 30],
      [60, 30, 0],
      [100, 30],
    ])
    expect(b).toBeLessThan(a! / 2)
    expect(c).toBeGreaterThan(b! * 2)
  })

  it('a rejected batch leaves the paper as it was, and Undo takes a stroke paper back', async () => {
    const doc = new PictureDoc(40, 20, ramp())
    const bad = await applyImageOps(
      doc,
      [
        {
          op: 'brush',
          points: [
            [5, 5],
            [30, 10],
          ],
          texture: { paper: 'xuan' },
        },
        { op: 'brush', points: 'nope' },
      ],
      { fill: inProcessFill, brushMedia: drawnBrushMedia },
    )
    expect('failure' in bad || 'errors' in bad).toBe(true)
    expect(doc.paper).toBe('smooth')
    await ok(
      doc,
      [
        {
          op: 'brush',
          points: [
            [5, 5],
            [30, 10],
          ],
          texture: { paper: 'xuan' },
        },
      ],
      {
        fill: inProcessFill,
        brushMedia: drawnBrushMedia,
      },
    )
    expect(doc.paper).toBe('xuan')
    doc.history.undo()
    expect(doc.paper).toBe('smooth')
  })

  it('the guide lists every preset and every field with its UI label', () => {
    const paintGuide = readGuide(opGroupTopics(imageOpCatalogBody()), { topic: 'paint' }).output
    for (const p of BRUSH_PRESETS) {
      expect(paintGuide).toContain(`${p.id} (${lateEn[p.name]})`)
    }
    for (const f of BRUSH_FIELDS) {
      const label = f.section === 'bar' ? mainEn[f.label] : lateEn[f.label]
      expect(paintGuide, f.path).toContain(`the app's ${label}`)
    }
  })

  it('tip and dynamics reject unknown fields and out-of-range values', async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    const points = [
      [5, 5],
      [30, 20],
    ]
    for (const [extra, why] of [
      [{ tip: { shape: 'fan' } }, /tip\.shape: expected one of round, flat, bristle/],
      [{ tip: { roundness: 0 } }, /tip\.roundness: 0 is out of range/],
      [{ tip: { angle: 270 } }, /tip\.angle: 270 is out of range/],
      [{ tip: { grain: 1 } }, /grain/],
      [{ dynamics: { taperEnd: -1 } }, /dynamics\.taperEnd: -1 is out of range/],
      [{ dynamics: { flow: 50 } }, /flow/],
      [{ tip: 'flat' }, /tip: expected an object/],
    ] as const)
      expect(
        await applyImageOps(doc, [{ op: 'eraser', points, ...extra }]),
        JSON.stringify(extra),
      ).toMatchObject({ failure: { index: 0, error: expect.stringMatching(why) } })
    same(doc.layers[0]!.pixels.data, twoHalves().data)
    await ok(doc, [
      { op: 'smudge', points, tip: { shape: 'flat' }, dynamics: { taperStart: 4 } },
      { op: 'eraser', points, tip: { shape: 'bristle', angleFollowsStroke: true } },
    ])
  })

  it('brush paints its colour and opacity inside the selection only', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    doc.selection = boxMask(40, 30, [0, 0, 20, 30])
    await ok(doc, [
      {
        op: 'brush',
        points: [
          [5, 15],
          [35, 15],
        ],
        color: '#ff0000',
        size: 6,
        hardness: 100,
        opacity: 50,
      },
    ])
    const p = doc.layers[0]!.pixels
    // half red over white inside the selection, untouched outside it and off the path
    expect(at(p, 10, 15)).toEqual([255, 128, 128, 255])
    expect(at(p, 30, 15)).toEqual([255, 255, 255, 255])
    expect(at(p, 10, 25)).toEqual([255, 255, 255, 255])
    // the foreground colour by default
    const fg = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
    await ok(fg, [{ op: 'brush', points: [[20, 15]], size: 4, hardness: 100 }], {
      colors: { foreground: '#0000ff', background: '#ffffff' },
    })
    expect(at(fg.layers[0]!.pixels, 20, 15)).toEqual([0, 0, 255, 255])
  })

  it('eraser makes the path transparent and undo brings it back', async () => {
    const doc = new PictureDoc(40, 30, solid(40, 30, [10, 200, 30, 255]))
    const result = await ok(doc, [
      {
        op: 'eraser',
        points: [
          [5, 10],
          [35, 10],
        ],
        size: 6,
        hardness: 100,
      },
    ])
    const p = doc.layers[0]!.pixels
    expect(at(p, 20, 10)[3]).toBe(0)
    expect(at(p, 20, 20)).toEqual([10, 200, 30, 255])
    expect(result.summary[0]).toMatch(/^eraser on #0, box /)
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'eraser' })
    doc.undo()
    expect(at(p, 20, 10)).toEqual([10, 200, 30, 255])
    // a soft half-opacity eraser leaves half the alpha on the path
    await ok(doc, [{ op: 'eraser', points: [[20, 10]], size: 6, hardness: 100, opacity: 50 }])
    expect(at(p, 20, 10)[3]).toBe(128)
  })

  it('smudge drags the colour under the first point along the path', async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    await ok(doc, [
      {
        op: 'smudge',
        points: [
          [10, 15],
          [30, 15],
        ],
        size: 8,
        strength: 90,
      },
    ])
    // the blue half took red where the stroke passed, not away from it
    expect(at(doc.layers[0]!.pixels, 24, 15)[0]).toBeGreaterThan(100)
    expect(at(doc.layers[0]!.pixels, 30, 5)).toEqual(at(twoHalves(), 30, 5))
  })
})

/** the least a selection tool needs of the editor */
function context(doc: PictureDoc, size = 4): ToolContext {
  return {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors: { foreground: '#000000', background: '#ffffff' },
    brush: { size, opacity: 100, hardness: 100, smoothing: 0, strength: 50 },
    busy: false,
    hold(this: { busy: boolean }) {
      this.busy = true
    },
    release(this: { busy: boolean }) {
      this.busy = false
    },
    select: (m: Uint8Array, mode: SelectMode) => {
      const next = combine(doc.selection, m, mode)
      doc.selection = bounds(next, doc.width, doc.height) ? next : null
    },
    setSelection: (m: Uint8Array | null) => (doc.selection = m),
    draw() {},
    recomposite() {},
    snapshot: () => doc.flatten(),
  } as unknown as ToolContext
}
const p = (x: number, y: number, extra: Partial<ToolPointer> = {}): ToolPointer => ({
  x,
  y,
  sx: x,
  sy: y,
  pressure: 1,
  pointerType: 'mouse',
  button: 0,
  buttons: 1,
  shift: false,
  alt: false,
  mod: false,
  clicks: 1,
  points: [{ x, y, pressure: 1 }],
  ...extra,
})

describe('path selections', () => {
  const TRIANGLE: [number, number][] = [
    [4, 4],
    [36, 6],
    [18, 26],
  ]

  it('lasso and polygonal lasso select the outline as the tools do, with add and subtract', async () => {
    // the Polygonal lasso by hand: three clicks and a double-click
    const tool = new PictureDoc(40, 30, twoHalves())
    const handler = polygonLasso(context(tool))
    for (const [x, y] of TRIANGLE) handler.down(p(x, y))
    handler.down(p(...TRIANGLE[2]!, { clicks: 2 }))
    for (const op of ['selectPolygon', 'selectLasso']) {
      const doc = new PictureDoc(40, 30, twoHalves())
      await ok(doc, [{ op, points: TRIANGLE }])
      same(doc.selection!, tool.selection!)
      same(doc.selection!, lassoMask(40, 30, TRIANGLE))
      expect(selected(doc, 18, 12)).toBe(255)
      expect(selected(doc, 2, 25)).toBe(0)
    }
    // add a box at the bottom left, then take the triangle's tip away
    const doc = new PictureDoc(40, 30, twoHalves())
    await ok(doc, [
      { op: 'selectLasso', points: TRIANGLE },
      {
        op: 'selectPolygon',
        points: [
          [0, 20],
          [8, 20],
          [8, 30],
          [0, 30],
        ],
        mode: 'add',
      },
      {
        op: 'selectLasso',
        points: [
          [10, 18],
          [30, 18],
          [20, 30],
        ],
        mode: 'subtract',
      },
    ])
    expect(selected(doc, 3, 25)).toBe(255)
    expect(selected(doc, 18, 12)).toBe(255)
    expect(selected(doc, 18, 23)).toBe(0)
    // no pixel changed
    same(doc.layers[0]!.pixels.data, twoHalves().data)
  })

  it('quick selection grows from the seed points as the tool does and stops at the edge', async () => {
    const tool = new PictureDoc(40, 30, twoHalves())
    const handler = quickSelect(context(tool, 6))
    handler.down(p(5, 15))
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => {})
    handler.move(p(12, 18))
    handler.up(p(12, 18))
    vi.unstubAllGlobals()
    const doc = new PictureDoc(40, 30, twoHalves())
    const result = await ok(doc, [
      {
        op: 'quickSelect',
        points: [
          [5, 15],
          [12, 18],
        ],
        size: 6,
      },
    ])
    same(doc.selection!, tool.selection!)
    // the whole red half, none of the blue
    let red = 0
    let blue = 0
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 40; x++) {
        if (!selected(doc, x, y)) continue
        if (x < 20) red++
        else blue++
      }
    expect([red, blue]).toEqual([20 * 30, 0])
    expect(result.summary[0]).toMatch(/quick selection/)
    // add the blue half from one seed point
    await ok(doc, [{ op: 'quickSelect', points: [[30, 10]], mode: 'add' }])
    expect(bounds(doc.selection!, 40, 30)).toEqual([0, 0, 40, 30])
    // sampleAll reads the visible picture under an empty layer
    const layered = new PictureDoc(40, 30, twoHalves())
    await ok(layered, [
      { op: 'addLayer' },
      { op: 'quickSelect', points: [[30, 10]], sampleAll: true },
    ])
    expect(selected(layered, 35, 20)).toBe(255)
    expect(selected(layered, 5, 20)).toBe(0)
  })

  it('a selection op alone is one undo step named after its tool', async () => {
    for (const [op, label] of [
      ['selectLasso', 'lasso'],
      ['selectPolygon', 'lassoPolygon'],
      ['quickSelect', 'quickSelect'],
    ]) {
      const doc = new PictureDoc(40, 30, twoHalves())
      // a selection the user made with a tool (its own step)
      doc.selection = boxMask(40, 30, [30, 0, 40, 5])
      doc.selectionStep('selectRect')
      const before = doc.selection
      const result = await ok(doc, [{ op, points: TRIANGLE }])
      expect(result.changed, op).toBe(true)
      expect(doc.history.steps, op).toHaveLength(2)
      expect(doc.history.steps[1], op).toMatchObject({ prefix: 'AI', label })
      expect(selected(doc, 18, 12), op).toBe(255)
      doc.undo()
      expect(doc.selection, op).toBe(before)
      doc.redo()
      expect(selected(doc, 18, 12), op).toBe(255)
    }
  })
})

describe('content-aware fill', () => {
  /** an even green field with a dark square object at (14..22, 10..18) */
  function field(): Pixels {
    const px = solid(40, 30, [120, 160, 90, 255])
    for (let y = 10; y < 18; y++)
      for (let x = 14; x < 22; x++) px.data.set([20, 20, 20, 255], (y * 40 + x) * 4)
    return px
  }

  it('content-aware fill fills the selection from the rest of the picture', async () => {
    const doc = new PictureDoc(40, 30, field())
    doc.selection = boxMask(40, 30, [12, 8, 24, 20])
    const result = await ok(doc, [{ op: 'contentAwareFill' }])
    expect(at(doc.layers[0]!.pixels, 18, 14)).toEqual([120, 160, 90, 255])
    expect(doc.history.steps.at(-1)).toMatchObject({ prefix: 'AI', label: 'contentAwareFill' })
    expect(result.summary[0]).toMatch(/^contentAwareFill on #0, box /)
    // the selection stays; undo brings the object back
    expect(selected(doc, 18, 14)).toBe(255)
    doc.undo()
    expect(at(doc.layers[0]!.pixels, 18, 14)).toEqual([20, 20, 20, 255])
  })

  it('content-aware fill with expand leaves no halo of a soft selection', async () => {
    // a selection that covers the object's middle fully and its rim only faintly
    const soft = new Uint8Array(40 * 30)
    for (let y = 10; y < 18; y++)
      for (let x = 14; x < 22; x++)
        soft[y * 40 + x] = x > 14 && x < 21 && y > 10 && y < 17 ? 255 : 40
    const plain = new PictureDoc(40, 30, field())
    plain.selection = soft
    await ok(plain, [{ op: 'contentAwareFill' }])
    // without expand the rim keeps most of the dark object
    expect(at(plain.layers[0]!.pixels, 14, 14)[1]).toBeLessThan(80)
    const grown = new PictureDoc(40, 30, field())
    grown.selection = soft
    await ok(grown, [{ op: 'contentAwareFill', expand: 2 }])
    for (let y = 8; y < 20; y++)
      for (let x = 12; x < 24; x++)
        expect(at(grown.layers[0]!.pixels, x, y), `${x}, ${y}`).toEqual([120, 160, 90, 255])
  })

  it('content-aware fill after select subject removes the object', async () => {
    const doc = new PictureDoc(40, 30, field())
    // the stub cut-out model finds the dark square, with a soft edge
    const subject = async (pic: Pixels) => {
      const mask = new Uint8Array(pic.width * pic.height)
      for (let q = 0; q < mask.length; q++) if (pic.data[q * 4 + 1]! < 100) mask[q] = 255
      return mask
    }
    await ok(
      doc,
      [{ op: 'selectSubject' }, { op: 'contentAwareFill', expand: 2 }, { op: 'selectNone' }],
      { subject, fill: inProcessFill },
    )
    const p = doc.layers[0]!.pixels
    for (let q = 0; q < 40 * 30; q++) expect(p.data[q * 4 + 1], `pixel ${q}`).toBe(160)
    expect(doc.history.steps).toHaveLength(1)
    expect(doc.history.steps[0]).toMatchObject({ prefix: 'AI', label: 'selectSubject' })
  })
})

describe('bounded work', () => {
  it('a distant path point is cut to the picture, so the stroke stays bounded and paints the same', async () => {
    const started = performance.now()
    // a stroke toward a point far away paints what the part inside the picture paints:
    // from (10, 10) at 45° the brush (radius 8) leaves the grown picture at y = 38
    const far = new PictureDoc(40, 30, twoHalves())
    await ok(far, [
      {
        op: 'brush',
        points: [
          [10, 10],
          [1e9, 1e9],
        ],
        size: 16,
        color: '#00ff00',
      },
    ])
    const near = new PictureDoc(40, 30, twoHalves())
    await ok(near, [
      {
        op: 'brush',
        points: [
          [10, 10],
          [38, 38],
        ],
        size: 16,
        color: '#00ff00',
      },
    ])
    same(far.layers[0]!.pixels.data, near.layers[0]!.pixels.data)
    // a segment with both ends far outside that crosses the picture paints across it
    const across = new PictureDoc(40, 30, twoHalves())
    await ok(across, [
      {
        op: 'eraser',
        points: [
          [-1e9, 15],
          [1e9, 15],
        ],
        size: 4,
        hardness: 100,
      },
    ])
    expect(at(across.layers[0]!.pixels, 20, 15)[3]).toBe(0)
    expect(at(across.layers[0]!.pixels, 20, 25)[3]).toBe(255)
    // the pen lifts where the path leaves the picture: no line from where it left to where it came back
    const lifted = new PictureDoc(40, 30, twoHalves())
    await ok(lifted, [
      {
        op: 'eraser',
        points: [
          [20, 5],
          [20, -1e9],
          [-1e9, 15],
          [5, 15],
        ],
        size: 4,
        hardness: 100,
      },
    ])
    const l = lifted.layers[0]!.pixels
    expect([at(l, 20, 2)[3], at(l, 2, 15)[3], at(l, 10, 6)[3]]).toEqual([0, 0, 255])
    // the same for quick selection and the retouch strokes
    const quick = new PictureDoc(40, 30, twoHalves())
    await ok(quick, [
      {
        op: 'quickSelect',
        points: [
          [5, 15],
          [-1e9, -1e9],
        ],
      },
    ])
    expect(selected(quick, 10, 10)).toBe(255)
    const toned = new PictureDoc(40, 30, twoHalves())
    await ok(toned, [
      {
        op: 'tone',
        mode: 'burn',
        points: [
          [30, 15],
          [1e9, 15],
        ],
      },
    ])
    expect(at(toned.layers[0]!.pixels, 35, 15)).not.toEqual(at(twoHalves(), 35, 15))
    const cloned = new PictureDoc(40, 30, twoHalves())
    await ok(cloned, [
      {
        op: 'cloneStamp',
        source: [5, 5],
        points: [
          [30, 15],
          [30, 1e9],
        ],
        size: 4,
        hardness: 100,
      },
    ])
    expect(at(cloned.layers[0]!.pixels, 30, 15)).toEqual(at(twoHalves(), 5, 5))
    // Hang guard: clipped strokes take milliseconds; a billion-pixel stroke walked takes hours
    expect(performance.now() - started).toBeLessThan(5000)
  })

  it('a path too long inside the picture is rejected with its length and the limit', async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    // 2000 points zigzagging across the picture: 80,000 px of path, the limit 100 × (40 + 30)
    const zigzag = Array.from({ length: 2000 }, (_, i) => [i % 2 ? 39 : 0, 15])
    for (const op of [{ op: 'brush' }, { op: 'quickSelect' }, { op: 'spotHeal' }])
      expect(
        await applyImageOps(doc, [{ ...op, points: zigzag }], { fill: inProcessFill }),
        op.op,
      ).toMatchObject({
        failure: { reason: 'out_of_range', error: expect.stringMatching(/at most 7000 px/) },
      })
    same(doc.layers[0]!.pixels.data, twoHalves().data)
  })

  it('expand grows the hole by a square of the radius, linear in the picture', async () => {
    // a fill that paints the whole hole magenta shows which pixels the hole holds
    const magenta: ApplyEnv['fill'] = async (pic, hole) => {
      for (let q = 0; q < hole.length; q++) if (hole[q]) pic.data.set([255, 0, 255, 255], q * 4)
      return pic.data
    }
    const seeds = [
      [3, 3],
      [20, 14],
      [38, 28],
      [25, 2],
    ]
    const doc = new PictureDoc(40, 30, solid(40, 30, [0, 0, 0, 255]))
    const mask = new Uint8Array(40 * 30)
    for (const [x, y] of seeds) mask[y! * 40 + x!] = 255
    doc.selection = mask
    await ok(doc, [{ op: 'contentAwareFill', expand: 3 }], { fill: magenta })
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 40; x++) {
        const near = seeds.some(([sx, sy]) => Math.abs(x - sx!) <= 3 && Math.abs(y - sy!) <= 3)
        expect(at(doc.layers[0]!.pixels, x, y)[0], `${x}, ${y}`).toBe(near ? 255 : 0)
      }
    // a 2000 × 1500 selection grown by 50 px stays quick (it was 2r + 1 row fills a pixel)
    const big = new PictureDoc(2000, 1500, solid(2000, 1500, [0, 0, 0, 255]))
    big.selection = boxMask(2000, 1500, [100, 100, 1900, 1400])
    const started = performance.now()
    await ok(big, [{ op: 'contentAwareFill', expand: 50 }], { fill: async (pic) => pic.data })
    // Hang guard: 101 row fills a pixel over three million pixels take far longer
    expect(performance.now() - started).toBeLessThan(5000)
  })
})

describe('the editor during a batch', () => {
  it('the editor takes no input while a batch runs, so no manual edit joins the AI step', async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    const busy: boolean[] = []
    let duringGroup: boolean | undefined
    const group = doc.group.bind(doc)
    vi.spyOn(doc, 'group').mockImplementation((...args) => {
      duringGroup = busy.at(-1)
      return group(...args)
    })
    const surface = createPictureAgentSurface({
      doc: () => doc,
      colors: () => ({ foreground: '#000000', background: '#ffffff' }),
      readsPictures: () => false,
      selectionChanged: () => {},
      finishPending: () => {},
      undo: () => doc.undo(),
      busy: (on) => void busy.push(on),
    })
    await surface.inspect({})
    await surface.beginRun({ runId: 'r', attachmentIds: [] })
    const run = (ops: unknown[]) =>
      surface.execute({
        runId: 'r',
        call: { id: 'c', name: 'image_apply', input: { ops } },
      } as never)
    expect(await run([{ op: 'brush', points: [[5, 5]] }])).toMatchObject({
      ok: true,
      value: { mutated: true },
    })
    expect(duringGroup).toBe(true)
    expect(busy).toEqual([true, false])
    // a rejected batch frees the editor too
    await run([{ op: 'brush', points: [[500, 500]] }])
    expect(busy).toEqual([true, false, true, false])
    surface.dispose()
  })
})

describe('a batch starts after what is under way (Busy)', () => {
  it("the host's busy ends the press and applies what is open itself, with the run's signal: nothing is applied before it", async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    const calls: string[] = []
    const surface = createPictureAgentSurface({
      doc: () => doc,
      colors: () => ({ foreground: '#000000', background: '#ffffff' }),
      readsPictures: () => false,
      selectionChanged: () => {},
      finishPending: () => void calls.push('finishPending'),
      undo: () => doc.undo(),
      busy: (on, signal) => void calls.push(`busy ${on} ${signal instanceof AbortSignal}`),
    })
    await surface.inspect({})
    await surface.beginRun({ runId: 'r', attachmentIds: [] })
    await surface.execute({
      runId: 'r',
      call: { id: 'c', name: 'image_apply', input: { ops: [{ op: 'brush', points: [[5, 5]] }] } },
    } as never)
    expect(calls).toEqual(['busy true true', 'busy false false'])
    surface.dispose()
  })

  it('a run stopped while its batch waits to start applies nothing', async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    doc.addLayer(blank(40, 30), 'Layer 2')
    let started = () => {}
    const waiting = new Promise<void>((resolve) => (started = resolve))
    const surface = createPictureAgentSurface({
      doc: () => doc,
      colors: () => ({ foreground: '#000000', background: '#ffffff' }),
      readsPictures: () => false,
      selectionChanged: () => {},
      finishPending: () => {},
      undo: () => doc.undo(),
      // another long action holds the editor: the batch waits until the run is stopped
      busy: (on, signal) => {
        if (!on) return
        started()
        return new Promise<void>((resolve) =>
          signal?.addEventListener('abort', () => resolve(), { once: true }),
        )
      },
    })
    await surface.inspect({})
    await surface.beginRun({ runId: 'r', attachmentIds: [] })
    const result = surface.execute({
      runId: 'r',
      call: { id: 'c', name: 'image_apply', input: { ops: [{ op: 'deleteLayer' }] } },
    } as never)
    await waiting
    await surface.endRun({ runId: 'r' } as never)
    await result
    expect(doc.layers).toHaveLength(2)
    surface.dispose()
  })
})

describe('rejections and the guide', () => {
  it('the new ops reject a path or outline outside the picture, a fill without a selection and a layer without pixels', async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    for (const op of ['brush', 'eraser', 'smudge', 'quickSelect'])
      expect(await applyImageOps(doc, [{ op, points: [[200, 200]] }]), op).toMatchObject({
        failure: { index: 0, reason: 'out_of_range' },
      })
    for (const op of ['selectLasso', 'selectPolygon'])
      expect(
        await applyImageOps(doc, [
          {
            op,
            points: [
              [100, 100],
              [140, 100],
              [120, 140],
            ],
          },
        ]),
        op,
      ).toMatchObject({ failure: { reason: 'out_of_range' } })
    expect(
      await applyImageOps(doc, [
        {
          op: 'selectPolygon',
          points: [
            [1, 1],
            [5, 5],
          ],
        },
      ]),
    ).toMatchObject({ failure: { error: expect.stringMatching(/points: at least 3/) } })
    const none = await applyImageOps(doc, [{ op: 'contentAwareFill' }], { fill: inProcessFill })
    expect(none).toMatchObject({
      failure: { error: expect.stringMatching(/no selection.*selectSubject/) },
    })
    expect(
      await applyImageOps(doc, [{ op: 'brush', points: [[5, 5]], color: 'red' }]),
    ).toMatchObject({ failure: { error: expect.stringMatching(/color/) } })
    await ok(doc, [{ op: 'brightnessContrast', brightness: 20, asLayer: true }])
    for (const op of ['brush', 'eraser', 'smudge'])
      expect(await applyImageOps(doc, [{ op, points: [[10, 10]] }]), op).toMatchObject({
        failure: { error: expect.stringMatching(/has no pixels/) },
      })
    doc.selection = boxMask(40, 30, [0, 0, 5, 5])
    expect(
      await applyImageOps(doc, [{ op: 'contentAwareFill' }], { fill: inProcessFill }),
    ).toMatchObject({ failure: { error: expect.stringMatching(/has no pixels/) } })
    same(doc.layers[0]!.pixels.data, twoHalves().data)
  })

  it('the guide lists the new ops in their groups with the remove-an-object recipe', () => {
    const body = imageOpCatalogBody()
    const group = (name: string) => body.groups.find((g) => g.name === name)!.ops
    expect(group('paint')).toEqual(expect.arrayContaining(['brush', 'eraser', 'smudge']))
    expect(group('select')).toEqual(
      expect.arrayContaining(['selectLasso', 'selectPolygon', 'quickSelect']),
    )
    expect(group('retouch')).toContain('contentAwareFill')
    const topics = opGroupTopics(body)
    const paintGuide = readGuide(topics, { topic: 'paint' }).output
    expect(paintGuide).toMatch(/brush: .*\n {2}fields .*"points"/)
    expect(readGuide(topics, { topic: 'select' }).output).toMatch(/quickSelect: /)
    expect(readGuide(topics, { topic: 'retouch' }).output).toMatch(
      /contentAwareFill: .*selectSubject.*contentAwareFill/,
    )
  })
})
