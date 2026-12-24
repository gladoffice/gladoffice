// SPDX-License-Identifier: Apache-2.0
// Wet media (docs/spec/image-editor.md, Brush engine › Wet media): colour pickup that drags
// colour from where the brush has been, and a watercolour wash darkened at the whole
// stroke's border and in the paper grain's valleys.
import { describe, expect, it } from 'vitest'
import { Wash, WetMix, wetKind, type Grain, type Original } from '../src/brush/wet'
import { TileEdit } from '../src/history'
import { dabsTo } from '../src/tools/retouch/dabs'
import { Stroke } from '../src/stroke'
import { blank, type Pixels } from '../src/pixels'

type RGB = [number, number, number]

function canvas(width: number, height: number, fill: (x: number, y: number) => RGB | null) {
  const p = blank(width, height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = fill(x, y)
      if (c) p.data.set([...c, 255], (y * width + x) * 4)
    }
  return p
}

const px = (p: Pixels, x: number, y: number) => [
  ...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4),
]

/** dabs along the points as the Brush lays them, `step` px apart (default a quarter of the size) */
function drag(
  points: [number, number][],
  r: number,
  dab: (x: number, y: number, r: number) => void,
  step = r / 2,
) {
  let last: [number, number, number] | null = null
  for (const [x, y] of points) last = dabsTo(last, x, y, r, step / r, dab)
}

/** red on the left half, blue on the right */
const twoColours = (w: number, h: number) =>
  canvas(w, h, (x) => (x < w / 2 ? [255, 0, 0] : [0, 0, 255]))

/** a seeded stand-in for batch 2's paper grain: value noise, 0–255 */
function noiseGrain(size: number, seed = 7): Grain {
  let s = seed
  const rand = () => (s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32
  const data = new Uint8Array(size * size)
  for (let i = 0; i < data.length; i++) data[i] = Math.round(rand() * 255)
  return { width: size, height: size, data }
}

describe('wet media: colour pickup', () => {
  it('with no pickup the brush lays its own colour', () => {
    const p = twoColours(40, 20)
    const mix = new WetMix(p, {
      color: [0, 255, 0],
      size: 8,
      opacity: 1,
      hardness: 1,
      pickup: 0,
      wetness: 1,
    })
    drag(
      [
        [4, 10],
        [36, 10],
      ],
      4,
      (x, y, r) => mix.dab(x, y, r),
    )
    expect(px(p, 10, 10)).toEqual([0, 255, 0, 255])
    expect(px(p, 30, 10)).toEqual([0, 255, 0, 255])
    expect(px(p, 10, 2)).toEqual([255, 0, 0, 255])
  })

  it('a pickup dab paints round its own centre, however far its step', () => {
    for (const step of [0.4, 5, 30]) {
      const p = canvas(80, 40, () => null)
      const mix = new WetMix(p, {
        color: [0, 255, 0],
        size: 40,
        opacity: 1,
        hardness: 1,
        pickup: 0.5,
        wetness: 1,
      })
      mix.dab(20, 20, 20)
      mix.dab(20 + step, 20, 20)
      // the tip's far edge, a pixel inside the second dab's reach
      expect(px(p, Math.floor(20 + step + 18.5), 20)[3], `step ${step}`).toBeGreaterThan(0)
    }
  })

  it("a pickup dab's places along its step read the paper under the pixel, not under the tip", () => {
    const p = canvas(60, 30, () => null)
    let off = 0
    let read = 0
    const at = [10.3, 15.2]
    const mix = new WetMix(p, {
      color: [0, 255, 0],
      size: 12,
      opacity: 1,
      hardness: 1,
      pickup: 0.5,
      wetness: 1,
      // Stroke.wetCover reads the paper at the dab's centre plus (px, py) plus (dx, dy)
      cover: (dx, dy, r, px, py) => {
        // the reservoir's own reads (its cells, not the canvas's pixels) give no place
        if (px === undefined || py === undefined) return Math.hypot(dx, dy) < r ? 1 : 0
        const x = at[0]! + px + dx - 0.5
        const y = at[1]! + py + dy - 0.5
        off = Math.max(off, Math.abs(x - Math.round(x)), Math.abs(y - Math.round(y)))
        read++
        return Math.hypot(dx, dy) < r ? 1 : 0
      },
    })
    mix.dab(at[0]!, at[1]!, 6)
    at[0] = 12.1
    at[1] = 15.9
    mix.dab(at[0], at[1], 6)
    expect(read).toBeGreaterThan(0)
    expect(off).toBeLessThan(1e-9)
  })

  it('a drag carries colour from where the brush has been', () => {
    const p = twoColours(60, 20)
    const mix = new WetMix(p, {
      color: [0, 255, 0],
      size: 8,
      opacity: 1,
      hardness: 1,
      pickup: 0.8,
      wetness: 0.8,
    })
    drag(
      [
        [6, 10],
        [54, 10],
      ],
      4,
      (x, y, r) => mix.dab(x, y, r),
    )
    // just past the border the paint holds the red picked up on the left
    const [r, , b] = px(p, 33, 10)
    expect(r).toBeGreaterThan(40)
    // and the blue it now picks up mixes in further on
    expect(b).toBeGreaterThan(20)
    // the red fades as the brush travels on through blue
    expect(px(p, 50, 10)[0]!).toBeLessThan(r!)
  })

  it('a plain opacity brush carries no colour', () => {
    const p = twoColours(60, 20)
    const mix = new WetMix(p, {
      color: [0, 255, 0],
      size: 8,
      opacity: 0.5,
      hardness: 1,
      pickup: 0,
      wetness: 1,
    })
    drag(
      [
        [6, 10],
        [54, 10],
      ],
      4,
      (x, y, r) => mix.dab(x, y, r),
    )
    // in the blue half there is never any red, however the dabs blend
    for (let x = 31; x < 58; x++) expect(px(p, x, 10)[0]).toBe(0)
  })

  it('wetter paint carries picked colour further', () => {
    const redAt = (wetness: number) => {
      // pick up red, then go on over white so only the carried red shows
      const p = canvas(80, 20, (x) => (x < 40 ? [255, 0, 0] : [255, 255, 255]))
      const mix = new WetMix(p, {
        color: [255, 255, 255],
        size: 8,
        opacity: 1,
        hardness: 1,
        pickup: 0.6,
        wetness,
      })
      drag(
        [
          [6, 10],
          [76, 10],
        ],
        4,
        (x, y, r) => mix.dab(x, y, r),
      )
      return 255 - px(p, 56, 10)[1]!
    }
    expect(redAt(0.9)).toBeGreaterThan(redAt(0.3) + 10)
  })

  it('the dab spacing does not change the balance of picked and brush colour', () => {
    // a black brush on white: the reservoir settles between them by the two rates alone
    const grey = (step: number, wetness: number) => {
      const p = canvas(80, 20, () => [255, 255, 255])
      const mix = new WetMix(p, {
        color: [0, 0, 0],
        size: 16,
        opacity: 1,
        hardness: 1,
        pickup: 0.9,
        wetness,
      })
      drag(
        [
          [8, 10],
          [72, 10],
        ],
        8,
        (x, y, r) => mix.dab(x, y, r),
        step,
      )
      return px(p, 60, 10)[0]!
    }
    for (const wetness of [0, 0.5]) {
      const [a, b, c] = [1, 2, 4].map((step) => grey(step, wetness))
      expect(Math.abs(a! - b!)).toBeLessThanOrEqual(3)
      expect(Math.abs(a! - c!)).toBeLessThanOrEqual(3)
    }
  })

  it('pickup takes up only selected pixels', () => {
    const p = twoColours(60, 20)
    const mask = new Uint8Array(60 * 20)
    for (let y = 0; y < 20; y++) for (let x = 30; x < 60; x++) mask[y * 60 + x] = 255
    const mix = new WetMix(p, {
      color: [0, 255, 0],
      size: 8,
      opacity: 1,
      hardness: 1,
      pickup: 0.8,
      wetness: 1,
      mask,
    })
    drag(
      [
        [6, 10],
        [54, 10],
      ],
      4,
      (x, y, r) => mix.dab(x, y, r),
    )
    // the red outside the selection never gets into the brush
    for (let x = 30; x < 56; x++) expect(px(p, x, 10)[0]).toBeLessThanOrEqual(1)
    expect(px(p, 10, 10)).toEqual([255, 0, 0, 255])
  })

  it('the dab spacing does not change the pickup', () => {
    const run = (step: number) => {
      const p = twoColours(60, 20)
      const mix = new WetMix(p, {
        color: [0, 255, 0],
        size: 10,
        opacity: 1,
        hardness: 1,
        pickup: 0.5,
        wetness: 0.7,
      })
      drag(
        [
          [6, 10],
          [54, 10],
        ],
        5,
        (x, y, r) => mix.dab(x, y, r),
        step,
      )
      return [36, 44, 50].map((x) => px(p, x, 10))
    }
    const dense = run(1)
    const sparse = run(3)
    for (let i = 0; i < dense.length; i++)
      for (let c = 0; c < 3; c++) expect(Math.abs(dense[i]![c]! - sparse[i]![c]!)).toBeLessThan(24)
  })

  it('picking up transparent pixels thins the paint without darkening it', () => {
    const p = blank(40, 20)
    const mix = new WetMix(p, {
      color: [255, 0, 0],
      size: 8,
      opacity: 1,
      hardness: 1,
      pickup: 0.6,
      wetness: 1,
    })
    drag(
      [
        [4, 10],
        [36, 10],
      ],
      4,
      (x, y, r) => mix.dab(x, y, r),
    )
    const [r, g, b, a] = px(p, 30, 10)
    expect(a).toBeLessThan(255)
    expect(a).toBeGreaterThan(0)
    expect([r, g, b]).toEqual([255, 0, 0])
  })

  it('pickup keeps to the selection', () => {
    const p = twoColours(40, 20)
    const mask = new Uint8Array(40 * 20)
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) mask[y * 40 + x] = 255
    const touched: number[][] = []
    const mix = new WetMix(p, {
      color: [0, 255, 0],
      size: 8,
      opacity: 1,
      hardness: 1,
      pickup: 0.5,
      wetness: 1,
      mask,
      touch: (...box) => touched.push(box),
    })
    drag(
      [
        [4, 10],
        [36, 10],
      ],
      4,
      (x, y, r) => mix.dab(x, y, r),
    )
    expect(px(p, 10, 10)[1]).toBeGreaterThan(100)
    expect(px(p, 30, 10)).toEqual([0, 0, 255, 255])
    expect(touched.length).toBeGreaterThan(0)
  })
})

describe('wet media: watercolour wash', () => {
  const white = (w: number, h: number) => canvas(w, h, () => [255, 255, 255])
  const washStroke = (
    p: Pixels,
    o: Partial<ConstructorParameters<typeof Wash>[1]> = {},
    y = 20,
  ) => {
    const wash = new Wash(p, {
      color: [0, 80, 200],
      size: 16,
      opacity: 0.5,
      hardness: 1,
      edgeDarkening: 0,
      granulation: 0,
      ...o,
    })
    drag(
      [
        [10, y],
        [70, y],
      ],
      8,
      (x, yy, r) => wash.dab(x, yy, r),
    )
    return wash
  }

  it('a wash does not build up where its dabs overlap', () => {
    const p = white(80, 40)
    washStroke(p).finish()
    const inside = px(p, 40, 20)
    expect(px(p, 20, 20)).toEqual(inside)
    expect(px(p, 40, 14)).toEqual(inside)
    // half the paint over white: the colour halfway to white
    expect(inside).toEqual([128, 168, 227, 255])
  })

  it("edge darkening darkens the footprint's border, not its inside", () => {
    const p = white(80, 40)
    washStroke(p, { edgeDarkening: 1 }).finish()
    const centre = px(p, 40, 20)
    const border = px(p, 40, 13)
    expect(border[0]!).toBeLessThan(centre[0]! - 30)
    // the inside keeps the plain wash's colour
    expect(centre).toEqual([128, 168, 227, 255])
    // outside the footprint nothing changes
    expect(px(p, 40, 5)).toEqual([255, 255, 255, 255])
  })

  it('edge darkening along a stroke leaves no rings', () => {
    const p = white(80, 40)
    washStroke(p, { edgeDarkening: 1 }).finish()
    for (const y of [14, 20]) {
      const row = Array.from({ length: 30 }, (_, i) => px(p, 25 + i, y)[0]!)
      expect(Math.max(...row) - Math.min(...row)).toBeLessThanOrEqual(1)
    }
  })

  it('the wash shows plain until the stroke ends', () => {
    const p = white(80, 40)
    const wash = washStroke(p, { edgeDarkening: 1 })
    expect(px(p, 40, 13)).toEqual(px(p, 40, 20))
    wash.finish()
    expect(px(p, 40, 13)[0]!).toBeLessThan(px(p, 40, 20)[0]!)
  })

  it("granulation darkens the grain's valleys and keeps the mean", () => {
    const grain = noiseGrain(16)
    const plain = white(80, 40)
    washStroke(plain).finish()
    const p = white(80, 40)
    washStroke(p, { granulation: 0.8, grain }).finish()
    let valley = 0
    let peak = 0
    let sum = 0
    let plainSum = 0
    let n = 0
    for (let y = 16; y < 25; y++)
      for (let x = 20; x < 60; x++) {
        const g = grain.data[(y % 16) * 16 + (x % 16)]!
        const v = px(p, x, y)[0]!
        if (g < 40) valley = Math.max(valley, 255 - v)
        if (g > 215) peak = Math.max(peak, 255 - v)
        sum += v
        plainSum += px(plain, x, y)[0]!
        n++
      }
    expect(valley).toBeGreaterThan(peak + 20)
    expect(Math.abs(sum / n - plainSum / n)).toBeLessThan(8)
  })

  it('a wash multiplies over the colour under it', () => {
    const p = canvas(80, 40, (x) => (x < 40 ? [255, 255, 0] : [255, 255, 255]))
    const wash = new Wash(p, {
      color: [0, 255, 255],
      size: 16,
      opacity: 1,
      hardness: 1,
      edgeDarkening: 0,
      granulation: 0,
    })
    drag(
      [
        [10, 20],
        [70, 20],
      ],
      8,
      (x, y, r) => wash.dab(x, y, r),
    )
    wash.finish()
    // yellow × cyan is green, as glazes mix
    expect(px(p, 20, 20)).toEqual([0, 255, 0, 255])
    expect(px(p, 60, 20)).toEqual([0, 255, 255, 255])
    // into a transparent layer it paints its own colour
    const t = blank(80, 40)
    const w2 = new Wash(t, {
      color: [0, 255, 255],
      size: 16,
      opacity: 0.5,
      hardness: 1,
      edgeDarkening: 0,
      granulation: 0,
    })
    drag(
      [
        [10, 20],
        [70, 20],
      ],
      8,
      (x, y, r) => w2.dab(x, y, r),
    )
    w2.finish()
    expect(px(t, 40, 20)).toEqual([0, 255, 255, 128])
  })

  it('a wash keeps to the selection', () => {
    const p = white(80, 40)
    const mask = new Uint8Array(80 * 40)
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) mask[y * 80 + x] = 255
    washStroke(p, { edgeDarkening: 1, mask }).finish()
    expect(px(p, 20, 20)[0]).toBeLessThan(255)
    expect(px(p, 60, 20)).toEqual([255, 255, 255, 255])
  })
})

describe('wet media: fields', () => {
  it('edge darkening or granulation makes a wash, else pickup a mix, else the plain brush', () => {
    expect(wetKind({ edgeDarkening: 0.5 })).toBe('wash')
    expect(wetKind({ granulation: 0.2, pickup: 0.5 })).toBe('wash')
    expect(wetKind({ pickup: 0.3 })).toBe('mix')
    expect(wetKind({})).toBeNull()
  })
})

describe('wet media: the layer before the stroke', () => {
  it('TileEdit.originalRow reads a row across touched and untouched tiles as it was', () => {
    const p = canvas(600, 4, (x) => [x % 256, 0, 0])
    const before = new Uint8ClampedArray(p.data)
    const edit = new TileEdit(() => p, 'brush')
    edit.touch(250, 0, 300, 4)
    p.data.fill(9, (600 + 250) * 4, (600 + 300) * 4)
    const row = new Uint8ClampedArray(400 * 4)
    edit.originalRow(100, 500, 1, row)
    expect([...row]).toEqual([...before.subarray((600 + 100) * 4, (600 + 500) * 4)])
  })
})

/**
 * The budgets as multiples of the plain Brush's time on the same path, measured in the same
 * run, so a loaded machine slows both alike. Measured 2026-12-14: a pickup dab 1.4–2.8
 * plain dabs (60 and 300 px), a wash dab 0.5–0.9, the wash's finish 0.3–0.5 of the whole
 * plain stroke; the budgets leave about twice that.
 */
const RATIO = { mix: 6, wash: 2, finish: 1 }

describe('wet media: performance', () => {
  it('a 500-dab stroke on a 2000 px canvas stays within the per-dab budget', () => {
    const size = 2000
    const points: [number, number][] = []
    // a wavy stroke of a 60 px brush (dabs 15 px apart) across the canvas and back, twice: about 500 dabs
    for (let i = 0; i <= 400; i++) {
      const t = (i / 100) % 2
      points.push([100 + 1800 * (t < 1 ? t : 2 - t), 300 + i * 3.5 + 80 * Math.sin(i / 8)])
    }
    type Brush = { dab(x: number, y: number, r: number): void; finish?(): void }
    // as the editor will call them: the undo tiles give the boxes and the pixels before the stroke
    type Make = (
      p: Pixels,
      touch: (x0: number, y0: number, x1: number, y1: number) => void,
      original: Original,
    ) => Brush
    const time = (make: Make, path = points, r = 30, step = r / 2) => {
      const p = canvas(size, size, (x) => (x < size / 2 ? [200, 40, 40] : [40, 40, 200]))
      const edit = new TileEdit(() => p, 'brush')
      const brush = make(
        p,
        (...box) => edit.touch(...box),
        (x0, x1, y, out) => edit.originalRow(x0, x1, y, out),
      )
      let dabs = 0
      const t0 = performance.now()
      drag(path, r, (x, y, rr) => (dabs++, brush.dab(x, y, rr)), step)
      const t1 = performance.now()
      brush.finish?.()
      const t2 = performance.now()
      return { perDab: (t1 - t0) / dabs, finish: t2 - t1, dabs }
    }
    const mixOf =
      (size: number): Make =>
      (p, touch, original) =>
        new WetMix(
          p,
          {
            color: [240, 220, 60],
            size,
            opacity: 1,
            hardness: 0.6,
            pickup: 0.5,
            wetness: 0.7,
            touch,
          },
          original,
        )
    const mix = time(mixOf(60))
    const wash = time(
      (p, touch, original) =>
        new Wash(
          p,
          {
            color: [30, 80, 160],
            size: 60,
            opacity: 0.4,
            hardness: 0.6,
            edgeDarkening: 0.8,
            granulation: 0.5,
            grain: noiseGrain(64),
            touch,
          },
          original,
        ),
    )
    // the largest brush, 300 px, at the wet brushes' spacing (an eighth of the size)
    const big = time(
      mixOf(300),
      [
        [300, 1000],
        [1700, 1000],
      ],
      150,
      300 / 8,
    )
    // the plain Brush's dabs on the same paths: the yardstick, as slow as the machine is
    const plainOf =
      (size: number): Make =>
      (p) => {
        const stroke = new Stroke(p, new TileEdit(() => p, 'brush'), {
          mode: 'brush',
          size,
          opacity: 1,
          hardness: 0.6,
          color: [240, 220, 60],
        })
        return { dab: (x, y) => stroke.to(x, y) }
      }
    const plain = time(plainOf(60))
    const plainBig = time(
      plainOf(300),
      [
        [300, 1000],
        [1700, 1000],
      ],
      150,
      75,
    )
    console.info(
      `a dab: plain ${plain.perDab.toFixed(3)} ms, wet mix ${mix.perDab.toFixed(3)} ms, wash ${wash.perDab.toFixed(3)} ms (${mix.dabs} dabs), wash finish ${wash.finish.toFixed(1)} ms; 300 px: plain ${plainBig.perDab.toFixed(2)} ms, wet mix ${big.perDab.toFixed(2)} ms`,
    )
    expect(mix.dabs).toBeGreaterThan(400)
    expect(mix.perDab).toBeLessThan(RATIO.mix * plain.perDab)
    expect(wash.perDab).toBeLessThan(RATIO.wash * plain.perDab)
    expect(big.perDab).toBeLessThan(RATIO.mix * plainBig.perDab)
    expect(wash.finish).toBeLessThan(RATIO.finish * plain.perDab * plain.dabs)
  })
})
