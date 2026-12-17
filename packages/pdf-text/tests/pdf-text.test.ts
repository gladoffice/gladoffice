// SPDX-License-Identifier: Apache-2.0
// Real text over a page picture (src/words.ts, src/pdf.ts, src/subset.ts).
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it, vi } from 'vitest'
import { drawWords, embedFaces, loadFontkit, type Word } from '../src'
import { rgba } from '../src/words'
import { localLoader, pageOperators, pdfText, subset } from './helpers'

describe('Export PDF text', () => {
  it('reads CSS colours', () => {
    expect(rgba('rgb(255, 0, 0)')).toEqual([1, 0, 0, 1])
    expect(rgba('rgba(0, 0, 0, 0)')).toEqual([0, 0, 0, 0])
    expect(rgba('transparent')).toBeNull()
  })

  it('draws words as real, embedded text', async () => {
    const pdf = await PDFDocument.create()
    pdf.registerFontkit(await loadFontkit())
    const page = pdf.addPage([595, 842])
    const word = (text: string, url: string, x: number): Word => ({
      text,
      x,
      top: 100,
      height: 18,
      width: 60,
      size: 15,
      color: [0, 0, 0, 1],
      face: { url, bold: false, italic: false },
      fakeBold: url.includes('Noto'),
      clip: { left: 0, top: 0, right: 500, bottom: 500 },
    })
    const words = [
      word('Revenue', '/Carlito-Regular.ttf', 40),
      word('Total', '/LiberationSans-Regular.ttf', 200),
      word('你好', '/NotoSansSC-Test.ttf', 120),
    ]
    const faces = await embedFaces(pdf, words, localLoader, subset)
    await drawWords(page, words, 0.75, faces)
    const bytes = await pdf.save()
    // subsets: smaller than the faces they come from
    expect(bytes.length).toBeLessThan(200_000)
    const text = await pdfText(bytes)
    expect(text).toContain('Revenue')
    expect(text).toContain('你好')
    // every drawn character has an outline in the embedded face (fontkit's own
    // subsetting left Carlito's and Noto Sans SC's glyphs empty: blank text)
    const fontkit = await loadFontkit()
    for (const w of words) {
      const embedded = fontkit.create(await embeddedFontFile(bytes, w.text))
      for (const char of w.text) {
        const glyph = embedded.glyphForCodePoint(char.codePointAt(0)!)
        const { minX, maxX } = glyph.bbox
        expect(maxX - minX, `${char} in ${w.face.url}`).toBeGreaterThan(0)
      }
    }
  })

  it('italic text in an upright face is drawn slanted', async () => {
    const pdf = await PDFDocument.create()
    pdf.registerFontkit(await loadFontkit())
    const page = pdf.addPage([595, 842])
    const word = (text: string, x: number, fakeItalic: boolean): Word => ({
      text,
      x,
      top: 100,
      height: 18,
      width: 60,
      size: 15,
      color: [0, 0, 0, 1],
      face: { url: '/Carlito-Regular.ttf', bold: false, italic: false },
      fakeBold: false,
      fakeItalic,
      clip: null,
    })
    const words = [word('Slanted', 40, true), word('Upright', 200, false)]
    const faces = await embedFaces(pdf, words, localLoader, subset)
    await drawWords(page, words, 0.75, faces)
    const ops = await pageOperators(await pdf.save())
    const matrices = [...ops.matchAll(/^(\S+ \S+ \S+ \S+) \S+ \S+ Tm$/gm)].map((m) => m[1])
    expect(matrices).toEqual(['1 0 0.25 1', '1 0 0 1'])
  })

  it('draws each character of ligature-forming words, so the text extracts whole', async () => {
    const pdf = await PDFDocument.create()
    pdf.registerFontkit(await loadFontkit())
    const page = pdf.addPage([595, 842])
    // Carlito forms "ti", "fi" and "ffi" ligatures; the browser draws them apart
    const words: Word[] = ['section', 'office', 'final'].map((text, i) => ({
      text,
      x: 40 + i * 120,
      top: 100,
      height: 18,
      width: 60,
      size: 15,
      color: [0, 0, 0, 1],
      face: { url: '/Carlito-Regular.ttf', bold: false, italic: false },
      fakeBold: false,
      clip: null,
    }))
    const faces = await embedFaces(pdf, words, localLoader, subset)
    await drawWords(page, words, 0.75, faces)
    const text = await pdfText(await pdf.save())
    for (const word of words) expect(text).toContain(word.text)
  })

  // docs/spec/docs-pdf-export.md, Speed: a 38-page document repeats its words thousands of
  // times, and each width and encoding ran the face's shaping again
  it('a repeated word is laid out once per face', async () => {
    const pdf = await PDFDocument.create()
    pdf.registerFontkit(await loadFontkit())
    const page = pdf.addPage([595, 842])
    const word = (text: string, top: number): Word => ({
      text,
      x: 40,
      top,
      height: 18,
      width: 60,
      size: 15,
      color: [0, 0, 0, 1],
      face: { url: '/Carlito-Regular.ttf', bold: false, italic: false },
      fakeBold: false,
      clip: null,
    })
    const words = Array.from({ length: 50 }, (_, i) => word(i % 2 ? 'the' : 'Revenue', i * 15))
    const faces = await embedFaces(pdf, words, localLoader, subset)
    const font = faces.get('/Carlito-Regular.ttf')!.font
    const widths = vi.spyOn(font, 'widthOfTextAtSize')
    const encodings = vi.spyOn(font, 'encodeText')
    await drawWords(page, words, 0.75, faces)
    expect(widths).toHaveBeenCalledTimes(2)
    expect(encodings).toHaveBeenCalledTimes(2)
    expect(await pdfText(await pdf.save())).toContain('Revenue')
  })
})

/** The embedded font program (a FontDescriptor's FontFile2) whose cmap covers `text`. */
async function embeddedFontFile(bytes: Uint8Array, text: string): Promise<Uint8Array> {
  const {
    PDFDocument: Doc,
    PDFDict,
    PDFName,
    PDFRawStream,
    decodePDFRawStream,
  } = await import('pdf-lib')
  const doc = await Doc.load(bytes)
  const fontkit = await loadFontkit()
  for (const [, object] of doc.context.enumerateIndirectObjects()) {
    if (
      !(object instanceof PDFDict) ||
      object.get(PDFName.of('Type')) !== PDFName.of('FontDescriptor')
    )
      continue
    const stream = doc.context.lookup(object.get(PDFName.of('FontFile2')))
    if (!(stream instanceof PDFRawStream)) continue
    const font = decodePDFRawStream(stream).decode()
    const face = fontkit.create(font)
    if ([...text].every((c) => face.hasGlyphForCodePoint(c.codePointAt(0)!))) return font
  }
  throw new Error(`no embedded font covers ${text}`)
}
