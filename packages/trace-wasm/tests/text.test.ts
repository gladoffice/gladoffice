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
  '01-en-sans': 1.1,
  '02-en-serif': 1.25,
  '03-fr-accents': 1.8,
  '04-zh-sans': 1.5,
  '05-zh-song': 2.05,
  '06-badge-mixed': 1.9,
  '07-plate': 1.1,
  '08-two-colour': 0.7,
  '09-small-text': 1.05,
  '10-outline': 2.65,
  '11-gradient': 4.4,
  '12-emblem': 1.05,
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
  const traced = new Map<string, { source: Rgba; raster: Rgba }>()
  async function trace(name: string) {
    let done = traced.get(name)
    if (!done) {
      const source = picture(name)
      const result = tracePicture(await testCore(), source, autoSettings(source))
      done = { source, raster: rasterize(result, source.width, source.height) }
      traced.set(name, done)
    }
    return done
  }

  for (const [name, budget] of Object.entries(BUDGET))
    it(`${name} traces within MAE ${budget}`, async () => {
      const { source, raster } = await trace(name)
      expect(mae(raster, source)).toBeLessThanOrEqual(budget)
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
    expect(kept / marks).toBeGreaterThanOrEqual(0.5)
  })
})
