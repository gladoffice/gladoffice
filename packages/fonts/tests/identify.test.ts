// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
// docs/spec/fonts.md, Identify a font. The pictures are made from the hosted fonts' outlines.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { identifyFont, inkMask, placeText, type Picture } from '../src/identify'
import { valuesOf } from '../src/identify/describe'
import { drawnFont } from '../src/identify/drawn'
import { SHAPES_FILE } from '../src/identify/load'
import { boundsOf, fill, type Box } from '../src/identify/raster'
import { decodeShapes, encodeShapes, type Face, type FaceShapes } from '../src/identify/shapes'
import { serveOwnOrigin } from './helpers'

const face = (family: string, weight = 400): Face => ({ family, weight, italic: false })
const LATIN = ['Lato', 'Oswald', 'Playfair Display', 'Pacifico', 'Roboto Mono', 'Lora']
const LETTERS_IN_USE = 'GardenPty2026'
let shapes: FaceShapes[]

beforeAll(async () => {
  serveOwnOrigin()
  shapes = []
  for (const family of LATIN)
    for (const weight of family === 'Pacifico' ? [400] : [400, 700])
      shapes.push({
        ...face(family, weight),
        values: valuesOf((await drawnFont(face(family, weight), LETTERS_IN_USE))!, LETTERS_IN_USE),
      })
  return () => vi.unstubAllGlobals()
}, 60_000)

/** words of `text` at `size` px from (x, baseline), dark blue on cream, turned by `deg` about (x, baseline) */
async function made(from: Face, text: string, size: number, deg = 0) {
  const [x, baseline] = [30, 90]
  const font = (await drawnFont(from, text))!
  const unit = size / font.unitsPerEm
  const [cos, sin] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
  const [width, height] = [420, 160]
  const picture: Picture = { width, height, data: new Uint8ClampedArray(width * height * 4) }
  const ink = new Float32Array(width * height)
  const words: { text: string; box: Box }[] = []
  let at = 0
  for (const word of text.split(' ')) {
    const outline = font.outline(word).map((p) =>
      p.map((v, i) => {
        // y stays up: a clockwise turn on the page is one the other way here
        const [px, py] = i % 2 ? [p[i - 1]! + at, v] : [v + at, p[i + 1]!]
        return i % 2 ? py * cos - px * sin : px * cos + py * sin
      }),
    )
    const [x0, y0, x1, y1] = boundsOf(outline)
    const box: Box = [x + x0 * unit, baseline - y1 * unit, x + x1 * unit, baseline - y0 * unit]
    fill(outline, box, width, height).data.forEach((v, i) => (ink[i] = Math.max(ink[i]!, v)))
    words.push({ text: word, box })
    at += font.advance(`${word} `)
  }
  ink.forEach((v, i) => {
    const mix = (fg: number, bg: number) => v * fg + (1 - v) * bg
    picture.data.set([mix(20, 250), mix(40, 245), mix(120, 230), 255], i * 4)
  })
  return { picture, words, x, baseline }
}

describe('identify a font', () => {
  it('the descriptors come back from their file as they were written', () => {
    expect(decodeShapes(encodeShapes(shapes))).toEqual(shapes)
  })

  it.each(LATIN)('finds a line set in %s first, with its colour', async (family) => {
    const { picture, words } = await made(face(family), 'Garden Party', 32)
    const found = await identifyFont(picture, words, { shapes: async () => shapes })
    expect(found!.matches[0]).toMatchObject({ family, weight: 400, italic: false })
    expect(found!.matches[0]!.score).toBeGreaterThan(0.9)
    expect(found!.color).toBe('#142878')
  })

  it('tells a bold from a regular', async () => {
    const { picture, words } = await made(face('Lato', 700), 'Garden 2026', 32)
    const found = await identifyFont(picture, words, { shapes: async () => shapes })
    expect(found!.matches[0]).toMatchObject({ family: 'Lato', weight: 700 })
  })

  it('places the text at the size, start and baseline it was read from', async () => {
    const from = face('Lato')
    const { picture, words, x, baseline } = await made(from, 'Garden Party', 32)
    const found = await identifyFont(picture, words, { shapes: async () => shapes })
    const placed = (await placeText(found!, 'Garden Party', from))!
    expect(placed.turn).toBeNull()
    expect(Math.abs(placed.size - 32)).toBeLessThan(0.4)
    expect(Math.abs(placed.x - x)).toBeLessThan(0.6)
    expect(Math.abs(placed.baseline - baseline)).toBeLessThan(0.6)
  })

  it('a line turned by a few degrees is measured level and placed turned', async () => {
    const from = face('Playfair Display')
    const { picture, words, x, baseline } = await made(from, 'Garden Party', 32, 3)
    const found = await identifyFont(picture, words, { shapes: async () => shapes })
    expect(found!.matches[0]!.family).toBe('Playfair Display')
    expect(Math.abs(found!.line.angle - 3)).toBeLessThan(0.3)
    const placed = (await placeText(found!, 'Garden Party', from))!
    const [a, b, c, d, e, f] = placed.turn!
    expect(Math.abs(placed.size - 32)).toBeLessThan(0.8)
    expect(Math.abs(a * placed.x + c * placed.baseline + e - x)).toBeLessThan(1.5)
    expect(Math.abs(b * placed.x + d * placed.baseline + f - baseline)).toBeLessThan(1.5)
  })

  it('a Japanese line is compared with the Japanese fonts, without descriptors', async () => {
    const { picture, words } = await made(face('Zen Kurenaido'), '春の会', 40)
    const asked: string[] = []
    const found = await identifyFont(picture, words, {
      language: 'jpn',
      shapes: () => Promise.reject(new Error('not needed')),
      // three of them stand for all: each is a large file
      draw: async (f, text) => {
        asked.push(f.family)
        return ['Zen Kurenaido', 'Noto Sans JP', 'Yuji Mai'].includes(f.family)
          ? drawnFont(f, text)
          : null
      },
    })
    expect(found!.matches[0]!.family).toBe('Zen Kurenaido')
    expect(asked).toContain('Noto Sans JP')
    expect(asked).not.toContain('Lato')
  }, 30_000)

  it('a sign below the baseline keeps its place in the file', () => {
    const values = shapes[0]!.values.slice()
    // a brush script's full stop: bottom and top both below 0; and an ascender past half a byte
    values.set([30, 2, 10, -40, -20, 40], 0)
    values.set([60, 2, 50, -5, 140, 30], 6)
    const faces = [{ ...shapes[0]!, values }, ...shapes.slice(1)]
    expect(decodeShapes(encodeShapes(faces))).toEqual(faces)
  })

  it.each([
    ['Noto Sans Arabic', 'Hi مرحبا', 'مرحبا'],
    ['Noto Sans Thai', 'A น้ำ', 'น้ำ'],
  ])(
    '%s shapes its own script in a line with Latin as it does alone',
    async (family, line, word) => {
      const font = (await drawnFont(face(family), line))!
      const [first] = line.split(word)
      expect(font.advance(line)).toBeCloseTo(font.advance(first!) + font.advance(word), 3)
      const alone = (await drawnFont(face(family), word))!
      expect(font.advance(word)).toBeCloseTo(alone.advance(word), 3)
      expect(boundsOf(font.outline(word)).map(Math.round)).toEqual(
        boundsOf(alone.outline(word)).map(Math.round),
      )
    },
  )

  it('a Thai tone mark stands above its vowel', async () => {
    const font = (await drawnFont(face('Noto Sans Thai'), 'น้ำ'))!
    const plain = (await drawnFont(face('Noto Sans Thai'), 'นำ'))!
    expect(boundsOf(font.outline('น้ำ'))[3]).toBeGreaterThan(boundsOf(plain.outline('นำ'))[3] + 50)
  })

  it('fails when the fonts cannot be had, and is tried again', async () => {
    const { picture, words } = await made(face('Lato'), 'Garden', 32)
    const options = { shapes: async () => shapes }
    const offline = () => Promise.reject(new Error('offline'))
    await expect(identifyFont(picture, words, { ...options, draw: offline })).rejects.toThrow(
      /could not be loaded/,
    )
    expect((await identifyFont(picture, words, options))!.matches[0]!.family).toBe('Lato')
  })

  it.each([false, true])(
    'marks a line by its height, whichever way it runs (upright: %s)',
    (up) => {
      const [width, height] = up ? [120, 420] : [420, 120]
      const data = new Uint8ClampedArray(width * height * 4).fill(255)
      const bar = ([x0, y0, x1, y1]: Box) => {
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) data.set([0, 0, 0], (y * width + x) * 4)
      }
      const turned = (b: Box): Box => (up ? [b[1], b[0], b[3], b[2]] : b)
      // letters 30 px high, and a rule 30 px from them
      for (let x = 20; x < 380; x += 20) bar(turned([x, 20, x + 8, 50]))
      bar(turned([20, 80, 400, 84]))
      const mask = new Uint8Array(width * height)
      inkMask({ width, height, data }, turned([20, 20, 388, 50]), 30, mask)
      const at = (x: number, y: number) => mask[up ? x * width + y : y * width + x]
      expect(at(24, 30)).toBe(255)
      expect(at(200, 82)).toBe(0)
    },
  )

  it('gives nothing for words that cannot be told from the ground, and stops when asked', async () => {
    const { picture, words } = await made(face('Lato'), 'Garden', 32)
    const plain = { ...picture, data: new Uint8ClampedArray(picture.data.length).fill(255) }
    expect(await identifyFont(plain, words, { shapes: async () => shapes })).toBeNull()
    const stop = new AbortController()
    const run = identifyFont(picture, words, {
      shapes: async () => shapes,
      signal: stop.signal,
      progress: () => stop.abort(),
    })
    await expect(run).rejects.toThrow(/abort/i)
  })

  const file = fileURLToPath(new URL(`../hosted/font-shapes/${SHAPES_FILE}`, import.meta.url))
  // the file comes with the fonts' next asset pack
  it.skipIf(!existsSync(file))(
    'the hosted descriptors are the pinned file, small, and hold the fonts',
    () => {
      const bytes = readFileSync(file)
      expect(createHash('sha256').update(bytes).digest('hex').slice(0, 16)).toBe(
        SHAPES_FILE.replace('.bin', ''),
      )
      expect(bytes.length).toBeLessThan(150_000)
      const faces = decodeShapes(new Uint8Array(gunzipSync(bytes)))
      expect(new Set(faces.map((f) => f.family)).size).toBeGreaterThan(400)
      const lato = faces.find((f) => f.family === 'Lato' && f.weight === 400)!
      const own = shapes.find((f) => f.family === 'Lato' && f.weight === 400)!
      own.values.forEach((v, i) => v && expect(lato.values[i]).toBe(v))
    },
  )
})
