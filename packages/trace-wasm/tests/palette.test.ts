// SPDX-License-Identifier: Apache-2.0
// Verify automatic, fixed and custom palettes and black-and-white tracing.
import { Buffer } from 'node:buffer'
import { expect, it } from 'vitest'
import { binarize, quantize } from '../src/palette'
import { prepass } from '../src/prepass'
import { NONE, type LabelMap, type Rgb } from '../src/types'
import { fixture, REAL, scene } from './png'

const automatic = { colors: 0, detail: 40, palette: null }

function stripes(colors: Rgb[]) {
  const height = 32
  const width = 48 * colors.length
  const data = new Uint8ClampedArray(width * height * 4)
  for (let p = 0; p < width * height; p++)
    data.set([...colors[Math.floor((p % width) / 48)]!, 255], p * 4)
  return { width, height, data }
}

function expectUsedPalette(map: LabelMap) {
  const labels = new Set(map.labels)
  labels.delete(NONE)
  expect([...labels].sort((a, b) => a - b)).toEqual(map.palette.map((_, i) => i))
}

it('uses three automatic colours for a three-colour drawing with antialiased edges', () => {
  const source = stripes([
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
  ])
  for (let y = 0; y < source.height; y++) {
    source.data.set([128, 128, 0], (y * source.width + 47) * 4)
    source.data.set([0, 128, 128], (y * source.width + 95) * 4)
  }
  const map = quantize(source, automatic)
  expect(map.palette).toHaveLength(3)
  expect(new Set([map.labels[24], map.labels[72], map.labels[120]]).size).toBe(3)
  expectUsedPalette(map)
})

it('uses four to eight automatic colours for the logo', () => {
  const map = quantize(scene('logo'), automatic)
  expect(map.palette.length).toBeGreaterThanOrEqual(4)
  expect(map.palette.length).toBeLessThanOrEqual(8)
  expect(map.scale).toBe(1)
  expectUsedPalette(map)
})

it('maps a transparent logo background to no colour', () => {
  const source = scene('logo')
  const logo = { ...source, data: source.data.slice() }
  const [r, g, b] = logo.data
  for (let p = 0; p < logo.data.length; p += 4) {
    if (logo.data[p] === r && logo.data[p + 1] === g && logo.data[p + 2] === b)
      logo.data[p + 3] = 127
  }
  const map = quantize(logo, automatic)
  let transparent = 0
  for (let p = 0; p < map.labels.length; p++) {
    if (map.labels[p] === NONE) transparent++
    if ((map.labels[p] === NONE) !== logo.data[p * 4 + 3]! < 128)
      throw new Error('Label does not match alpha')
  }
  expect(transparent).toBeGreaterThan(0)
  expectUsedPalette(map)
})

it.skipIf(!REAL)(
  'uses twelve to twenty-four automatic colours on the photo within 1.5 seconds of CPU time',
  () => {
    const photo = fixture('photo')
    const start = process.cpuUsage()
    const map = quantize(photo, automatic)
    const { user, system } = process.cpuUsage(start)
    expect(map.palette.length).toBeGreaterThanOrEqual(12)
    expect(map.palette.length).toBeLessThanOrEqual(24)
    expectUsedPalette(map)
    expect((user + system) / 1000).toBeLessThan(1500)
  },
)

it.skipIf(!REAL)('uses exactly five colours when five are requested', () => {
  const map = quantize(fixture('photo'), { ...automatic, colors: 5 })
  expect(map.palette).toHaveLength(5)
  expectUsedPalette(map)
})

it('honours a fixed colour count for similar colours and drops to the number available', () => {
  const source = stripes([
    [105, 105, 105],
    [106, 106, 106],
    [107, 107, 107],
    [108, 108, 108],
    [109, 109, 109],
  ])
  const five = quantize(source, { ...automatic, colors: 5 })
  const eight = quantize(source, { ...automatic, colors: 8 })
  expect(five.palette).toHaveLength(5)
  expect(eight.palette).toHaveLength(5)
  expectUsedPalette(five)
  expectUsedPalette(eight)
})

it('assigns every opaque pixel to the nearest strict custom colour and drops unused colours', () => {
  const source = stripes([
    [230, 4, 6],
    [5, 220, 2],
  ])
  source.data[3] = 127
  source.data[7] = 128
  const colors: Rgb[] = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
  ]
  const map = quantize(source, { ...automatic, palette: { colors, strict: true } })
  expect(map.palette).toEqual(colors.slice(0, 2))
  expect([map.labels[0], map.labels[1], map.labels[48]]).toEqual([NONE, 0, 1])
  expectUsedPalette(map)
})

it('a strict palette keeps its first 254 colours, so no colour becomes a hole', () => {
  // a label is a byte and 255 is no colour: the 256th colour would be a hole, the 257th wrap
  const colors = Array.from({ length: 300 }, (_, i) => [i % 256, i >> 8, 128] as Rgb)
  const map = quantize(stripes([colors[255]!, colors[256]!, colors[10]!]), {
    ...automatic,
    palette: { colors, strict: true },
  })
  expect([map.labels[0], map.labels[48], map.labels[96]]).not.toContain(NONE)
  expect(map.palette).toContainEqual(colors[10])
  expect(map.palette).not.toContainEqual(colors[255])
  expect(map.palette).not.toContainEqual(colors[256])
  expectUsedPalette(map)
})

it('snaps nearby centres to a custom colour and keeps a far colour', () => {
  const source = stripes([
    [220, 15, 15],
    [250, 0, 0],
    [0, 0, 255],
  ])
  const map = quantize(source, {
    ...automatic,
    colors: 3,
    palette: { colors: [[255, 0, 0]], strict: false },
  })
  expect(map.palette).toHaveLength(2)
  expect(map.palette).toContainEqual([255, 0, 0])
  expect(map.palette).toContainEqual([0, 0, 255])
  expect(map.labels[0]).toBe(map.labels[48])
  expectUsedPalette(map)
})

it.skipIf(!REAL)('produces identical palettes and labels on repeated runs', () => {
  const source = fixture('cartoon')
  const first = quantize(source, automatic)
  const second = quantize(source, automatic)
  expect(first.palette).toEqual(second.palette)
  expect(Buffer.compare(first.labels, second.labels)).toBe(0)
})

it('uses Otsu thresholding and preserves transparency in black and white mode', () => {
  const source = stripes([
    [30, 30, 30],
    [145, 145, 145],
    [220, 220, 220],
  ])
  source.data[3] = 0
  const map = binarize(source, false)
  expect(map.palette).toEqual([[0, 0, 0]])
  expect(map.scale).toBe(1)
  expect([map.labels[0], map.labels[1], map.labels[48], map.labels[96]]).toEqual([
    NONE,
    0,
    NONE,
    NONE,
  ])
})

it('keeps paper clear and traces scan ink in black', () => {
  const scan = prepass(scene('scan'), 'lineart')
  const map = binarize(scan, true)
  expect(map.palette).toEqual([[0, 0, 0]])
  const coverage =
    map.labels.reduce((sum, label) => sum + (label === 0 ? 1 : 0), 0) / map.labels.length
  expect(coverage).toBeGreaterThan(0.02)
  expect(coverage).toBeLessThan(0.3)
})

/** cream, with a block of each ink and a thin line of `line` ink, its pixels covered from
 * 40 % to fully, as along an anti-aliased stroke */
function inksAndLine(inks: Rgb[], line: Rgb) {
  const width = 120
  const height = 60
  const cream: Rgb = [250, 246, 238]
  const data = new Uint8ClampedArray(width * height * 4)
  for (let p = 0; p < width * height; p++) {
    const x = p % width
    const y = Math.floor(p / width)
    let c = cream
    inks.forEach((ink, i) => {
      if (y >= 10 && y < 30 && x >= 10 + i * 30 && x < 30 + i * 30) c = ink
    })
    if (y === 45 && x >= 10 && x < 110) {
      const cover = [1, 0.7, 0.4, 0.7][x % 4]!
      c = cream.map((v, i) => Math.round(v + (line[i]! - v) * cover)) as Rgb
    }
    data.set([...c, 255], p * 4)
  }
  return { width, height, data }
}

it("a graphic's thin line takes its own ink, not a nearer third colour", () => {
  const dark: Rgb = [34, 34, 34]
  const red: Rgb = [179, 33, 43]
  const map = quantize(inksAndLine([dark, red], dark), {
    ...automatic,
    snapEdges: true,
    flatColours: true,
  })
  const label = (x: number, y: number) => map.labels[y * map.width + x]!
  const darkLabel = label(15, 15)
  // the whole line is ink, its fainter pixels too (or it would break); none is red
  for (let x = 12; x < 108; x++) expect(label(x, 45)).toBe(darkLabel)
})

it('a graphic keeps two near shades apart when each fills a block', () => {
  const maroon: Rgb = [55, 6, 23]
  const red: Rgb = [157, 2, 8]
  const map = quantize(inksAndLine([maroon, red], maroon), {
    ...automatic,
    snapEdges: true,
    flatColours: true,
  })
  expect(map.labels[15 * map.width + 15]).not.toBe(map.labels[15 * map.width + 45])
})
