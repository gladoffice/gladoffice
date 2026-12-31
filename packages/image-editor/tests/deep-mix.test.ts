// SPDX-License-Identifier: Apache-2.0
// The adjustments that mix channels, and masks, at 16 bits a channel (docs/spec/image-editor.md,
// 16 bits a channel): one sum for both depths, the 8-bit side unchanged to the byte.
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { readPng16, writePng16 } from '@gladoffice/platform/png16'
import { adjustmentDef, renderOf } from '../src/adjust/registry'
import { PictureDoc } from '../src/doc'
import { deepPrint, deepSteps } from '../src/formats/deep'
import { deepFile } from '../src/formats/deep-file'
import { addAdjustmentLayer, install } from '../src/layers/model'
import { blank, type Pixels } from '../src/pixels'

const shift = (hue: number, saturation: number, lightness: number) => ({
  hue,
  saturation,
  lightness,
})
const inks = (cyan: number, magenta: number, yellow: number, black: number) => ({
  cyan,
  magenta,
  yellow,
  black,
})
/** each with values that reach every branch, and the 8-bit result's hash before 16 bits came in */
const MIXING: [id: string, values: object, hash: string][] = [
  ['hueSaturation', shift(37, 25, -12), '7674bcdb66c9'],
  [
    'hslRanges',
    { master: shift(5, 10, 0), reds: shift(20, -40, -100), blues: shift(-30, 60, 35) },
    '719adade7bc1',
  ],
  ['desaturate', {}, '4e403a31766b'],
  ['blackAndWhite', { reds: 70, tint: true }, '357f27795aa1'],
  ['blackAndWhite', { yellows: 130, blues: -40 }, 'a0c665b27698'],
  [
    'colorBalance',
    { shadows: [20, -30, 10], midtones: [-15, 40, 5], highlights: [60, 0, -45] },
    '6c7431a7abba',
  ],
  ['colorBalance', { midtones: [50, -20, 0], preserveLuminosity: false }, 'b31065f45009'],
  ['channelMixer', { red: { red: 70, green: 45, blue: -20, constant: 3 } }, '2109c3b3bdb3'],
  ['photoFilter', { density: 60 }, '70ebe909e42f'],
  [
    'selectiveColor',
    { reds: inks(-40, 20, 30, 10), neutrals: inks(15, 0, -25, 5) },
    '19a76b9831b9',
  ],
  [
    'selectiveColor',
    { absolute: true, whites: inks(0, 20, 60, 0), blues: inks(50, 0, 0, -30) },
    'e51eaa723e3d',
  ],
]
const valuesOf = (id: string, values: object) => ({ ...adjustmentDef(id)!.defaults(), ...values })

// ---- the same adjustments worked out by other formulas, channels 0–1: what a file must hold ----
type Rgb = [number, number, number]
const within = (v: number) => Math.min(1, Math.max(0, v))
const luma = ([r, g, b]: Rgb) => 0.299 * r + 0.587 * g + 0.114 * b
/** textbook HSL, all 0–1 */
function hslOf([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return [(h / 6 + 1) % 1, s, l]
}
function rgbOf([h, s, l]: Rgb): Rgb {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [h + 1 / 3, h, h - 1 / 3].map((at) => {
    const t = (at + 1) % 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    return t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
  }) as Rgb
}
function shifted(rgb: Rgb, by: ReturnType<typeof shift>): Rgb {
  const [h, s, l] = hslOf(rgb)
  const out = rgbOf([(h + by.hue / 360 + 2) % 1, Math.min(1, s * (1 + by.saturation / 100)), l])
  const light = Math.max(-1, Math.min(1, by.lightness / 100))
  return out.map((v) => (light < 0 ? v * (1 + light) : v + (1 - v) * light)) as Rgb
}
/** the reference of the case at `index` in `MIXING` */
const REFERENCE: ((rgb: Rgb) => Rgb)[] = [
  (rgb) => shifted(rgb, shift(37, 25, -12)),
  (rgb) => {
    const hue = hslOf(rgb)[0] * 360
    const part = (centre: number) => {
      const off = Math.min(Math.abs(hue - centre), 360 - Math.abs(hue - centre))
      return within((45 - off) / 30) * Math.min(1, (Math.max(...rgb) - Math.min(...rgb)) * 256)
    }
    const [red, blue] = [part(0), part(240)]
    return shifted(
      rgb,
      shift(5 + 20 * red - 30 * blue, 10 - 40 * red + 60 * blue, -100 * red + 35 * blue),
    )
  },
  (rgb) => [luma(rgb), luma(rgb), luma(rgb)],
  (rgb) => {
    const grey = greyOf(rgb, [70, 60, 40, 60, 20, 80]) * 255
    return [0xe1, 0xd3, 0xb3].map((t) =>
      within((grey <= 128 ? (t * grey) / 128 : t + ((255 - t) * (grey - 128)) / 127) / 255),
    ) as Rgb
  },
  (rgb) => {
    const grey = greyOf(rgb, [40, 130, 40, 60, -40, 80])
    return [grey, grey, grey]
  },
  (rgb) => {
    const moved = balanced(rgb, [20, -30, 10], [-15, 40, 5], [60, 0, -45])
    const [h, s] = hslOf(moved)
    return rgbOf([h, s, hslOf(rgb)[2]])
  },
  (rgb) => balanced(rgb, [0, 0, 0], [50, -20, 0], [0, 0, 0]),
  ([r, g, b]) => [within(0.7 * r + 0.45 * g - 0.2 * b + 0.03), g, b],
  (rgb) => {
    const seen = [0xec, 0x8a, 0].map((f, c) => rgb[c]! * (0.4 + (0.6 * f) / 255)) as Rgb
    return seen.map((v) => within(v + luma(rgb) - luma(seen))) as Rgb
  },
  (rgb) => {
    const [max, mid, min] = [...rgb].sort((a, b) => b - a) as Rgb
    const reds = rgb[0] === max ? max - mid : 0
    const neutrals = Math.max(0, 1 - Math.abs(max - 0.5) - Math.abs(min - 0.5))
    return rgb.map((v, c) =>
      within(1 - (1 - v) * (1 + reds * [-0.3, 0.3, 0.4][c]! + neutrals * [0.2, 0.05, -0.2][c]!)),
    ) as Rgb
  },
  (rgb) => {
    const [max, mid, min] = [...rgb].sort((a, b) => b - a) as Rgb
    const whites = Math.max(0, min * 2 - 1)
    const blues = rgb[2] === max ? max - mid : 0
    return rgb.map((v, c) =>
      within(v - whites * [0, 0.2, 0.6][c]! - blues * [0.2, -0.3, -0.3][c]!),
    ) as Rgb
  },
]
/** Black & White's grey by `percents` of red, yellow, green, cyan, blue, magenta */
function greyOf(rgb: Rgb, percents: number[]): number {
  const order = [0, 1, 2].sort((a, b) => rgb[b]! - rgb[a]!)
  const [hi, mid, lo] = order.map((c) => rgb[c]!) as Rgb
  const between = { 1: 1, 3: 3, 2: 5 }[order[0]! + order[1]!]!
  return within(
    lo + ((hi - mid) * percents[order[0]! * 2]! + (mid - lo) * percents[between]!) / 100,
  )
}
function balanced(rgb: Rgb, shadows: Rgb, midtones: Rgb, highlights: Rgb): Rgb {
  const l = hslOf(rgb)[2]
  const dark = within((1 / 3 - l) * 4 + 0.5)
  const light = within((l - 2 / 3) * 4 + 0.5)
  const between = within((l - 1 / 3) * 4 + 0.5) * within((2 / 3 - l) * 4 + 0.5)
  return rgb.map((v, c) =>
    within(v + 0.007 * (shadows[c]! * dark + midtones[c]! * between + highlights[c]! * light)),
  ) as Rgb
}

/** 52 steps a channel, every colour of them */
function colours(): Pixels {
  const out = blank(52 * 52, 52)
  for (let p = 0; p < 52 ** 3; p++)
    out.data.set(
      [(p % 52) * 5, (Math.floor(p / 52) % 52) * 5, Math.floor(p / 2704) * 5, p & 255],
      p * 4,
    )
  return out
}

const [W, H] = [256, 40]
/** by default smooth slopes, as a sky has: many samples to each 8-bit level */
const slope = (
  channels: 1 | 3,
  sample = (x: number, y: number, c: number) => 9000 + c * 11000 + x * 97 + y * 41,
) => {
  const out = writePng16(W, H, channels)
  const samples = new Uint16Array(W * H * channels)
  for (let y = 0; y < H; y++) {
    for (let i = 0; i < W * channels; i++)
      samples[y * W * channels + i] = sample(Math.floor(i / channels), y, i % channels)
    out.row(samples.subarray(y * W * channels, (y + 1) * W * channels))
  }
  const pixels = blank(W, H)
  for (let p = 0; p < W * H; p++)
    for (let c = 0; c < 4; c++)
      pixels.data[p * 4 + c] =
        c === 3 ? 255 : Math.round(samples[p * channels + (channels > 1 ? c : 0)]! / 257)
  return { source: out.end(), samples, pixels }
}

function docOf({ source, pixels }: ReturnType<typeof slope>): PictureDoc {
  const doc = new PictureDoc(W, H, pixels)
  doc.deep = deepPrint(source, pixels)!
  install(doc)
  return doc
}
const layer = (
  doc: PictureDoc,
  id: string,
  values: object = {},
  selection: Uint8Array | null = null,
) => addAdjustmentLayer(doc, id, valuesOf(id, values), id, doc.active, selection)

/** what a save writes, and in how many channels */
function saved(doc: PictureDoc, source: Uint8Array) {
  const steps = deepSteps(doc)!()
  const rows = readPng16(
    deepFile({ source, pixels: doc.layers[0]!.pixels, steps, type: 'image/png' })!,
  )!
  const samples: number[] = []
  rows.each((row) => samples.push(...row))
  return { samples, channels: rows.channels }
}

/** the furthest a sample lies from the canvas's pixel, in 8-bit levels */
function apart(samples: number[], doc: PictureDoc): number {
  const shown = doc.flatten().data
  return samples.reduce(
    (most, v, i) => Math.max(most, Math.abs(v / 257 - shown[Math.floor(i / 3) * 4 + (i % 3)]!)),
    0,
  )
}

describe('adjustments that mix channels', () => {
  it.each(MIXING)('%s %j gives an 8-bit picture the same bytes as before', (id, values, hash) => {
    const src = colours()
    const out = blank(src.width, src.height)
    renderOf(adjustmentDef(id)!, valuesOf(id, values))(src, out)
    expect(createHash('sha1').update(out.data).digest('hex').slice(0, 12)).toBe(hash)
  })

  it.each(MIXING)('%s %j is saved at 16 bits, as the canvas shows it', (id, values) => {
    const picture = slope(3)
    const doc = docOf(picture)
    layer(doc, id, values).opacity = 0.8
    const { samples } = saved(doc, picture.source)
    expect(new Set(samples).size).toBeGreaterThan(1000)
    expect(apart(samples, doc)).toBeLessThan(3)
  })

  it.each(MIXING.map(([id], i) => [id, i] as const))(
    '%s (case %i) at full opacity holds every sample worked out another way',
    (id, i) => {
      // all over the colours
      const picture = slope(
        3,
        (x, y, c) => (Math.imul((y * W + x) * 3 + c + 1, 2654435761) >>> 15) & 0xffff,
      )
      const doc = docOf(picture)
      layer(doc, id, MIXING[i]![1])
      const { samples } = saved(doc, picture.source)
      let most = 0
      for (let p = 0; p < W * H; p++) {
        const rgb = [0, 1, 2].map((c) => picture.samples[p * 3 + c]! / 65535) as Rgb
        REFERENCE[i]!(rgb).forEach((v, c) => {
          most = Math.max(most, Math.abs(samples[p * 3 + c]! - v * 65535))
        })
      }
      // half a sample of rounding
      expect(most).toBeLessThan(0.51)
    },
  )

  it('Threshold and Gradient map have 8 bits', () => {
    for (const id of ['threshold', 'gradientMap']) {
      const doc = docOf(slope(3))
      layer(doc, id)
      expect(deepSteps(doc)).toBeUndefined()
    }
  })

  it('a grey picture stays grey under them unless one tints it', () => {
    const grey = slope(1)
    for (const [id, values, channels] of [
      ['hueSaturation', shift(90, 50, 10), 1],
      ['blackAndWhite', {}, 1],
      ['blackAndWhite', { tint: true }, 3],
      ['photoFilter', {}, 3],
    ] as const) {
      const doc = docOf(grey)
      layer(doc, id, values)
      expect(saved(doc, grey.source).channels, id).toBe(channels)
    }
  })

  it('a grey between two 8-bit levels takes a colour range no more than its colour is worth', () => {
    const map = adjustmentDef('hslRanges')!
    const src = { width: 1, height: 1, data: Float64Array.of(128.01, 128, 128, 255) }
    const out = { width: 1, height: 1, data: new Float64Array(4) }
    map.apply!(valuesOf('hslRanges', { reds: shift(0, 0, -100) }), src, out)
    expect(out.data[1]).toBeGreaterThan(120)
  })
})

describe('masks at 16 bits a channel', () => {
  it('a black mask changes nothing: no shadow is lost between the layers round it, and grey stays grey', () => {
    const gamma = (value: number) => ({
      channels: [value, 1, 1, 1].map((g) => ({
        black: 0,
        gamma: g,
        white: 255,
        low: 0,
        high: 255,
      })),
    })
    const picture = slope(1, (x, y) => 3000 + x * 200 + y)
    for (const id of ['hueSaturation', 'photoFilter', 'levels']) {
      const doc = docOf(picture)
      layer(doc, 'levels', gamma(0.25))
      layer(doc, id, id === 'levels' ? gamma(3) : {}, new Uint8Array(W * H))
      layer(doc, 'levels', gamma(4))
      const { samples, channels } = saved(doc, picture.source)
      expect(channels, id).toBe(1)
      expect(samples, id).toEqual([...picture.samples])
    }
  })

  it('a mask partly black keeps those shadows too', () => {
    const gamma = (g: number) => ({
      channels: [g, 1, 1, 1].map((v) => ({ black: 0, gamma: v, white: 255, low: 0, high: 255 })),
    })
    const picture = slope(3, (x, y, c) => 3000 + x * 200 + y + c)
    const doc = docOf(picture)
    layer(doc, 'levels', gamma(0.25))
    layer(
      doc,
      'photoFilter',
      {},
      Uint8Array.from({ length: W * H }, (_, p) => (p % W < 100 ? 0 : 200)),
    )
    layer(doc, 'levels', gamma(4))
    const { samples } = saved(doc, picture.source)
    for (let p = 0; p < W * H; p++)
      if (p % W < 100)
        expect(samples.slice(p * 3, p * 3 + 3)).toEqual([
          ...picture.samples.slice(p * 3, p * 3 + 3),
        ])
  })

  it('keep the samples where they are black, and mix by their weight elsewhere', () => {
    const picture = slope(3)
    const weights = Uint8Array.from({ length: W * H }, (_, p) => (p % W < 100 ? 0 : p % W))
    for (const id of ['levels', 'hueSaturation']) {
      const doc = docOf(picture)
      const values =
        id === 'levels'
          ? {
              channels: [40, 0, 0, 0].map((black) => ({
                black,
                gamma: 1,
                white: 255,
                low: 0,
                high: 255,
              })),
            }
          : shift(60, 20, 5)
      layer(doc, 'invertColors')
      layer(doc, id, values, weights)
      layer(doc, 'invertColors')
      const { samples } = saved(doc, picture.source)
      for (let p = 0; p < W * H; p++)
        if (p % W < 100)
          expect(samples.slice(p * 3, p * 3 + 3)).toEqual([
            ...picture.samples.slice(p * 3, p * 3 + 3),
          ])
      expect(apart(samples, doc)).toBeLessThan(3)
      // a mask switched off is none
      doc.layers[2]!.mask!.visible = false
      expect(saved(doc, picture.source).samples.slice(0, 3)).not.toEqual([
        ...picture.samples.slice(0, 3),
      ])
    }
  })
})
