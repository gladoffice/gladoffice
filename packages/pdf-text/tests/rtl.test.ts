// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'
import { expect, it } from 'vitest'
import { woff2ToSfnt } from '@gladoffice/fonts/woff2'
import { drawWords, embedFaces, faceLoader, loadFontkit, subsetter, type Word } from '../src'
import { bidiRuns, shapeText } from '../src/shaping'
import { subsetWasmUrl } from '../src/subset'

const repo = resolve(import.meta.dirname, '../../..')
const arabic = readFileSync(
  resolve(repo, 'packages/fonts/hosted/notosansarabic/ce85091f020920b6.woff2'),
)
const hebrew = readFileSync(resolve(repo, 'packages/fonts/hosted/heebo/f1f7cfaef59431c7.woff2'))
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

it('shaped RTL glyphs extract as the original Unicode text', async () => {
  const bytes = new Map([
    ['Arabic', await woff2ToSfnt(arabic)],
    ['Hebrew', await woff2ToSfnt(hebrew)],
    [
      'Cairo',
      await woff2ToSfnt(
        readFileSync(resolve(repo, 'packages/fonts/hosted/cairo/748022f50c427456.woff2')),
      ),
    ],
  ])
  const load = faceLoader(async (url) => bytes.get(url) ?? null)
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const page = pdf.addPage([600, 600])
  const values = [
    'سلام',
    'مرحبا بالعالم',
    'لا',
    'فارسی اردو',
    'اردو',
    'بِسْمِ الله',
    'שלום עולם',
    'لا',
  ]
  const words: Word[] = values.map((text, i) => ({
    text,
    direction: 'rtl',
    x: 40,
    top: 30 + i * 65,
    width: 150,
    height: 50,
    size: 36,
    color: [0, 0, 0, 1],
    face: { url: i === 7 ? 'Cairo' : i === 6 ? 'Hebrew' : 'Arabic', bold: false, italic: false },
    fakeBold: false,
    clip: null,
  }))
  const faces = await embedFaces(
    pdf,
    words,
    load,
    subsetter(async () => readFileSync(fileURLToPath(subsetWasmUrl))),
  )
  await drawWords(page, words, 1, faces)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: await pdf.save(), verbosity: 0 })
  try {
    const doc = await task.promise
    const content = await (await doc.getPage(1)).getTextContent()
    const text = content.items.map((item) => ('str' in item ? item.str : '')).join('')
    for (const value of values.filter((value) => !/\p{M}/u.test(value)))
      expect(text).toContain(value)
    // PDF.js inserts a space before the leading visual mark after a word space.
    // The slide E2E also checks the exact accented phrase through PDFium.
    expect(text.replace(/\s/g, '')).toBe(values.join('').replace(/\s/g, ''))
  } finally {
    await task.destroy()
  }
}, 30_000)
