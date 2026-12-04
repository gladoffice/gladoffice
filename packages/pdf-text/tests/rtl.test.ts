// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { loadFontkit } from '../src'
import { bidiRuns, shapeText } from '../src/shaping'

const repo = resolve(import.meta.dirname, '../../..')
const arabic = readFileSync(
  resolve(repo, 'packages/fonts/hosted/notosansarabic/ce85091f020920b6.woff2'),
)
const fontkit = await loadFontkit()
const font = fontkit.create(arabic)

it('Arabic words shape to contextual glyph sequences', () => {
  // Glyph IDs in the checked-in Noto Sans Arabic face, in visual order.
  for (const [text, ids] of [
    ['سلام', [74, 11, 71, 37]],
    ['مرحبا', [9, 290, 16, 27, 31, 79]],
    ['لا', [10, 73]],
  ] as const) {
    const shaped = shapeText(font, text, 'rtl')
    expect(shaped.glyphs.map((g) => g.id)).toEqual(ids)
    expect(
      shaped.glyphs.some(
        (g) => ![...text].some((c) => font.glyphForCodePoint(c.codePointAt(0)!).id === g.id),
      ),
    ).toBe(true)
    expect(shaped.advance).toBeGreaterThan(0)
  }
})

it('Persian and Urdu shape with joining and positioned marks', () => {
  expect(shapeText(font, 'فارسی', 'rtl').glyphs.map((g) => g.id)).toEqual([102, 37, 30, 9, 256, 53])
  expect(shapeText(font, 'اردو', 'rtl').glyphs.map((g) => g.id)).toEqual([96, 28, 30, 8])
  const marks = shapeText(font, 'بِسْمِ', 'rtl').glyphs.filter(
    (g) => g.text && /\p{M}/u.test(g.text),
  )
  expect(marks).toHaveLength(3)
  expect(marks.every((g) => g.xAdvance === 0 && (g.xOffset !== 0 || g.yOffset !== 0))).toBe(true)
})

it('bidi resolves mixed runs and wrapped lines without reversing numbers', () => {
  const text = 'مرحبا (123) שלום ABC'
  const runs = bidiRuns(text, 'rtl')
  expect(runs.map((r) => [text.slice(r.start, r.end), r.direction])).toEqual([
    ['ABC', 'ltr'],
    [') שלום ', 'rtl'],
    ['123', 'ltr'],
    ['مرحبا (', 'rtl'],
  ])
  const wrapped = 'שלום 123 ABC עולם'
  const line = bidiRuns(wrapped, 'rtl', 9, wrapped.length)
  expect(line.map((r) => wrapped.slice(r.start, r.end))).toEqual([' עולם', 'ABC'])
})

it('Persian join controls retain their Unicode without drawing spaces', () => {
  for (const text of ['می\u200cرود', 'مي\u200dر', 'می\u200cرود مي\u200dر']) {
    const shaped = shapeText(font, text, 'rtl')
    expect(
      [...shaped.glyphs]
        .reverse()
        .map((g) => g.text)
        .join(''),
    ).toBe(text)
    const controls = shaped.glyphs.filter((g) => /[\u200c\u200d]/u.test(g.text))
    expect(controls.every((g) => g.xAdvance === 0)).toBe(true)
  }
  expect(shapeText(font, 'می\u200cرود', 'rtl').glyphs.map((g) => g.id)).toEqual([
    28, 96, 30, 3, 102, 79,
  ])
})

it('letters that share an outline keep their own Unicode, whichever was shaped first', () => {
  // Noto Sans Arabic draws jeem and khah as hah's outline plus a dot: the text of each
  // shaped glyph comes from the word, not from the first letter that used the outline
  const fresh = fontkit.create(arabic)
  for (const text of ['حلـ', 'جـ', 'خـ', 'حلوة', 'جميل', 'محجوب', 'حجخ']) {
    const shaped = shapeText(fresh, text, 'rtl')
    expect(
      [...shaped.glyphs]
        .reverse()
        .map((g) => g.text)
        .join(''),
    ).toBe(text)
  }
})
