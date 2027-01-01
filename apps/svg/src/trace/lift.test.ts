// SPDX-License-Identifier: Apache-2.0
// Trace image's Keep text as text (docs/spec/svg-editor.md, Trace image): the text lifted out of a
// picture. The recognizer and the font are stand-ins (letters of square dots); what is taken
// out, and whether the text looks as its letters did, is the real work on the pixels.
import { describe, expect, it, vi } from 'vitest'
import { boundsOf, fill } from '@gladoffice/fonts/identify/raster'
import type { FoundFonts } from '@gladoffice/fonts/identify'
import type { OcrRead } from '@gladoffice/image-editor/agent/ocr'
import type { LoadFinder } from '@gladoffice/image-editor/ocr-fonts'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import { liftText } from './lift'
import { takeOut } from './take-out'

type OcrPass = Awaited<ReturnType<OcrRead>>
type OcrWord = OcrPass['words'][number]

/** a quarter turn anticlockwise */
function turnedLeft({ width, height, data }: Pixels): Pixels {
  const out = { width: height, height: width, data: new Uint8ClampedArray(data.length) }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4
      out.data.set(data.subarray(from, from + 4), ((width - 1 - x) * height + y) * 4)
    }
  return out
}

const SIZE = 40
const INK = '#142878'
/** a letter is 3 × 5 dots by its code, 0.8 em apart; a heavier weight has wider dots */
const outlineOf = (text: string, weight = 400): number[][] =>
  [...text].flatMap((char, n) =>
    Array.from({ length: 15 }, (_, i) => i)
      .filter((i) => char.trim() && (i < 2 || (char.charCodeAt(0) * 2657) & (1 << i)))
      .map((i) => {
        const [x, y] = [n * 0.8 + (i % 3) * 0.2, Math.floor(i / 3) * 0.2]
        const wide = 0.15 + (weight - 400) / 4000
        return [x, y, x + wide, y, x + wide, y + 0.2, x, y + 0.2]
      }),
  )

interface Word {
  text: string
  color?: string
  /** what the recognizer makes of it */
  says?: string
  confidence?: number
}
interface Drawn {
  picture: Pixels
  words: OcrWord[]
}

/** lines of words on `ground`, each line 60 px below the last */
function drawn(lines: Word[][], ground = [250, 245, 230, 255], alpha = 1): Drawn {
  const [width, height] = [800, 60 * lines.length + 20]
  const picture = { width, height, data: new Uint8ClampedArray(width * height * 4) }
  for (let i = 0; i < picture.data.length; i += 4) picture.data.set(ground, i)
  const words: OcrWord[] = []
  for (const [line, row] of lines.entries()) {
    let at = 20
    for (const { text, color = INK, says = text, confidence = 90 } of row) {
      const o = outlineOf(text).map((p) => p.map((v, i) => v * SIZE + (i % 2 ? 0 : at)))
      const [x0, y0, x1, y1] = boundsOf(o)
      const base = 60 * (line + 1)
      const box = [x0, base - y1, x1, base - y0] as const
      const ink = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
      fill(o, box, width, height).data.forEach((v, i) => {
        const a = v * alpha
        const under = picture.data.subarray(i * 4, i * 4 + 4)
        const whole = a + (under[3]! / 255) * (1 - a)
        if (!v) return
        ink.forEach((c, k) => (under[k] = (c * a + under[k]! * (whole - a)) / whole))
        under[3] = whole * 255
      })
      const [bx0, by0, bx1, by1] = box
      words.push({ text: says, x0: bx0, y0: by0, x1: bx1, y1: by1, confidence, block: 0, line })
      at += (text.length + 1) * 0.8 * SIZE
    }
  }
  return { picture, words }
}

/**
 * every line in Lato 700, in `INK`, but for the texts in `slanted`; the letters of any other of
 * `families` are not the picture's
 */
function finder(slanted: string[] = [], families = ['Lato']): LoadFinder {
  let box: readonly number[] = []
  return async () => ({
    identifyFont: async (_picture, words) => {
      box = words[0]!.box
      const italic = slanted.includes(words.map((w) => w.text).join(' '))
      const matches = families.map((family) => ({ family, weight: 700, italic, score: 0.9 }))
      return { matches, color: INK, line: {} } as unknown as FoundFonts
    },
    placeText: async (_found, text, { family, weight }) => ({
      size: SIZE,
      x: box[0]!,
      baseline: box[3]!,
      ascent: 30,
      descent: 8,
      turn: null,
      outline: outlineOf(family === 'Lato' ? text : [...text].reverse().join(''), weight),
    }),
    inkMask: () => {},
  })
}

/** with a `signal` as the app lifts text, without one as the command line does */
const lift = (
  { picture, words }: Drawn,
  load = finder(),
  rotation: OcrPass['rotation'] = 0,
  signal?: AbortSignal,
) =>
  liftText(picture, {
    read: async () => ({ png: new Uint8Array(), width: 0, height: 0, rotation, words, score: 90 }),
    language: 'eng',
    load,
    ...(signal ? { signal } : { take: takeOut }),
  })
const row = (text: string, last: Partial<Word> = {}): Word[] =>
  text.split(' ').map((word, i, all) => ({ text: word, ...(i === all.length - 1 ? last : {}) }))

describe('Keep text as text', () => {
  it('a line is lifted out with its font, weight, size, place and colour, its ground repaired', async () => {
    const made = drawn([row('Garden Party')])
    const before = made.picture.data.slice()
    const lifted = await lift(made)
    // found as a bold: the weight that looks as the letters do is the regular
    expect(lifted!.texts).toMatchObject([
      { text: 'Garden Party', family: 'Lato', weight: 400, size: 40, color: INK, x: 20, y: 60 },
    ])
    expect(lifted!.ground.data).toEqual(drawn([[]]).picture.data)
    // the picture given is not written to
    expect(made.picture.data).toEqual(before)
  })

  it('a line whose font the finder names second is lifted out in it', async () => {
    const lifted = await lift(drawn([row('Garden Party')]), finder([], ['Commissioner', 'Lato']))
    expect(lifted!.texts).toMatchObject([{ text: 'Garden Party', family: 'Lato', weight: 400 }])
  })

  it.each([
    ['a word in another colour', row('Garden Party', { color: '#701428' })],
    ['one letter misread', row('Summer Garden Party 1st', { says: 'ist' })],
    ['a number drawn backwards', row('Garden 2026', { says: '6202' })],
    ['a word that was not read', row('Garden Party', { says: '' })],
  ])('a line stays in the picture when its text would not look as it did: %s', async (_, line) => {
    const made = drawn([line, row('Kept as text')])
    const lifted = await lift(made)
    expect(lifted!.texts.map((t) => t.text)).toEqual(['Kept as text'])
    const first = made.picture.width * 4 * 70
    expect(lifted!.ground.data.slice(0, first)).toEqual(made.picture.data.slice(0, first))
  })

  it('text on a transparent ground leaves it transparent, and half-transparent letters stay', async () => {
    const clear = [0, 0, 0, 0]
    const lifted = await lift(drawn([row('Garden Party')], clear))
    expect(lifted!.ground.data.every((v, i) => i % 4 < 3 || v === 0)).toBe(true)
    expect(await lift(drawn([row('Garden Party')], clear, 160 / 255))).toBeNull()
  })

  it('slanted letters and those read unsurely stay in the picture', async () => {
    const unsure = drawn([[{ text: 'Unsure', confidence: 40 }], row('Slanted')])
    expect(await lift(unsure, finder(['Slanted']))).toBeNull()
  })

  it('a picture read turned gives its text turned', async () => {
    const { picture, words } = drawn([row('Garden Party')])
    const lifted = await lift({ picture: turnedLeft(picture), words }, finder(), 1)
    expect(lifted!.texts).toMatchObject([{ x: 60, y: 800 - 20, rotation: -90 }])
  })

  it('the work on the pixels is done in a worker, and a stop ends it', async () => {
    const stop = new AbortController()
    const terminate = vi.fn()
    class FakeWorker {
      postMessage = () => stop.abort(new Error('stopped'))
      terminate = terminate
    }
    vi.stubGlobal('Worker', FakeWorker)
    await expect(lift(drawn([row('Garden Party')]), finder(), 0, stop.signal)).rejects.toThrow(
      'stopped',
    )
    expect(terminate).toHaveBeenCalledOnce()
    vi.unstubAllGlobals()
  })

  it('a picture without text gives nothing and loads no font', async () => {
    const load = () => Promise.reject(new Error('not needed'))
    expect(await lift(drawn([[]]), load)).toBeNull()
  })
})
