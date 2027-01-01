// SPDX-License-Identifier: Apache-2.0
// Trace image's Keep text as text (docs/spec/svg-editor.md, Trace image): the text lifted out of a
// picture. The recognizer and the font finder are stand-ins; the real ones run in the CLI's
// svg.test.ts.
import { describe, expect, it } from 'vitest'
import type { FoundFonts } from '@gladoffice/fonts/identify'
import type { OcrPass, OcrWord } from '@gladoffice/ocr'
import type { LoadFinder } from '../src/ocr/fonts'
import { liftText } from '../src/ocr/lift'
import { solid } from './harness'

const word = (text: string, line: number, confidence = 90): OcrWord => ({
  text,
  x0: 10,
  y0: line * 20 + 2,
  x1: 50,
  y1: line * 20 + 14,
  confidence,
  block: 0,
  line,
})
const reads = (words: OcrWord[], rotation: OcrPass['rotation'] = 0) => ({
  read: async (): Promise<OcrPass> => ({
    png: new Uint8Array(),
    width: 0,
    height: 0,
    rotation,
    words,
    score: 90,
  }),
  language: 'eng',
})

/** every line is in Lato 700, but for what `as` says of it by its text */
const finder = (
  as: Record<string, { score?: number; italic?: boolean; fits?: boolean }> = {},
): LoadFinder => {
  let asked = ''
  return async () => ({
    identifyFont: async (_picture, words) => {
      asked = words.map((w) => w.text).join(' ')
      const { score = 0.98, italic = false } = as[asked] ?? {}
      const matches = [{ family: 'Lato', weight: 700, italic, score }]
      return { matches, color: '#142878', line: {} } as unknown as FoundFonts
    },
    placeText: async (_found, text) => ({
      size: 12,
      x: 11,
      baseline: 30,
      ascent: 10,
      descent: 3,
      turn: null,
      fits: as[text]?.fits ?? true,
      outline: [[0, 0, 1, 0, 1, 0.5]],
    }),
    inkMask: (im, box, _thickness, to) => {
      for (let y = box[1]; y < box[3]; y++)
        to.fill(255, y * im.width + box[0], y * im.width + box[2])
    },
  })
}
/** a ground that shows: everything filled is green */
const fill = async (p: { width: number; height: number }) =>
  solid(p.width, p.height, [0, 200, 0, 255]).data
const white = () => solid(100, 80, [255, 255, 255, 255])
const at = (p: { width: number; data: Uint8ClampedArray }, x: number, y: number) => [
  ...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4),
]

describe('Keep text as text', () => {
  it('a line in a close font is lifted out with its font, size, place and colour, its ground repaired', async () => {
    const picture = white()
    const lifted = await liftText(picture, { ...reads([word('Hello', 0)]), load: finder(), fill })
    expect(lifted!.texts).toEqual([
      {
        text: 'Hello',
        family: 'Lato',
        weight: 700,
        size: 12,
        color: '#142878',
        x: 11,
        y: 30,
        rotation: 0,
        outline: [[0, -0, 1, -0, 1, -0.5]],
      },
    ])
    expect(at(lifted!.ground, 20, 5)).toEqual([0, 200, 0, 255])
    expect(at(lifted!.ground, 20, 40)).toEqual([255, 255, 255, 255])
    // the picture given is not written to
    expect(at(picture, 20, 5)).toEqual([255, 255, 255, 255])
  })

  it('letters in no close font, set apart, slanted or read unsurely stay in the picture', async () => {
    const words = [word('Far', 0), word('Apart', 1), word('Slanted', 2), word('Unsure', 3, 40)]
    const load = finder({ Far: { score: 0.9 }, Apart: { fits: false }, Slanted: { italic: true } })
    expect(await liftText(white(), { ...reads(words), load, fill })).toBeNull()
    const one = await liftText(white(), { ...reads([...words, word('Kept', 1.5)]), load, fill })
    expect(one!.texts.map((t) => t.text)).toEqual(['Kept'])
    expect(at(one!.ground, 20, 5)).toEqual([255, 255, 255, 255])
  })

  it('text on a transparent ground leaves it transparent', async () => {
    const clear = solid(100, 80, [0, 0, 0, 0])
    const lifted = await liftText(clear, { ...reads([word('Hello', 0)]), load: finder(), fill })
    expect(at(lifted!.ground, 20, 5)).toEqual([0, 0, 0, 0])
  })

  it('a picture read turned gives its text turned', async () => {
    const lifted = await liftText(white(), { ...reads([word('Up', 0)], 1), load: finder(), fill })
    // read a quarter turn clockwise: (x, y) was at (y, height - x), its text running upwards
    expect(lifted!.texts[0]).toMatchObject({ x: 30, y: 80 - 11, rotation: -90 })
  })

  it('a picture without text gives nothing and loads no font', async () => {
    const load = () => Promise.reject(new Error('not needed'))
    expect(await liftText(white(), { ...reads([]), load, fill })).toBeNull()
  })
})
