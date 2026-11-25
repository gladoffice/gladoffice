// SPDX-License-Identifier: Apache-2.0
// Blend modes on the canvas (docs/spec/image-editor.md, Off the page): the canvas path's very
// source runs in Chromium (Playwright) and is compared with the formulas (the JavaScript path,
// which is what Node runs, having no OffscreenCanvas); and `composite` sends only plain layers
// to the canvas, a run of them on one canvas.
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { composite } from '../src/layers/composite'
import { nativeCanvas } from '../src/layers/native-blend'
import { BLEND_MODES, blank, flatten, flattenBox, over, type BlendMode, type Layer, type Pixels } from '../src/pixels'

const W = 24
const H = 16

/** a picture of random colours; alphas opaque, clear, half and random in turn */
function noise(seed: number): Pixels {
  let s = seed
  const next = () => ((s = (s * 1103515245 + 12345) >>> 0) >>> 16) & 255
  const data = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = next()
    data[i * 4 + 3] = [255, 255, 0, 128, next()][i % 5]!
  }
  return { width: W, height: H, data }
}

const layer = (id: number, pixels: Pixels, extra: Partial<Layer> = {}): Layer => ({
  id,
  name: `l${id}`,
  visible: true,
  opacity: 1,
  pixels,
  ...extra,
})

let browser: Browser

beforeAll(async () => {
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
})

describe('blend modes on the canvas', () => {
  it("the canvas composites every blend mode as the formulas do, within the browser's rounding", async () => {
    const page = await browser.newPage()
    const below = noise(1)
    const above = noise(7)
    const cases = BLEND_MODES.flatMap((mode) => [1, 0.6].map((opacity) => ({ mode, opacity })))
    const results = (await page.evaluate(
      ({ source, below, above, cases, W, H }) => {
        const make = new Function(`return (${source})`)() as typeof nativeCanvas
        return cases.map(({ mode, opacity }) => {
          const out = new Uint8ClampedArray(W * H * 4)
          const canvas = make(W, H, out)!
          canvas.draw(Uint8ClampedArray.from(below), W, 0, 0, 'normal', 1)
          canvas.draw(Uint8ClampedArray.from(above), W, 0, 0, mode, opacity)
          canvas.read(out)
          return [...out]
        })
      },
      { source: nativeCanvas.toString(), below: [...below.data], above: [...above.data], cases, W, H },
    )) as number[][]
    await page.close()
    const worst: Record<string, number> = {}
    cases.forEach(({ mode, opacity }, k) => {
      const want = composite([layer(1, below), layer(2, above, { blend: mode as BlendMode, opacity })], W, H).data
      const got = results[k]!
      for (let i = 0; i < W * H * 4; i += 4) {
        const alpha = want[i + 3]!
        expect(Math.abs(got[i + 3]! - alpha), `${mode} ${opacity} alpha at ${i / 4}`).toBeLessThanOrEqual(1)
        // the colour of a nearly transparent pixel barely shows, and the canvas keeps it premultiplied
        if (alpha < 128) continue
        for (let c = 0; c < 3; c++) {
          const d = Math.abs(got[i + c]! - want[i + c]!)
          worst[mode] = Math.max(worst[mode] ?? 0, d)
          expect(d, `${mode} ${opacity} channel ${c} at ${i / 4}`).toBeLessThanOrEqual(alpha === 255 ? 2 : 5)
        }
      }
    })
    expect(Object.keys(worst)).toHaveLength(16)
  }, 60_000)
})

describe('Normal layers', () => {
  it('the bottom layer at full opacity is copied, not blended, and the layers above blend as before', () => {
    const below = noise(11)
    const above = noise(12)
    // the reference: every layer blended over a blank picture
    const want = blank(W, H)
    over(want, below, 1)
    over(want, above, 0.7)
    const layers = [layer(1, below), layer(2, above, { opacity: 0.7 })]
    for (const got of [flatten(layers, W, H), flattenBox(layers, W, [0, 0, W, H])])
      for (let i = 0; i < W * H * 4; i += 4) {
        // a clear pixel's colour does not count
        if (!want.data[i + 3]) continue
        expect([...got.data.subarray(i, i + 4)], `pixel ${i / 4}`).toEqual([...want.data.subarray(i, i + 4)])
      }
    // a single opaque layer: its very pixels
    expect(flatten([layer(1, below)], W, H).data).toEqual(below.data)
  })
})

describe('composite and the canvas', () => {
  it('composite draws plain blended layers on one canvas and keeps masks, styles and adjustments on the formulas', async () => {
    vi.resetModules()
    const made: { draws: string[]; reads: number }[] = []
    vi.doMock('../src/layers/native-blend', () => ({
      nativeCanvas: () => {
        const canvas = { draws: [] as string[], reads: 0 }
        made.push(canvas)
        return {
          draw: (_src: Uint8ClampedArray, _stride: number, _sx: number, _sy: number, mode: string) => canvas.draws.push(mode),
          read: () => canvas.reads++,
        }
      },
    }))
    const { composite: withCanvas } = await import('../src/layers/composite')
    const plain = noise(3)
    const mask = { ...layer(99, noise(5)), visible: true }
    withCanvas(
      [
        layer(1, plain),
        layer(2, plain, { blend: 'multiply' }),
        layer(3, plain, { blend: 'hue', opacity: 0.5 }),
        // a mask: the formulas, so the run before it ends
        layer(4, plain, { blend: 'screen', mask }),
        layer(5, plain, { blend: 'darken' }),
        // a layer style: the formulas
        layer(6, plain, { style: { colorOverlay: { color: '#ff0000', opacity: 50 } } }),
        // an adjustment layer: the formulas
        layer(7, { width: 0, height: 0, data: new Uint8ClampedArray(0) }, {
          kind: 'adjustment',
          adjustment: { id: 'invert', values: {} },
        }),
        layer(8, plain, { blend: 'luminosity' }),
      ],
      W,
      H,
    )
    vi.doUnmock('../src/layers/native-blend')
    expect(made).toEqual([
      { draws: ['normal', 'multiply', 'hue'], reads: 1 },
      { draws: ['darken'], reads: 1 },
      { draws: ['luminosity'], reads: 1 },
    ])
  })
})
