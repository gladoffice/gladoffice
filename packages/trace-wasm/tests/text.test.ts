// SPDX-License-Identifier: Apache-2.0
// Text logos (local only, TRACE_TEXT): small marks kept, colours right, error within budget.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mae } from '../src/metrics'
import { autoSettings, tracePicture } from '../src/pipeline'
import { rasterize } from '../src/raster'
import type { Rgba } from '../src/types'
import { testCore } from './core'
import { decodePng } from './png'

/** the text test set: NN-name.png renderings with their source NN-name.svg beside them */
const TEXT = process.env.TRACE_TEXT

/** each picture's MAE budget (Automatic settings) */
const BUDGET: Record<string, number> = {
  '01-en-sans': 1.0,
  '02-en-serif': 1.15,
  '03-fr-accents': 1.7,
  '04-zh-sans': 1.4,
  '05-zh-song': 1.7,
  '06-badge-mixed': 1.8,
  '07-plate': 1.0,
  '08-two-colour': 0.65,
  '09-small-text': 0.8,
  '10-outline': 2.6,
  '11-gradient': 1.2,
  '12-emblem': 0.95,
}

function picture(name: string): Rgba {
  const file = join(TEXT ?? '', `${name}.png`)
  if (!existsSync(file)) throw new Error(`${file} is missing (TRACE_TEXT)`)
  return decodePng(readFileSync(file))
}

/** small ink components (dots, accents, small letters) of the source: centre pixel and colour */
function marksOf({ width, height, data }: Rgba) {
  const n = width * height
  const difference = (i: number) =>
    Math.abs(data[i * 4]! - data[0]!) +
    Math.abs(data[i * 4 + 1]! - data[1]!) +
    Math.abs(data[i * 4 + 2]! - data[2]!) +
    Math.abs(data[i * 4 + 3]! - data[3]!)
  const differs = (i: number) => difference(i) > 120
  const seen = new Uint8Array(n)
  const marks: { pixel: number; color: number[] }[] = []
  for (let s = 0; s < n; s++) {
    if (seen[s] || !differs(s)) continue
    const stack = [s]
    const pixels: number[] = []
    seen[s] = 1
    while (stack.length) {
      const p = stack.pop()!
      pixels.push(p)
      const x = p % width
      for (const q of [x > 0 ? p - 1 : -1, x + 1 < width ? p + 1 : -1, p - width, p + width])
        if (q >= 0 && q < n && !seen[q] && differs(q)) {
          seen[q] = 1
          stack.push(q)
        }
    }
    if (pixels.length < 3 || pixels.length > 80) continue
    const xs = pixels.map((p) => p % width)
    const ys = pixels.map((p) => Math.floor(p / width))
    if (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > 13)
      continue
    const pixel = pixels.reduce((a, b) => (difference(b) > difference(a) ? b : a))
    marks.push({ pixel, color: [data[pixel * 4]!, data[pixel * 4 + 1]!, data[pixel * 4 + 2]!] })
  }
  return marks
}

describe.skipIf(!TEXT)('Trace image on text logos (local pictures, TRACE_TEXT)', () => {
  const traced = new Map<string, { source: Rgba; raster: Rgba; shapes: number }>()
  async function trace(name: string) {
    let done = traced.get(name)
    if (!done) {
      const source = picture(name)
      const result = await tracePicture(await testCore(), source, autoSettings(source))
      done = {
        source,
        raster: rasterize(result, source.width, source.height),
        shapes: result.shapes.length,
      }
      traced.set(name, done)
    }
    return done
  }

  for (const [name, budget] of Object.entries(BUDGET))
    it(`${name} traces within MAE ${budget}`, async () => {
      const { source, raster } = await trace(name)
      expect(mae(raster, source)).toBeLessThanOrEqual(budget)
    })

  // the errors since the corner pass (docs/spec/svg-editor.md, Trace image); before it
  // 0.89, 1.06, 1.45, 1.33, 1.63, 1.64, 0.99, 0.59, 0.70, 2.55, 1.01 and 0.88
  it('a picture with no shine traces as before', async () => {
    for (const [name, shapes, error] of [
      ['01-en-sans', 23, 0.86],
      ['02-en-serif', 40, 1.04],
      ['03-fr-accents', 118, 1.44],
      ['04-zh-sans', 34, 1.2],
      ['05-zh-song', 93, 1.6],
      ['06-badge-mixed', 83, 1.57],
      ['07-plate', 62, 0.95],
      ['08-two-colour', 27, 0.55],
      ['09-small-text', 88, 0.7],
      ['10-outline', 37, 2.42],
      ['11-gradient', 53, 1.01],
      ['12-emblem', 32, 0.86],
    ] as const) {
      const done = await trace(name)
      expect(done.shapes, name).toBe(shapes)
      expect(mae(done.raster, done.source), name).toBeCloseTo(error, 2)
    }
  })

  it('the dots and accents of the text are kept, in their colour', async () => {
    let marks = 0
    let kept = 0
    for (const name of Object.keys(BUDGET)) {
      const { source, raster } = await trace(name)
      for (const { pixel, color } of marksOf(source)) {
        marks++
        const { width } = source
        const near = [-width - 1, -width, -width + 1, -1, 0, 1, width - 1, width, width + 1]
        if (
          near.some((d) => {
            const q = (pixel + d) * 4
            return (
              raster.data[q + 3]! > 128 &&
              Math.abs(raster.data[q]! - color[0]!) +
                Math.abs(raster.data[q + 1]! - color[1]!) +
                Math.abs(raster.data[q + 2]! - color[2]!) <
                90
            )
          })
        )
          kept++
      }
    }
    // the first version kept about 38 % of them
    expect(kept / marks).toBeGreaterThanOrEqual(0.8)
  })
})
