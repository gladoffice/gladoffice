// SPDX-License-Identifier: Apache-2.0
// Moved from packages/pdf-text/tests/rtl.test.ts: the PDF round trip needs the WOFF2
// decoder of this package, which depends on @gladoffice/pdf-text (docs/spec/fonts.md).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  decodePDFRawStream,
  PDFArray,
  type PDFContentStream,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFRawStream,
} from 'pdf-lib'
import { expect, it } from 'vitest'
import {
  drawWords,
  embedFaces,
  faceLoader,
  loadFontkit,
  subsetter,
  type Word,
} from '@gladoffice/pdf-text'
import { subsetWasmUrl } from '@gladoffice/pdf-text/subset'
import type { HostedFaces } from '../src/hosted'
import { facesForWeight } from '../src/loader'
import { sliceText } from '../src/sfnt-bytes'
import { woff2ToSfnt } from '../src/woff2'

const repo = resolve(import.meta.dirname, '../../..')
const arabic = readFileSync(
  resolve(repo, 'packages/fonts/hosted/notosansarabic/ce85091f020920b6.woff2'),
)
const hebrew = readFileSync(resolve(repo, 'packages/fonts/hosted/heebo/f1f7cfaef59431c7.woff2'))
const fontkit = await loadFontkit()

it('Hindi and Thai words extract as their text, their glyphs where the font puts them', async () => {
  const hosted = resolve(repo, 'packages/fonts/hosted')
  const file = (path: string) => woff2ToSfnt(readFileSync(resolve(hosted, path)))
  const bytes = new Map([
    ['Hindi', await file('notosansdevanagari/3b3cae4d2600cb50.woff2')],
    ['Thai', await file('notosansthai/1f5a173641bbcb3c.woff2')],
  ])
  const load = faceLoader(async (url) => bytes.get(url) ?? null)
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const page = pdf.addPage([600, 600])
  const values = ['हिन्दी', 'कर्मों', 'वृद्धि', 'น้ำใจ', 'ที่ยิ่งใหญ่']
  const words: Word[] = values.map((text, i) => ({
    text,
    x: 40,
    top: 30 + i * 65,
    width: 150,
    height: 50,
    size: 36,
    color: [0, 0, 0, 1],
    face: { url: i < 3 ? 'Hindi' : 'Thai', bold: false, italic: false },
    fakeBold: false,
    clip: null,
  }))
  const faces = await embedFaces(
    pdf,
    words,
    load,
    subsetter(async () => readFileSync(fileURLToPath(subsetWasmUrl))),
  )
  // the shaped path places each glyph; pdf-lib's own keeps the advances only
  for (const word of words) expect(faces.get(word.face.url)?.shapes?.has(word)).toBe(true)
  await drawWords(page, words, 1, faces)
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: await pdf.save(), verbosity: 0 })
  try {
    const doc = await task.promise
    const content = await (await doc.getPage(1)).getTextContent()
    const text = content.items.map((item) => ('str' in item ? item.str : '')).join('')
    expect(text.replace(/\s/g, '')).toBe(values.join(''))
  } finally {
    await task.destroy()
  }
}, 30_000)

/** `texts` embedded in a hosted face, each a 36 px word as `extra` has it. */
async function embeddedFaces(
  path: string,
  texts: string[],
  extra: Partial<Word> = {},
  pdf?: PDFDocument,
) {
  const bytes = await woff2ToSfnt(readFileSync(resolve(repo, 'packages/fonts/hosted', path)))
  pdf ??= await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const words = texts.map((text): Word => ({
    text,
    x: 40,
    top: 40,
    width: 150,
    height: 50,
    size: 36,
    color: [0, 0, 0, 1],
    face: { url: 'face', bold: false, italic: false },
    fakeBold: false,
    clip: null,
    ...extra,
  }))
  const cut = subsetter(async () => readFileSync(fileURLToPath(subsetWasmUrl)))
  const faces = await embedFaces(
    pdf,
    words,
    // cut to the text before, as an export's fonts are
    faceLoader(() => cut.subset(bytes, texts.join('') + ' ')),
    cut,
  )
  return { words, faces }
}

async function embedded(...given: Parameters<typeof embeddedFaces>) {
  const { words, faces } = await embeddedFaces(...given)
  return words.map((word) => faces.get('face')!.shapes!.get(word)!)
}

it('a Hindi glyph of several letters has one code for them, so no virama lies on the next', async () => {
  const path = 'notosansdevanagari/3b3cae4d2600cb50.woff2'
  for (const shape of await embedded(path, ['राष्ट्रीय', 'महाराष्ट्र'])) {
    const codes = shape.text.asArray().filter((item) => item instanceof PDFHexString)
    expect(codes).toHaveLength(shape.glyphs.filter((glyph) => glyph.text).length)
  }
})

it('letter spacing moves Hindi and Thai letters apart, their marks with them; Arabic stays joined', async () => {
  const cases = [
    ['notosansdevanagari/3b3cae4d2600cb50.woff2', 'हिन्दी में', 'ltr', 4],
    ['notosansthai/1f5a173641bbcb3c.woff2', 'น้ำที่', 'ltr', 2],
    ['notosansarabic/ce85091f020920b6.woff2', 'سَلام', 'rtl', 0],
    // a browser leaves the brackets and digits of an Arabic run unspaced too, but not its space
    ['notosansarabic/ce85091f020920b6.woff2', '(سلام)', 'rtl', 0],
    ['notosansarabic/ce85091f020920b6.woff2', 'سلام: ', 'rtl', 1],
  ] as const
  for (const [path, text, direction, spaces] of cases) {
    const [plain] = await embedded(path, [text], { direction })
    const natural = (plain!.advance / plain!.unitsPerEm) * 36
    const [spaced] = await embedded(path, [text], {
      direction,
      letterSpacing: 3.6,
      width: natural + spaces * 3.6,
    })
    const unit = plain!.unitsPerEm / 10
    expect((spaced!.advance - plain!.advance) / unit).toBeCloseTo(spaces)
    // each letter that follows another has moved by whole gaps, none squeezed
    const moved = spaced!.glyphs.map((glyph, i) => (glyph.x - plain!.glyphs[i]!.x) / unit)
    expect(moved.every((gaps) => Math.abs(gaps - Math.round(gaps)) < 1e-6)).toBe(true)
    // the last gap is after the last letter, which a right-to-left line has at its left
    expect(Math.max(...moved)).toBeCloseTo(direction === 'rtl' ? spaces : spaces - 1)
    // a mark keeps its place over its letter
    spaced!.glyphs.forEach((glyph, i) => {
      if (direction === 'ltr' && i && !glyph.xAdvance)
        expect(glyph.x - spaced!.glyphs[i - 1]!.x).toBeCloseTo(
          plain!.glyphs[i]!.x - plain!.glyphs[i - 1]!.x,
        )
    })
  }
})

it('the widths a PDF gives the glyphs it shows are those of their font, to one unit', async () => {
  const cases = [
    ['notosansarabic/ce85091f020920b6.woff2', 'بِسْمِ لا می\u200cرود', 'rtl', true],
    ['notosansdevanagari/3b3cae4d2600cb50.woff2', 'हिन्दी में', 'ltr', true],
    // no empty glyph without a width, or only joiners with an outline: the space carries the marks
    ['cairo/748022f50c427456.woff2', 'لا سلام', 'rtl', false],
    ['heebo/f1f7cfaef59431c7.woff2', 'בְּרֵאשִׁית ברא', 'rtl', false],
  ] as const
  for (const [path, text, direction, own] of cases) {
    const pdf = await PDFDocument.create()
    const { words, faces } = await embeddedFaces(path, [text], { direction }, pdf)
    const page = pdf.addPage()
    await drawWords(page, words, 1, faces)
    await pdf.flush()
    const dicts = pdf.context
      .enumerateIndirectObjects()
      .flatMap(([, object]) => (object instanceof PDFDict ? [object] : []))
    const file = dicts.find((dict) => dict.has(PDFName.of('FontFile2')))!
    const program = fontkit.create(
      decodePDFRawStream(file.lookup(PDFName.of('FontFile2')) as PDFRawStream).decode(),
    )
    const widths = dicts
      .find((dict) => dict.has(PDFName.of('W')))!
      .lookup(PDFName.of('W'), PDFArray)
    const off: number[] = []
    for (let i = 0; i < widths.size(); i += 2) {
      const id = widths.lookup(i, PDFNumber).asNumber()
      const named = widths
        .lookup(i + 1, PDFArray)
        .lookup(0, PDFNumber)
        .asNumber()
      const drawn = (program.getGlyph(id).advanceWidth * 1000) / program.unitsPerEm
      if (Math.abs(named - drawn) > 1) off.push(id)
    }
    expect(off).toHaveLength(own ? 0 : 1)
    // `3 Tr` draws nothing: every code whose width is not its font's comes after one
    const content = page.node.normalizedEntries().Contents!.lookup(0) as PDFContentStream
    const seen = content
      .getContentsString()
      .split(/(?=\d Tr\n)/)
      .filter((part) => !part.startsWith('3 Tr'))
      .flatMap((part) => part.match(/<[0-9A-F]{4}>/gi) ?? [])
    const blank = [...faces.get('face')!.shapes!.values()].flatMap(({ unseen }) =>
      [...unseen].map(String),
    )
    expect(blank.length > 0).toBe(!own)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.filter((code) => blank.includes(code))).toEqual([])
  }
})

it('characters a weight or an axis draws with another glyph keep their width and text in a PDF', async () => {
  const cases: { family: string; weight: number; axes?: Record<string, number>; text: string }[] = [
    { family: 'outfit', weight: 900, text: '$900' },
    { family: 'rubik', weight: 700, text: '€700' },
    { family: 'font1-geistserif', weight: 400, axes: { ELSH: 100 }, text: 'Fiji.' },
  ]
  const cut = subsetter(async () => readFileSync(fileURLToPath(subsetWasmUrl)))
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  for (const { family, weight, axes = {}, text } of cases) {
    const hosted = resolve(repo, 'packages/fonts/hosted', family)
    const list = JSON.parse(readFileSync(resolve(hosted, 'faces.json'), 'utf8')) as HostedFaces
    const [face] = [...sliceText(list, facesForWeight(list.faces, weight), text).keys()]
    const sfnt = await woff2ToSfnt(readFileSync(resolve(hosted, face!.file)))
    const bytes = await cut.subset(sfnt, text + ' ', { weight, axes })
    const program = fontkit.create(bytes)
    const width = (program.layout(text).advanceWidth * 36) / program.unitsPerEm
    const pdf = await PDFDocument.create()
    pdf.registerFontkit(fontkit)
    const word: Word = {
      text,
      x: 40,
      top: 40,
      width,
      height: 50,
      size: 36,
      color: [0, 0, 0, 1],
      face: { url: family, bold: false, italic: false },
      fakeBold: false,
      clip: null,
    }
    const faces = await embedFaces(
      pdf,
      [word],
      faceLoader(async () => bytes),
      cut,
    )
    await drawWords(pdf.addPage([400, 200]), [word], 1, faces)
    const task = getDocument({ data: await pdf.save(), verbosity: 0 })
    try {
      const { items } = await (await (await task.promise).getPage(1)).getTextContent()
      const drawn = items.flatMap((item) => ('str' in item && item.str ? [item] : []))
      expect(drawn.map((item) => item.str).join(''), family).toBe(text)
      // the reader's own sum of the widths the PDF states
      expect(Math.abs(drawn.reduce((sum, item) => sum + item.width, 0) - width)).toBeLessThan(1)
    } finally {
      await task.destroy()
    }
  }
}, 30_000)

it('a joiner goes into every slice of the text that has it, so Marathi keeps its eyelash ra', async () => {
  const list = JSON.parse(
    readFileSync(resolve(repo, 'packages/fonts/hosted/notosansdevanagari/faces.json'), 'utf8'),
  ) as HostedFaces
  const texts = [...sliceText(list, facesForWeight(list.faces, 400), 'a र्\u200dय').values()]
  expect(texts.find((text) => text.includes('र'))).toContain('\u200d')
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
