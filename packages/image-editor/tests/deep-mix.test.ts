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
/** smooth slopes, as a sky has: many samples to each 8-bit level */
const slope = (channels: 1 | 3) => {
  const out = writePng16(W, H, channels)
  const samples = new Uint16Array(W * H * channels)
  for (let y = 0; y < H; y++) {
    for (let i = 0; i < W * channels; i++)
      samples[y * W * channels + i] =
        9000 + (i % channels) * 11000 + Math.floor(i / channels) * 97 + y * 41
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
    const src = { width: 1, height: 1, data: Float32Array.of(128.01, 128, 128, 255) }
    const out = { width: 1, height: 1, data: new Float32Array(4) }
    map.apply!(valuesOf('hslRanges', { reds: shift(0, 0, -100) }), src, out)
    expect(out.data[1]).toBeGreaterThan(120)
  })
})

describe('masks at 16 bits a channel', () => {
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
