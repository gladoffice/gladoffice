// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-editor.md, Import of .ai and PDF
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PdfLoadError } from '@gladoffice/pdf2docx'
import { pdfToSvg, VectorImportError, vectorFileToSvg } from '../src'
import { loadPdfium, pdfWith } from './helpers'

async function svgOf(ops: string, options: { image?: boolean; keeps?: string[] } = {}) {
  const m = await loadPdfium()
  const bytes = await pdfWith([{ ops, image: options.image }])
  const keeps = options.keeps
  const { pages } = await pdfToSvg(m, bytes, keeps ? { keepsFont: (f) => keeps.includes(f) } : {})
  return pages[0]!
}

describe('PDF vector art as SVG', () => {
  it('a filled path keeps its colour, its curves and the page size, y down', async () => {
    const page = await svgOf('1 0 0 rg 10 10 m 50 10 l 50 40 60 40 70 30 c h f')
    expect(page.svg).toMatch(
      /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="200" height="100"/,
    )
    // `h` closes with a line back to the start
    expect(page.svg).toContain('<path d="M10 90L50 90C50 60 60 60 70 70L10 90Z" fill="#ff0000"/>')
  })

  it('a stroke keeps its width, caps, joins, dashes and colour', async () => {
    const page = await svgOf('0 0 1 RG 4 w 1 J 2 j [6 3] 2 d 10 10 m 100 10 l S')
    expect(page.svg).toContain('fill="none"')
    expect(page.svg).toContain('stroke="#0000ff"')
    expect(page.svg).toContain('stroke-width="4"')
    expect(page.svg).toContain('stroke-linecap="round"')
    expect(page.svg).toContain('stroke-linejoin="bevel"')
    expect(page.svg).toContain('stroke-dasharray="6 3" stroke-dashoffset="2"')
  })

  it('an even-odd fill keeps its rule and a scaled drawing scales its stroke', async () => {
    const evenOdd = await svgOf('0 0 0 rg 0 0 100 100 re 25 25 50 50 re f*')
    expect(evenOdd.svg).toContain('fill-rule="evenodd"')
    const scaled = await svgOf('q 2 0 0 2 0 0 cm 1 w 0 0 m 10 0 l S Q')
    expect(scaled.svg).toContain('stroke-width="2"')
    expect(scaled.svg).toContain('d="M0 100L20 100"')
  })

  it('fill and stroke opacity become fill-opacity and stroke-opacity', async () => {
    const page = await svgOf('/GS1 gs 0 1 0 rg 0 0 1 RG 10 10 20 20 re B')
    expect(page.svg).toContain('fill-opacity="0.502"')
    expect(page.svg).toContain('stroke-opacity="0.251"')
  })

  it('a clipping path becomes a clip group around what it clips', async () => {
    const page = await svgOf('q 10 10 50 50 re W n 1 0 0 rg 0 0 200 100 re f Q')
    expect(page.svg).toContain(
      '<defs><clipPath id="clip1"><path d="M10 90L60 90L60 40L10 40L10 90Z"/></clipPath></defs>',
    )
    expect(page.svg).toContain(
      '<g clip-path="url(#clip1)"><path d="M0 100L200 100L200 0L0 0L0 100Z"',
    )
  })

  it('a clip around the whole page is left out', async () => {
    const page = await svgOf('q 0 0 200 100 re W n 1 0 0 rg 10 10 20 20 re f Q')
    expect(page.svg).not.toContain('clip-path')
  })

  it('text in a font the editor has stays text in its font, size and colour', async () => {
    const page = await svgOf('BT 0 0 1 rg /F1 12 Tf 20 30 Td (Hello) Tj ET', {
      keeps: ['Helvetica'],
    })
    expect(page.svg).toContain(
      '<text x="20" y="70" font-size="12" font-family="Helvetica" style="font-kerning:none;font-variant-ligatures:none" fill="#0000ff" xml:space="preserve">Hello</text>',
    )
  })

  it('turned text keeps its turn as a transform', async () => {
    const page = await svgOf('BT /F1 10 Tf 0 1 -1 0 50 20 Tm (Up) Tj ET', { keeps: ['Helvetica'] })
    expect(page.svg).toContain(
      '<text transform="matrix(0 -1 1 0 50 80)" font-family="Helvetica" font-size="10"',
    )
  })

  it('text in a font the editor lacks becomes outlines where the glyphs are', async () => {
    const page = await svgOf('BT 0 0 0 rg /F1 20 Tf 20 30 Td (I) Tj ET')
    expect(page.svg).not.toContain('<text')
    const d = /<path d="([^"]+)" fill="#000000"\/>/.exec(page.svg)![1]!
    const xs = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((p) => Number(p[1]))
    const ys = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((p) => Number(p[2]))
    // Helvetica's I: about 0.28 em wide, cap height about 0.72 em, standing on the baseline
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(19)
    expect(Math.max(...xs)).toBeLessThan(28)
    expect(Math.max(...ys)).toBeCloseTo(70, 0)
    expect(Math.min(...ys)).toBeGreaterThan(53)
    expect(Math.min(...ys)).toBeLessThan(58)
  })

  it('invisible text is left out', async () => {
    const page = await svgOf('BT 3 Tr /F1 12 Tf 20 30 Td (Hidden) Tj ET', { keeps: ['Helvetica'] })
    expect(page.svg).not.toContain('Hidden')
  })

  it('an embedded picture keeps its pixels, transparency and place', async () => {
    const page = await svgOf('q 40 0 0 20 10 10 cm /Im1 Do Q', { image: true })
    const match =
      /<image width="1" height="1" preserveAspectRatio="none" transform="matrix\(([^)]+)\)" href="data:image\/png;base64,([^"]+)"/.exec(
        page.svg,
      )
    expect(match).not.toBeNull()
    expect(match![1]).toBe('40 0 0 20 10 70')
    const png = Buffer.from(match![2]!, 'base64')
    expect(png.readUInt32BE(16)).toBe(2)
    expect(png.readUInt32BE(20)).toBe(1)
  })

  it('an axial pattern fill becomes a linear gradient placed by the pattern matrix', async () => {
    const page = await svgOf('/Pattern cs /P1 scn 0 0 200 100 re f')
    expect(page.svg).toContain(
      '<linearGradient id="gradient1" gradientUnits="userSpaceOnUse" x1="10" y1="100" x2="110" y2="100">',
    )
    expect(page.svg).toContain('<stop offset="0" stop-color="#ff0000"/>')
    expect(page.svg).toContain('<stop offset="1" stop-color="#0000ff"/>')
    expect(page.svg).toContain('fill="url(#gradient1)"')
  })

  it('a shading painted with sh becomes a gradient box under its clip', async () => {
    const page = await svgOf('q 10 10 50 50 re W n /Sh2 sh Q')
    expect(page.svg).toContain(
      '<radialGradient id="gradient1" gradientUnits="userSpaceOnUse" cx="50" cy="50" r="40" fx="50" fy="50">',
    )
    expect(page.svg).toMatch(
      /<g clip-path="url\(#clip1\)"><rect width="200" height="100" fill="url\(#gradient1\)"\/><\/g>/,
    )
  })

  it('a tiling pattern or a mesh fill is left out with its note, never painted solid', async () => {
    const tiling = await svgOf('/Pattern cs /P2 scn 0 0 50 50 re f 1 0 0 rg 60 0 10 10 re f')
    expect(tiling.warnings).toContain('pattern')
    expect(tiling.svg.match(/<path /g)).toHaveLength(1)
    expect(tiling.svg).toContain('fill="#ff0000"')
    const mesh = await svgOf('/Pattern cs /P3 scn 0 0 50 50 re f')
    expect(mesh.warnings).toContain('mesh')
    expect(mesh.svg).not.toContain('<path')
  })

  it('a blend mode and a picture opacity are kept', async () => {
    const blended = await svgOf('/GS2 gs 1 0 0 rg 0 0 10 10 re f')
    expect(blended.svg).toContain('<path mix-blend-mode="multiply"')
    const faded = await svgOf('q /GS1 gs 40 0 0 20 10 10 cm /Im1 Do Q', { image: true })
    expect(faded.svg).toContain('opacity="0.5"')
  })

  it('an operator PDFium draws nothing for does not move later effects onto other objects', async () => {
    const text = await svgOf(
      'BT /F1 12 Tf 10 10 Td () Tj <> Tj [-50 20] TJ (A) Tj ET /GS2 gs BT /F1 12 Tf 10 50 Td (B) Tj ET',
    )
    expect(text.svg.match(/mix-blend-mode="multiply"/g)).toHaveLength(1)
    const path = await svgOf('10 10 m S /GS2 gs 0 0 10 10 re f')
    expect(path.svg).toContain('<path mix-blend-mode="multiply"')
    const shading = await svgOf('/Sh9 sh /GS2 gs /Sh1 sh')
    expect(shading.svg).toContain('mix-blend-mode="multiply"')
    expect(shading.warnings).not.toContain('pattern')
  })

  it('a form XObject starts from the graphics state at its Do: opacity and pattern', async () => {
    const m = await loadPdfium()
    const faded = await pdfWith([
      { ops: 'q /GS1 gs /Fm1 Do Q', image: true, form: '40 0 0 20 10 10 cm /Im1 Do' },
    ])
    expect((await pdfToSvg(m, faded)).pages[0]!.svg).toContain('opacity="0.5"')
    const patterned = await pdfWith([
      { ops: '/Pattern cs /P1 scn /Fm1 Do', form: 'q Q 0 0 200 100 re f' },
    ])
    expect((await pdfToSvg(m, patterned)).pages[0]!.svg).toContain('fill="url(#gradient1)"')
  })

  it('a soft mask is noted and its object kept whole; SMask None turns it off', async () => {
    const masked = await svgOf('q /GS3 gs 1 0 0 rg 0 0 100 100 re f Q')
    expect(masked.warnings).toContain('mask')
    expect(masked.svg).toContain('fill="#ff0000"')
    const off = await svgOf('/GS3 gs /GS4 gs 1 0 0 rg 0 0 100 100 re f')
    expect(off.warnings).not.toContain('mask')
  })

  it('one import stops at its budget and notes what is left out', async () => {
    const m = await loadPdfium()
    const bytes = await pdfWith([{ ops: '0 0 1 1 re f 2 2 1 1 re f 4 4 1 1 re f' }])
    const capped = await pdfToSvg(m, bytes, { budget: { objects: 2 } })
    expect(capped.pages[0]!.svg.match(/<path /g)).toHaveLength(2)
    expect(capped.pages[0]!.warnings).toContain('budget')
    const pictures = await pdfWith([{ ops: 'q 40 0 0 20 10 10 cm /Im1 Do Q', image: true }])
    const none = await pdfToSvg(m, pictures, { budget: { pictureMegapixels: 0 } })
    expect(none.pages[0]!.svg).not.toContain('<image')
    expect(none.pages[0]!.warnings).toContain('budget')
  })

  it('a file past the paint budget is drawn by PDFium alone and noted', async () => {
    const m = await loadPdfium()
    const bytes = await pdfWith([{ ops: '/Pattern cs /P1 scn 0 0 200 100 re f' }])
    const large = await pdfToSvg(m, bytes, { budget: { paintMegabytes: bytes.length / 2e6 } })
    expect(large.pages[0]!.svg).not.toContain('<linearGradient')
    expect(large.pages[0]!.warnings).toContain('large')
  })

  it('segments, stops and text past the budget are left out and noted', async () => {
    const m = await loadPdfium()
    // the first rectangle is five segments
    const bytes = await pdfWith([{ ops: '0 0 1 1 re f 2 2 1 1 re f BT /F1 9 Tf (Long) Tj ET' }])
    const capped = await pdfToSvg(m, bytes, { budget: { parts: 6 }, keepsFont: () => true })
    expect(capped.pages[0]!.svg.match(/<path /g)).toHaveLength(1)
    expect(capped.pages[0]!.svg).not.toContain('Long')
    expect(capped.pages[0]!.warnings).toEqual(['budget'])
  })

  it('forms that multiply end at the paint work, and the page is drawn plain and noted', async () => {
    const m = await loadPdfium()
    const { PDFDocument, PDFName } = await import('pdf-lib')
    const doc = await PDFDocument.create()
    const form = (ops: string, inner?: ReturnType<typeof doc.context.register>) =>
      doc.context.register(
        doc.context.stream(ops, {
          Type: 'XObject',
          Subtype: 'Form',
          BBox: [0, 0, 200, 100],
          Resources: inner ? { XObject: { F: inner } } : {},
        }),
      )
    let top = form('0 0 1 1 re f')
    for (let level = 0; level < 3; level++) top = form('/F Do '.repeat(10), top)
    const page = doc.addPage([200, 100])
    page.node.setXObject(PDFName.of('F'), top)
    page.node.addContentStream(doc.context.register(doc.context.stream('/F Do')))
    const bytes = await doc.save()
    const whole = await pdfToSvg(m, bytes)
    expect(whole.pages[0]!.warnings).toEqual([])
    const capped = await pdfToSvg(m, bytes, { budget: { paintCharacters: 10_000 } })
    expect(capped.pages[0]!.warnings).toEqual(['large'])
    expect(capped.pages[0]!.svg).toBe(whole.pages[0]!.svg)
  })

  it('a stream that expands past the paint work stops there', async () => {
    const m = await loadPdfium()
    // 20 MB of spaces in about 20 kB, in one Flate block
    const bytes = await pdfWith([{ ops: `${' '.repeat(20_000_000)}0 0 10 10 re f` }])
    expect(bytes.length).toBeLessThan(100_000)
    const page = (await pdfToSvg(m, bytes, { budget: { paintCharacters: 1_000_000 } })).pages[0]!
    expect(page.warnings).toEqual(['large'])
    expect(page.svg).toContain('<path ')
  })

  it('a colour space that names itself leaves its gradient out', async () => {
    const m = await loadPdfium()
    const { PDFDict, PDFDocument, PDFName } = await import('pdf-lib')
    const doc = await PDFDocument.load(
      await pdfWith([{ ops: '/Pattern cs /P1 scn 0 0 50 50 re f' }]),
    )
    const page = doc.getPages()[0]!
    const pattern = page.node.Resources()!.lookup(PDFName.of('Pattern'), PDFDict)
    const shading = pattern.lookup(PDFName.of('P1'), PDFDict).lookup(PDFName.of('Shading'), PDFDict)
    const space = doc.context.obj(['Separation', 'Spot'])
    const ref = doc.context.register(space)
    space.push(ref)
    space.push(shading.get(PDFName.of('Function'))!)
    shading.set(PDFName.of('ColorSpace'), ref)
    const result = (await pdfToSvg(m, await doc.save())).pages[0]!
    expect(result.warnings).toEqual(['pattern'])
  })

  it('many inline pictures are read in one pass', async () => {
    const image = 'BI /W 1 /H 1 /BPC 8 /CS /G ID x EI '
    const page = await svgOf(`${image.repeat(3)}/GS2 gs 1 0 0 rg 0 0 10 10 re f`)
    expect(page.svg.match(/<image /g)).toHaveLength(3)
    expect(page.svg.match(/mix-blend-mode="multiply"/g)).toHaveLength(1)
  })

  it('every page becomes its own drawing, or the listed ones', async () => {
    const m = await loadPdfium()
    const bytes = await pdfWith([
      { ops: '0 0 10 10 re f', size: [100, 50] },
      { ops: '0 0 10 10 re f', size: [300, 200] },
    ])
    const all = await pdfToSvg(m, bytes)
    expect(all.pageCount).toBe(2)
    expect(all.pages.map((p) => [p.width, p.height])).toEqual([
      [100, 50],
      [300, 200],
    ])
    expect((await pdfToSvg(m, bytes, { pages: [1] })).pages.map((p) => p.index)).toEqual([1])
  })
})

describe('Illustrator files', () => {
  it('an .ai saved without PDF content asks to re-save it with Create PDF Compatible File', async () => {
    const m = await loadPdfium()
    const bytes = await pdfWith([
      {
        ops: 'BT /F1 10 Tf 10 50 Td (This is an Adobe Illustrator File that was saved without PDF Content.) Tj ET',
      },
    ])
    const error = await vectorFileToSvg(m, bytes).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(VectorImportError)
    expect((error as VectorImportError).code).toBe('ai-without-pdf')
    expect((error as Error).message).toContain('Create PDF Compatible File')
  })

  it('an EPS or a pre-CS .ai is refused as PostScript', async () => {
    const m = await loadPdfium()
    const eps = new TextEncoder().encode('%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 10 10\n')
    await expect(vectorFileToSvg(m, eps)).rejects.toMatchObject({ code: 'postscript' })
  })

  it('a PDF-compatible .ai opens without its artboard clip and keeps its drawing', async () => {
    const m = await loadPdfium()
    // a hand-written .ai: a PDF page with Illustrator's PieceInfo and an AIPrivateData stub,
    // drawn inside the artboard clip Illustrator writes around everything
    const bytes = new Uint8Array(readFileSync(new URL('./fixtures/artboard.ai', import.meta.url)))
    const { pageCount, pages } = await vectorFileToSvg(m, bytes)
    expect(pageCount).toBe(1)
    expect(pages[0]!.svg).not.toContain('clip-path')
    expect(pages[0]!.svg).toContain('<path d="M20 80L80 80L80 20L20 20L20 80Z" fill="#ff0000"/>')
    expect(pages[0]!.svg).toMatch(/d="M100 50L180 50"[^>]*stroke="#0000ff" stroke-width="4"/)
    expect(pages[0]!.warnings).toEqual([])
  })

  it('an .ai with PDF content opens like a PDF', async () => {
    const m = await loadPdfium()
    const bytes = await pdfWith([{ ops: '1 0 0 rg 0 0 10 10 re f' }])
    expect((await vectorFileToSvg(m, bytes)).pages[0]!.svg).toContain('fill="#ff0000"')
  })

  it('a damaged PDF throws the PDF load error', async () => {
    const m = await loadPdfium()
    const broken = new TextEncoder().encode('%PDF-1.7\nnot really a pdf')
    await expect(vectorFileToSvg(m, broken)).rejects.toBeInstanceOf(PdfLoadError)
  })
})
