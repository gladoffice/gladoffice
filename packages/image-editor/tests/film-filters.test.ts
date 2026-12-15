// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Film grain and Vignette (docs/spec/image-editor.md, More adjustments and filters → Film grain
// and Vignette).
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyImageOps, imageOpCatalogBody } from '../src/agent'
import { FILTERS } from '../src/agent/catalog'
import { PictureDoc } from '../src/doc'
import type { FilterDef, FilterValues } from '../src/filters/def'
import filmGrain, { addGrain } from '../src/filters/film-grain'
import vignette from '../src/filters/vignette'
import { filters } from '../src/packs/filters'
import { blank, type Pixels } from '../src/pixels'
import { at, clickMenu, mountEditor, solid, stubBrowser } from './harness'

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const run = (def: FilterDef, src: Pixels, values: FilterValues = {}): Pixels => {
  const out = blank(src.width, src.height)
  def.render({ ...def.defaults(), ...values })(src, out)
  return out
}

/** the standard deviation of the red channel from its value in `flat` */
function deviation(p: Pixels, flat: number): number {
  let sum = 0
  for (let i = 0; i < p.data.length; i += 4) sum += (p.data[i]! - flat) ** 2
  return Math.sqrt(sum / (p.data.length / 4))
}

/** the mean correlation of the red channel's deviation with the pixel `step` to the right */
function correlation(p: Pixels, step: number): number {
  let num = 0
  let den = 0
  let mean = 0
  for (let i = 0; i < p.data.length; i += 4) mean += p.data[i]!
  mean /= p.data.length / 4
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x + step < p.width; x++) {
      const a = p.data[(y * p.width + x) * 4]! - mean
      const b = p.data[(y * p.width + x + step) * 4]! - mean
      num += a * b
      den += a * a
    }
  return num / den
}

/** `p` reduced by a whole factor, each pixel the mean of its square */
function reduce(p: Pixels, k: number): Pixels {
  const out = blank(p.width / k, p.height / k)
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++)
      for (let c = 0; c < 4; c++) {
        let sum = 0
        for (let dy = 0; dy < k; dy++)
          for (let dx = 0; dx < k; dx++)
            sum += p.data[((y * k + dy) * p.width + x * k + dx) * 4 + c]!
        out.data[(y * out.width + x) * 4 + c] = Math.round(sum / (k * k))
      }
  return out
}

const luma = (p: number[]) => 0.299 * p[0]! + 0.587 * p[1]! + 0.114 * p[2]!

describe('film grain', () => {
  it('film grain is the same on every run and keeps alpha', () => {
    const src = solid(48, 32, [128, 100, 90, 200])
    const a = run(filmGrain, src)
    expect([...run(filmGrain, src).data]).toEqual([...a.data])
    let changed = 0
    for (let i = 0; i < a.data.length; i += 4) {
      expect(a.data[i + 3]).toBe(200)
      if (a.data[i] !== 128) changed++
    }
    expect(changed).toBeGreaterThan(48 * 32 * 0.5)
    // monochromatic (the default) moves red, green and blue together
    const p = at(a, 7, 5)
    expect(p[1]! - p[0]!).toBe(100 - 128)
    // colour grain gives each channel its own
    const colour = run(filmGrain, src, { monochromatic: false })
    let apart = 0
    for (let i = 0; i < colour.data.length; i += 4)
      if (colour.data[i]! - 128 !== colour.data[i + 1]! - 100) apart++
    expect(apart).toBeGreaterThan(100)
  })

  it('film grain is strongest in the midtones', () => {
    const values = { amount: 60 }
    const mid = deviation(run(filmGrain, solid(64, 64, [128, 128, 128, 255]), values), 128)
    const dark = deviation(run(filmGrain, solid(64, 64, [12, 12, 12, 255]), values), 12)
    const light = deviation(run(filmGrain, solid(64, 64, [243, 243, 243, 255]), values), 243)
    expect(mid).toBeGreaterThan(4)
    expect(dark).toBeLessThan(mid * 0.4)
    expect(light).toBeLessThan(mid * 0.4)
    expect(deviation(run(filmGrain, solid(16, 16, [0, 0, 0, 255]), values), 0)).toBe(0)
    expect(deviation(run(filmGrain, solid(16, 16, [255, 255, 255, 255]), values), 255)).toBe(0)
  })

  it('a larger film grain size makes larger clumps', () => {
    const grey = solid(96, 96, [128, 128, 128, 255])
    const fine = run(filmGrain, grey, { size: 1, roughness: 0 })
    const coarse = run(filmGrain, grey, { size: 6, roughness: 0 })
    // neighbours a few pixels apart are alike in coarse grain and unrelated in fine grain
    expect(correlation(coarse, 2)).toBeGreaterThan(0.35)
    expect(correlation(coarse, 3)).toBeGreaterThan(0.15)
    expect(Math.abs(correlation(fine, 2))).toBeLessThan(0.1)
    expect(Math.abs(correlation(fine, 3))).toBeLessThan(0.1)
    // roughness adds a finer layer: neighbours grow less alike
    const rough = run(filmGrain, grey, { size: 6, roughness: 100 })
    expect(correlation(rough, 3)).toBeLessThan(correlation(coarse, 3))
  })

  it('film grain on a reduced copy looks like the reduced picture', () => {
    for (const size of [1, 1.5, 4]) {
      const full = reduce(run(filmGrain, solid(160, 160, [128, 128, 128, 255]), { size }), 4)
      const copy = run(filmGrain, solid(40, 40, [128, 128, 128, 255]), {
        size: size / 4,
        scale: 0.25,
      })
      const ratio = deviation(copy, 128) / deviation(full, 128)
      expect(ratio, `size ${size}`).toBeGreaterThan(0.7)
      expect(ratio, `size ${size}`).toBeLessThan(1.4)
    }
    // the edges and a tiny picture carry no stronger grain than the middle of a large one
    const large = run(filmGrain, solid(120, 120, [128, 128, 128, 255]), { size: 8, amount: 100 })
    const tiny = run(filmGrain, solid(3, 3, [128, 128, 128, 255]), { size: 8, amount: 100 })
    expect(deviation(tiny, 128)).toBeLessThan(deviation(large, 128) * 2)
    expect(Math.abs(at(tiny, 0, 0)[0]! - 128)).toBeLessThan(100)
  })

  it('film grain in bands gives the same bytes as the whole picture at once', () => {
    const src = blank(97, 301)
    for (let i = 0; i < 97 * 301; i++)
      src.data.set([(i * 7) & 255, (i * 13) & 255, (i * 29) & 255, 200 + (i % 56)], i * 4)
    const sha = (p: Pixels) => createHash('sha256').update(p.data).digest('hex').slice(0, 16)
    // the hashes of the filter before it worked in bands (one plane the picture's size)
    const cases = [
      [0.6, true, 50, '4d3a4de4ee39d4ba'],
      [1.5, true, 50, '334a84ebfded9e17'],
      [3, false, 0, '2f77c98eb54915de'],
      [8, false, 100, '2f658bb04d3cd34f'],
      [8, true, 50, '332fbbb1e66fd52c'],
    ] as const
    for (const [size, mono, roughness, before] of cases) {
      const values = { amount: 80, size, roughness, monochromatic: mono }
      expect(sha(run(filmGrain, src, values)), `size ${size}`).toBe(before)
      const o = { amount: 0.8 * 24, size, rough: (roughness / 100) * 0.6, channels: mono ? 1 : 3 }
      for (const rows of [1, 7, 64]) {
        const banded = blank(97, 301)
        banded.data.set(src.data)
        addGrain(src, banded, o, rows)
        expect(sha(banded), `size ${size}, ${rows} rows`).toBe(before)
      }
    }
  })
})

describe('vignette', () => {
  it('vignette darkens the corners, keeps the centre and is symmetric', () => {
    const src = solid(61, 41, [180, 180, 180, 255])
    const out = run(vignette, src)
    expect(at(out, 30, 20)).toEqual([180, 180, 180, 255])
    expect(at(out, 0, 0)[0]).toBeLessThan(140)
    for (const [x, y] of [
      [0, 0],
      [5, 12],
      [20, 3],
    ] as const) {
      const p = at(out, x, y)
      expect(at(out, 60 - x, y), `${x},${y}`).toEqual(p)
      expect(at(out, x, 40 - y), `${x},${y}`).toEqual(p)
      expect(at(out, 60 - x, 40 - y), `${x},${y}`).toEqual(p)
    }
    // round: a circle about the centre, so a point straight up darkens as one straight across
    const round = run(vignette, solid(81, 41, [180, 180, 180, 255]), { roundness: 100, size: 20 })
    expect(at(round, 40, 0)).toEqual(at(round, 20, 20))
    // the ellipse passes through the corners at any roundness: Size 100 starts there
    const wide = solid(400, 100, [128, 128, 128, 255])
    for (const roundness of [-100, -50, 50])
      expect([...run(vignette, wide, { size: 100, roundness }).data], `${roundness}`).toEqual([
        ...wide.data,
      ])
  })

  it('vignette darkens steadily towards the edge and keeps the hue and alpha', () => {
    const src = solid(101, 101, [200, 120, 60, 180])
    const out = run(vignette, src, { amount: 80 })
    let last = 255
    for (let x = 50; x >= 0; x--) {
      const v = at(out, x, x)[0]!
      expect(v, `${x}`).toBeLessThanOrEqual(last)
      last = v
    }
    expect(last).toBeLessThan(150)
    const corner = at(out, 0, 0)
    expect(corner[3]).toBe(180)
    // linear light scaled alike: the channels' order and rough ratios stay, no grey wash
    const lin = (v: number) => (v / 255) ** 2.2
    const k = lin(corner[0]!) / lin(200)
    expect(lin(corner[1]!) / lin(120)).toBeCloseTo(k, 1)
    expect(lin(corner[2]!) / lin(60)).toBeCloseTo(k, 1)
  })

  it('a negative vignette lightens the corners', () => {
    const out = run(vignette, solid(60, 40, [90, 90, 90, 255]), { amount: -60 })
    expect(at(out, 0, 0)[0]).toBeGreaterThan(130)
    expect(at(out, 30, 20)).toEqual([90, 90, 90, 255])
    expect(luma(at(out, 59, 39))).toBeGreaterThan(130)
  })
})

describe('film grain and vignette', () => {
  it('amount 0 leaves the picture unchanged', () => {
    const src = solid(30, 20, [140, 70, 210, 255])
    for (let i = 0; i < src.data.length; i += 4) src.data[i] = (i * 7) % 256
    expect([...run(filmGrain, src, { amount: 0 }).data]).toEqual([...src.data])
    expect([...run(vignette, src, { amount: 0 }).data]).toEqual([...src.data])
  })

  it('film grain and vignette are Filter menu rows and image_apply ops', async () => {
    const { $ } = mountEditor({
      doc: new PictureDoc(20, 9, solid(20, 9, [128, 128, 128, 255])),
      packs: [filters],
    })
    await clickMenu($, 'filter')
    expect($('[data-pe-command-filmGrain]')!.textContent!.trim()).toBe('Film grain…')
    expect($('[data-pe-command-vignette]')!.textContent!.trim()).toBe('Vignette…')
    expect(FILTERS.map((f) => f.name)).toEqual(expect.arrayContaining(['filmGrain', 'vignette']))
    const body = imageOpCatalogBody()
    for (const id of ['filmGrain', 'vignette'])
      expect(body.ops.find((e) => e.op === id)?.group, id).toBe('filter')
    const agent = new PictureDoc(40, 30, solid(40, 30, [128, 128, 128, 255]))
    expect(await applyImageOps(agent, [{ op: 'vignette', amount: 80 }])).not.toHaveProperty(
      'failure',
    )
    expect(at(agent.layers[0]!.pixels, 0, 0)[0]).toBeLessThan(110)
    const bad = await applyImageOps(agent, [{ op: 'filmGrain', size: 20 }])
    expect(bad).toMatchObject({ failure: { error: expect.stringMatching(/size/) } })
  })
})
