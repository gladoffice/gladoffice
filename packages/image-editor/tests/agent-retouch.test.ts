// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The retouch ops of image_apply (docs/spec/image-editor.md, AI → Retouch ops): one
// stroke of a retouch tool along a list of points, run by the tool's own pixel code.
import { describe, expect, it } from 'vitest'
import { applyImageOps, imageOpCatalogBody, inProcessFill, type ApplyEnv } from '../src/agent'
import { PictureDoc } from '../src/doc'
import { inpaint } from '../src/patchmatch'
import { blank, type Pixels } from '../src/pixels'
import type { ToolContext, ToolHandler, ToolPointer } from '../src/tools/context'
import { blur, sharpen } from '../src/tools/focus.svelte'
import { heal } from '../src/tools/heal'
import { spotHeal } from '../src/tools/spot-heal'
import { stamp } from '../src/tools/stamp'
import { burn, dodge, type ToneHandler } from '../src/tools/tone.svelte'
import type { FocusHandler } from '../src/tools/focus.svelte'
import { opGroupTopics, readGuide } from '@gladoffice/platform/op-catalog'
import { at, boxMask } from './harness'

/** a picture whose every pixel has its own colour, with a dark spot at (20, 15) */
function pattern(w = 40, h = 30): Pixels {
  const px = blank(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) px.data.set([6 * x, 8 * y, 100, 255], (y * w + x) * 4)
  for (let y = 13; y < 18; y++)
    for (let x = 18; x < 23; x++) px.data.set([0, 0, 0, 255], (y * w + x) * 4)
  return px
}
const picture = () => new PictureDoc(40, 30, pattern())

const ok = async (doc: PictureDoc, ops: unknown[], env: ApplyEnv = { fill: inProcessFill }) => {
  const result = await applyImageOps(doc, ops, env)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}

/** the least a tool needs of the editor to paint one stroke */
function context(doc: PictureDoc, size: number, hardness: number): ToolContext {
  return {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors: { foreground: '#000000', background: '#ffffff' },
    brush: { size, opacity: 100, hardness, smoothing: 0, strength: 50 },
    busy: false,
    async quiesce(this: { busy: boolean }) {
      this.busy = true
    },
    release(this: { busy: boolean }) {
      this.busy = false
    },
    cancellable: () => new AbortController().signal,
    percent: (share: number) => `${Math.round(share * 100)}%`,
    recomposite() {},
    draw() {},
    notice() {},
    t: (k: string) => k,
    snapshot: () => doc.flatten(),
  } as unknown as ToolContext
}

const pointer = (x: number, y: number, alt = false): ToolPointer => ({
  x,
  y,
  sx: x,
  sy: y,
  pressure: 1,
  pointerType: 'mouse',
  button: 0,
  buttons: 1,
  shift: false,
  alt,
  mod: false,
  clicks: 1,
  points: [{ x, y, pressure: 1 }],
})

/** the tool's stroke through `points`, one pointer event each */
async function stroke(tool: ToolHandler, points: [number, number][]) {
  tool.down(pointer(...points[0]!))
  for (const p of points.slice(1)) tool.move(pointer(...p))
  await tool.up({ ...pointer(...points.at(-1)!), buttons: 0 })
}

const PATH: [number, number][] = [
  [14, 10],
  [20, 15],
  [26, 18],
]
const same = (a: Pixels, b: Pixels) =>
  expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true)

describe('retouch ops', () => {
  it('the retouch ops paint the same pixels as the tools for the same stroke', async () => {
    const size = 8
    const hardness = 40
    const inProcess = async (
      pic: { width: number; height: number; data: Uint8ClampedArray },
      hole: Uint8Array,
    ) => {
      inpaint(pic, hole, 1)
      return pic.data
    }
    const cases: [Record<string, unknown>, (ctx: ToolContext) => Promise<void>][] = [
      [{ op: 'spotHeal' }, (ctx) => stroke(spotHeal(ctx, inProcess), PATH)],
      [
        { op: 'cloneStamp', source: [4, 4], opacity: 70 },
        async (ctx) => {
          ctx.brush.opacity = 70
          const tool = stamp(ctx)
          tool.down(pointer(4, 4, true))
          await stroke(tool, PATH)
        },
      ],
      [
        { op: 'healingBrush', source: [4, 4] },
        async (ctx) => {
          const tool = heal(ctx)
          tool.down(pointer(4, 4, true))
          await stroke(tool, PATH)
        },
      ],
      [
        { op: 'tone', mode: 'dodge', range: 'shadows', exposure: 80 },
        (ctx) => {
          const tool = dodge(ctx) as ToneHandler
          Object.assign(tool.state, { range: 'shadows', exposure: 80 })
          return stroke(tool, PATH)
        },
      ],
      [{ op: 'tone', mode: 'burn' }, (ctx) => stroke(burn(ctx), PATH)],
      [
        { op: 'focusBrush', mode: 'blur', strength: 90 },
        (ctx) => {
          const tool = blur(ctx) as FocusHandler
          tool.state.strength = 90
          return stroke(tool, PATH)
        },
      ],
      [{ op: 'focusBrush', mode: 'sharpen' }, (ctx) => stroke(sharpen(ctx), PATH)],
    ]
    for (const [op, byHand] of cases) {
      const tool = picture()
      await byHand(context(tool, size, hardness))
      const agent = picture()
      const fields = op.op === 'spotHeal' ? { size } : { size, hardness }
      await ok(agent, [{ ...op, ...fields, points: PATH }])
      same(agent.layers[0]!.pixels, tool.layers[0]!.pixels)
      expect(
        agent.layers[0]!.pixels.data.some((v, i) => v !== pattern().data[i]),
        String(op.op),
      ).toBe(true)
      // one undo step brings the picture back
      agent.undo()
      same(agent.layers[0]!.pixels, pattern())
    }
  })

  it("clone stamp copies from the source at the first point's offset, inside the selection", async () => {
    const doc = picture()
    doc.selection = boxMask(40, 30, [0, 0, 40, 20])
    await ok(doc, [
      {
        op: 'cloneStamp',
        source: [5, 5],
        points: [
          [30, 10],
          [30, 22],
        ],
        size: 6,
        hardness: 100,
      },
    ])
    const p = doc.layers[0]!.pixels
    // (30, 10) took (5, 5); the source's offset holds along the path
    expect(at(p, 30, 10)).toEqual([30, 40, 100, 255])
    expect(at(p, 30, 15)).toEqual([30, 80, 100, 255])
    // outside the selection nothing changed
    expect(at(p, 30, 22)).toEqual([180, 176, 100, 255])
    expect(doc.history.steps.at(-1)?.prefix).toBe('AI')
  })

  it('healing brush blends the copied texture into its surroundings', async () => {
    const doc = new PictureDoc(40, 30, blank(40, 30))
    const p = doc.layers[0]!.pixels
    // a dark left half with a stripe texture, a light right half
    for (let y = 0; y < 30; y++)
      for (let x = 0; x < 40; x++) {
        const v = (x < 20 ? 40 : 200) + (y % 2 ? 10 : 0)
        p.data.set([v, v, v, 255], (y * 40 + x) * 4)
      }
    await ok(doc, [
      {
        op: 'healingBrush',
        source: [8, 15],
        points: [
          [30, 10],
          [30, 20],
        ],
        size: 6,
      },
    ])
    // the light area stays light: the texture came across, not the dark colour
    expect(at(p, 30, 15)[0]).toBeGreaterThan(150)
    expect(Math.abs(at(p, 30, 15)[0]! - at(p, 30, 16)[0]!)).toBeGreaterThan(4)
  })

  it('spot heal fills the stroke from the pixels round it without a worker', async () => {
    expect(typeof Worker).toBe('undefined')
    const doc = new PictureDoc(40, 30, blank(40, 30))
    const p = doc.layers[0]!.pixels
    for (let q = 0; q < 1200; q++) p.data.set([120, 160, 90, 255], q * 4)
    for (let y = 13; y < 18; y++)
      for (let x = 18; x < 23; x++) p.data.set([0, 0, 0, 255], (y * 40 + x) * 4)
    const result = await ok(doc, [{ op: 'spotHeal', points: [[20, 15]], size: 10 }])
    expect(at(p, 20, 15)).toEqual([120, 160, 90, 255])
    expect(result.summary[0]).toMatch(/^spotHeal on #0, box /)
  })

  it('dodge, burn, blur brush and sharpen brush change only the pixels under the path', async () => {
    for (const [op, mode] of [
      ['tone', 'dodge'],
      ['tone', 'burn'],
      ['focusBrush', 'blur'],
      ['focusBrush', 'sharpen'],
    ]) {
      const doc = picture()
      await ok(doc, [
        {
          op,
          mode,
          points: [
            [10, 11],
            [30, 11],
          ],
          size: 6,
        },
      ])
      expect(doc.history.steps.at(-1)!.label, mode).toBe(mode)
      const p = doc.layers[0]!.pixels
      const before = pattern()
      expect(at(p, 20, 25), op).toEqual(at(before, 20, 25))
      expect(at(p, 2, 2), op).toEqual(at(before, 2, 2))
      // the path's band (it reaches the dark spot's edge, where the ramp bends)
      let changed = false
      for (let y = 7; y < 14; y++)
        for (let x = 7; x < 34; x++) changed ||= at(p, x, y).join() !== at(before, x, y).join()
      expect(changed, op).toBe(true)
    }
    const lit = picture()
    await ok(lit, [{ op: 'tone', mode: 'dodge', points: [[20, 10]], size: 6, exposure: 100 }])
    expect(at(lit.layers[0]!.pixels, 20, 10)[0]).toBeGreaterThan(120)
    const dim = picture()
    await ok(dim, [{ op: 'tone', mode: 'burn', points: [[20, 10]], size: 6, exposure: 100 }])
    expect(at(dim.layers[0]!.pixels, 20, 10)[0]).toBeLessThan(120)
  })

  it('a retouch op rejects a path outside the picture and a layer without pixels', async () => {
    const doc = picture()
    const outside = await applyImageOps(doc, [{ op: 'tone', mode: 'dodge', points: [[200, 200]] }])
    expect(outside).toMatchObject({ failure: { index: 0, reason: 'out_of_range' } })
    const source = await applyImageOps(doc, [
      { op: 'cloneStamp', source: [-5, 3], points: [[10, 10]] },
    ])
    expect(source).toMatchObject({ failure: { reason: 'out_of_range' } })
    const missing = await applyImageOps(doc, [{ op: 'cloneStamp', points: [[10, 10]] }])
    expect(missing).toMatchObject({ failure: { error: expect.stringMatching(/source: required/) } })
    const tooBig = await applyImageOps(doc, [
      { op: 'focusBrush', mode: 'blur', points: [[10, 10]], size: 400 },
    ])
    expect(tooBig).toMatchObject({ failure: { error: expect.stringMatching(/size/) } })
    await ok(doc, [{ op: 'brightnessContrast', brightness: 20, asLayer: true }])
    const noPixels = await applyImageOps(doc, [
      { op: 'focusBrush', mode: 'sharpen', points: [[10, 10]] },
    ])
    expect(noPixels).toMatchObject({ failure: { error: expect.stringMatching(/has no pixels/) } })
    same(doc.layers[0]!.pixels, pattern())
  })

  it('the retouch ops are one group of the guide with their fields', () => {
    const body = imageOpCatalogBody()
    const ops = ['spotHeal', 'cloneStamp', 'healingBrush', 'tone', 'focusBrush']
    // content-aware fill joins the group without a path (AI → Strokes and outlines)
    expect(body.groups.find((g) => g.name === 'retouch')?.ops).toEqual([...ops, 'contentAwareFill'])
    const guide = readGuide(opGroupTopics(body), { topic: 'retouch' }).output
    for (const op of ops) expect(guide).toContain(`${op}:`)
    expect(guide).toMatch(/cloneStamp: .*\n {2}fields .*"source"/)
    expect(guide).toContain('picture pixels')
  })
})
