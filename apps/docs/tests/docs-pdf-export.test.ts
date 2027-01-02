// SPDX-License-Identifier: Apache-2.0
// Docs browser PDF and page-image export (docs/spec/docs-pdf-export.md).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { PDFDocument } from 'pdf-lib'
import { cssFontFamily } from '@gladoffice/docs-core/line-metrics'
import { getLang, setModuleLang, t } from '@gladoffice/docs-core/i18n/locale'
import { openErrorText } from '@gladoffice/ui/open-errors'
import {
  exportFile,
  exportImages,
  exportPdf,
  noteDocumentSwapped,
  runUserExport,
  type FileActionContext,
  type PendingPdfExport,
} from '../src/renderer/file-actions'
import type { DocsHost, ExportedFile } from '../src/web/host'
import * as fontkitModule from '@pdf-lib/fontkit'
import { exportFonts } from '../src/web/pdf-export/export-fonts'
import {
  NO_EXPORT_FONTS,
  faceChooser,
  trueTypeSibling,
  type ExportFace,
} from '../src/web/pdf-export/faces'
import {
  copySheet,
  createHolder,
  facesLoaded,
  sheetNodes,
  sheetPoints,
} from '../src/web/pdf-export/sheets'
import { documentRules, pageCss, pagePictures, selectorKeys } from '@gladoffice/pdf-text/page-svg'
import {
  isStrutFace,
  pictureFace,
  pictureFaces,
  pictureFontCss,
} from '../src/web/pdf-export/picture-fonts'
import { ommlToMathML } from '@gladoffice/math-latex'
import { HIDDEN_TEXT } from '@gladoffice/pdf-text'
import { serveOwnOrigin, weightClass } from '../../../packages/fonts/tests/helpers'

const fontkit =
  (fontkitModule as unknown as { default?: typeof fontkitModule }).default ?? fontkitModule

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const style = (fontFamily: string, fontWeight = '400', fontStyle = 'normal') =>
  ({ fontFamily, fontWeight, fontStyle }) as CSSStyleDeclaration

/** a CJK fallback stand-in for the metric-face tests */
const CJK_FACE = { url: 'gladoffice-export-font:cjk', bold: false, italic: false }
const chooseFaces = faceChooser({ ...NO_EXPORT_FONTS, cjk: [CJK_FACE] })
const files = (family: string, weight?: string, fontStyle?: string) =>
  chooseFaces(style(family, weight, fontStyle)).map((face) => face.url.replace(/^.*\//, ''))

describe('Docs PDF faces', () => {
  it('Docs PDF faces map Office families to metric-compatible self-hosted faces', () => {
    expect(files(`'Calibri','Carlito GO','Noto Sans CJK SC',sans-serif`)[0]).toMatch(
      /^Carlito-Regular\.ttf/,
    )
    expect(files(`'Aptos','Aptos GO','GladOffice PUA Blank'`, '700')[0]).toMatch(
      /^Carlito-Bold\.ttf/,
    )
    expect(files(`'Cambria','Caladea','Noto Serif CJK SC',serif`, '400', 'italic')[0]).toMatch(
      /^Caladea-Italic\.ttf/,
    )
    expect(files(`'Times New Roman','Liberation Serif',serif`, '700', 'italic')[0]).toMatch(
      /^LiberationSerif-BoldItalic\.ttf/,
    )
    expect(files(`'Arial','Liberation Sans',sans-serif`)[0]).toMatch(/^LiberationSans-Regular\.ttf/)
    expect(files(`'Courier New',monospace`)[0]).toMatch(/^LiberationMono-Regular\.ttf/)
    expect(files(`'Consolas','Consolas GO',monospace`)[0]).toMatch(/^LiberationMono-Regular\.ttf/)
    expect(files(`'Segoe UI','Segoe UI GO'`)[0]).toMatch(/^LiberationSans-Regular\.ttf/)
    expect(files(`'DengXian','Noto Sans CJK SC'`)[0]).toBe('gladoffice-export-font:cjk')
    // a bold face exists: no synthetic bold
    const bold = chooseFaces(style('Calibri', '700'))[0]!
    expect(bold).toMatchObject({ bold: true, italic: false })
  })

  it('Docs PDF faces fall back through Carlito, Liberation Sans and Noto CJK', () => {
    const faces = files(`'Wingdings','Comic Sans MS'`)
    expect(faces.map((name) => name.replace(/\.ttf.*$/, ''))).toEqual([
      'Carlito-Regular',
      'LiberationSans-Regular',
      'gladoffice-export-font:cjk',
    ])
    // the CJK face has no bold or italic style: the PDF draws those synthetically
    const cjk = chooseFaces(style('SimSun', '700', 'italic'))
    expect(cjk[0]).toEqual(CJK_FACE)
    // each family appears once
    const serif = files(`'Times New Roman','Liberation Serif','Georgia',serif`)
    expect(new Set(serif).size).toBe(serif.length)
  })
})

/** A sheet holding `text` drawn in the CSS `fontFamily`. */
function sheetWith(fontFamily: string, text: string) {
  const sheet = document.body.appendChild(document.createElement('div'))
  const span = sheet.appendChild(document.createElement('span'))
  span.style.fontFamily = fontFamily
  span.textContent = text
  return { sheet, style: getComputedStyle(span) }
}

/** The family name inside a font file. */
const familyOf = (bytes: Uint8Array) => fontkit.create(bytes).familyName

// WOFF2 decoding and subsetting take seconds when the whole suite loads the machine
describe('Docs PDF fonts from sfntBytes', { timeout: 60_000 }, () => {
  it('a PDF export writes GladOffice-font text as real text in that font', async () => {
    serveOwnOrigin()
    const { sheet, style } = sheetWith(`'Lato','Noto Sans CJK GO',sans-serif`, 'GladOffice Lato')
    const prepared = await exportFonts([sheet], ['Lato'])
    const faces = faceChooser(prepared.fonts)(style) as ExportFace[]
    // the document's own face comes first, as subsets of the GladOffice Lato
    const own = faces.filter((face) => prepared.bytes.has(face.url) && face !== faces.at(-1))
    expect(own.length).toBeGreaterThan(0)
    expect(faces[0]).toBe(own[0])
    for (const face of own) {
      expect(familyOf(prepared.bytes.get(face.url)!)).toBe('Lato')
      expect(face.substitutes).toBeUndefined()
    }
  })

  it('italic GladOffice-font text uses the upright face, which the PDF slants', async () => {
    serveOwnOrigin()
    const { sheet } = sheetWith(`'Lato',sans-serif`, 'GladOffice italic')
    const span = sheet.querySelector('span')!
    span.style.fontStyle = 'italic'
    const prepared = await exportFonts([sheet], ['Lato'])
    const [first] = faceChooser(prepared.fonts)(getComputedStyle(span)) as ExportFace[]
    expect(familyOf(prepared.bytes.get(first!.url)!)).toBe('Lato')
    // not italic: the PDF draws it slanted (fakeItalic)
    expect(first!.italic).toBe(false)
  })

  it('missing SimSun keeps the layout width of Chinese quotation marks in the PDF', async () => {
    serveOwnOrigin()
    const { sheet, style } = sheetWith(cssFontFamily('SimSun'), '“中文‘引号’”')
    const layout = fontkit.create(
      readFileSync('src/renderer/fonts/NotoSerifCJKsc-Regular-subset.woff2'),
    )
    const prepared = await exportFonts([sheet], ['SimSun'])
    const faces = faceChooser(prepared.fonts)(style)
    const fonts = faces
      .filter((face) => prepared.bytes.has(face.url))
      .map((face) => fontkit.create(prepared.bytes.get(face.url)!))
    for (const quote of '‘’“”') {
      const code = quote.codePointAt(0)!
      const pdf = fonts.find((font) => font.hasGlyphForCodePoint(code))
      expect(pdf, quote).toBeDefined()
      expect(pdf!.glyphForCodePoint(code).advanceWidth / pdf!.unitsPerEm).toBe(
        layout.glyphForCodePoint(code).advanceWidth / layout.unitsPerEm,
      )
    }
  })

  it('the Docs PDF CJK fallback comes from the GladOffice Noto Sans SC subsets', async () => {
    serveOwnOrigin()
    const { sheet, style } = sheetWith(`'SimSun','Noto Serif CJK SC',serif`, '中文导出测试')
    const prepared = await exportFonts([sheet], ['SimSun'])
    expect(prepared.fonts.cjk.length).toBeGreaterThan(0)
    for (const face of prepared.fonts.cjk) {
      const bytes = prepared.bytes.get(face.url)!
      expect(familyOf(bytes)).toMatch(/^Noto Sans SC/)
      // pinned to the regular weight
      expect(weightClass(bytes)).toBe(400)
    }
    // together the subsets draw every character
    const drawn = prepared.fonts.cjk.flatMap((face) => {
      const font = fontkit.create(prepared.bytes.get(face.url)!)
      return [...'中文导出测试'].filter((c) => font.hasGlyphForCodePoint(c.codePointAt(0)!))
    })
    expect(new Set(drawn)).toEqual(new Set('中文导出测试'))
    // the CJK face stands in for the document's SimSun, which has no bytes here
    const cjk = faceChooser(prepared.fonts)(style).find(
      (face) => face.url === prepared.fonts.cjk[0]!.url,
    )
    expect((cjk as ExportFace).substitutes).toBe('SimSun')
  })

  it('Arabic, Hindi, Thai and Korean have faces that draw them, bold ones for bold text; Latin asks for none', async () => {
    const requested = serveOwnOrigin()
    const latin = await exportFonts(
      [sheetWith(`'Calibri',sans-serif`, 'Total 25% שלום').sheet],
      ['Calibri'],
    )
    expect(latin.bytes.size).toBe(0)
    expect(requested).toEqual([])
    for (const [text, family] of [
      ['شكرًا، ١٢٣', 'Noto Sans Arabic'],
      ['शिक्षा।', 'Noto Sans Devanagari'],
      ['ปั๊มน้ำ฿', 'Noto Sans Thai'],
      ['서울', 'Noto Sans KR'],
    ] as const)
      for (const weight of ['400', '700']) {
        const { sheet } = sheetWith(`'Calibri','Carlito GO',sans-serif`, text)
        const span = sheet.querySelector('span')!
        span.style.fontWeight = weight
        const prepared = await exportFonts([sheet], ['Calibri'])
        const faces = faceChooser(prepared.fonts)(getComputedStyle(span)) as ExportFace[]
        const own = faces.filter((face) => prepared.bytes.has(face.url))
        // after the metric-compatible faces, which draw the Latin words and the digits
        expect(faces[0]!.url).toMatch(/Carlito/)
        const drawn = own.flatMap((face) => {
          const bytes = prepared.bytes.get(face.url)!
          expect(familyOf(bytes)).toContain(family)
          expect(face).toMatchObject({ bold: weight === '700', italic: false })
          expect(weightClass(bytes)).toBe(Number(weight))
          expect(face.substitutes).toBeUndefined()
          const font = fontkit.create(bytes)
          return [...text].filter((c) => font.hasGlyphForCodePoint(c.codePointAt(0)!))
        })
        expect(new Set(drawn), `${family} ${weight}`).toEqual(new Set(text))
      }
  })

  it('the CJK fallback is cut once for the PDF text and the page pictures', async () => {
    const requested = serveOwnOrigin()
    const files = () => requested.filter((url) => url.split('?')[0]!.endsWith('.woff2')).length
    const { sheet } = sheetWith(`'SimSun','Noto Sans CJK SC',sans-serif`, '中文导出测试')
    const prepared = await exportFonts([sheet], ['SimSun'])
    const cut = files()
    expect(cut).toBeGreaterThan(0)
    // the page pictures ask again for the same characters: nothing is cut again
    for (let picture = 0; picture < 3; picture++) {
      const faces = (await prepared.cjk('中文导出测试'))!
      expect(files()).toBe(cut)
      expect(faces.map((face) => face.text).join('')).toHaveLength(6)
      expect(new Set(faces.flatMap((face) => [...face.text]))).toEqual(new Set('中文导出测试'))
    }
    // a picture that also needs characters the text did not: only those are cut, and
    // each face is given with just the characters asked of it
    const faces = (await prepared.cjk('中文A'))!
    expect(files()).toBe(cut + 1)
    expect(faces.map((face) => face.text).join('')).toHaveLength(3)
    expect(new Set(faces.flatMap((face) => [...face.text]))).toEqual(new Set('中文A'))
    for (const face of faces) {
      const font = fontkit.create(face.bytes)
      for (const char of face.text)
        expect(font.hasGlyphForCodePoint(char.codePointAt(0)!)).toBe(true)
    }
  })

  it("an export without a font's bytes names the font in its notice", async () => {
    serveOwnOrigin()
    // a device font without Local Font Access, and a calibrated GladOffice name
    const garamond = sheetWith(`'Garamond','Noto Serif CJK GO',serif`, 'Device')
    const montserrat = sheetWith(`'Montserrat','Montserrat GO',sans-serif`, 'Calibrated')
    const prepared = await exportFonts(
      [garamond.sheet, montserrat.sheet],
      ['Garamond', 'Montserrat'],
    )
    expect(prepared.fonts.own.size).toBe(0)
    const choose = faceChooser(prepared.fonts)
    expect(choose(garamond.style)[0]).toMatchObject({ substitutes: 'Garamond' })
    expect(choose(montserrat.style)[0]).toMatchObject({ substitutes: 'Montserrat' })
    // the export's status notice names them
    const ui = setup()
    rendering.substituted = ['Garamond', 'Montserrat']
    expect(await exportPdf(ui.ctx)).toBe(true)
    expect(ui.ctx.setStatus).toHaveBeenLastCalledWith(
      `${t('appExportedPdf', { path: 'Quarterly Report.pdf' })} ${t('appExportPdfFontsSubstituted', { fonts: 'Garamond, Montserrat' })}`,
    )
  })

  it('an export does not name a font drawn in its metric-compatible face', async () => {
    serveOwnOrigin()
    const calibri = sheetWith(`'Calibri','Carlito GO',sans-serif`, 'Same layout')
    const times = sheetWith(`'Times New Roman',serif`, 'Same layout')
    const verdana = sheetWith(`'Verdana',sans-serif`, 'Similar face')
    const prepared = await exportFonts(
      [calibri.sheet, times.sheet, verdana.sheet],
      ['Calibri', 'Times New Roman', 'Verdana'],
    )
    const choose = faceChooser(prepared.fonts)
    const first = (style: CSSStyleDeclaration) => choose(style)[0] as ExportFace
    expect(first(calibri.style).url).toMatch(/Carlito/)
    expect(first(calibri.style).substitutes).toBeUndefined()
    expect(first(times.style).url).toMatch(/LiberationSerif/)
    expect(first(times.style).substitutes).toBeUndefined()
    // Liberation Sans is only similar to Verdana: the notice names it
    expect(first(verdana.style).substitutes).toBe('Verdana')
  })
})

describe('Docs PDF pages', () => {
  it("Docs PDF pages keep each sheet's paper size and orientation", () => {
    const sheet = (width: string, height: string) => {
      const element = document.createElement('div')
      element.className = 'pv-page'
      element.style.width = width
      element.style.height = height
      return element
    }
    // Letter landscape (15840 × 12240 twips) and A4 portrait (11906 × 16838 twips)
    expect(sheetPoints(sheet('1056px', '816px'))).toEqual({ width: 792, height: 612 })
    const a4 = sheetPoints(sheet(`${11906 / 15}px`, `${16838 / 15}px`))
    expect(a4.width).toBeCloseTo(595.3, 2)
    expect(a4.height).toBeCloseTo(841.9, 2)
  })

  // docs/spec/docs-pdf-export.md, Pages: a copy inside the app restyled every sheet
  // docs/spec/docs-pdf-export.md, Speed: copying each element's computed style into the
  // picture (hundreds of properties per element of every page) was most of the export
  it('a page picture reads no computed style per element: the stylesheets go in once', async () => {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = '.pv-page { color: rgb(1, 2, 3) } .doc-p { margin: 0 }'
    const holder = createHolder(document.body)
    const pictures = pagePictures(holder, '@font-face{font-family:A;src:url(data:,)}', vi.fn())
    const page = (blocks: number) => {
      const sheet = holder.appendChild(document.createElement('div'))
      sheet.className = 'pv-page'
      sheet.innerHTML = Array.from(
        { length: blocks },
        (_, i) => `<p class="doc-p">Block <b>${i}</b></p>`,
      ).join('')
      return sheet
    }
    const computed = vi.spyOn(window, 'getComputedStyle')
    const small = await pictures.svg(page(10))
    const large = await pictures.svg(page(500))
    expect(computed).not.toHaveBeenCalled()
    for (const svg of [small, large]) {
      expect(svg.match(/<style>/g)).toHaveLength(1)
      expect(svg).toContain('.pv-page { color: rgb(1, 2, 3)')
      expect(svg).toContain('font-family:A')
      expect(svg).not.toMatch(/<p [^>]*style=/)
    }
    expect(large).toContain('Block <b>499</b>')
    style.remove()
  })

  it('a page picture hides the text read as PDF text in its markup, not on the page', async () => {
    const holder = createHolder(document.body)
    const pictures = pagePictures(holder, '', vi.fn())
    const sheet = holder.appendChild(document.createElement('div'))
    sheet.className = 'pv-page'
    sheet.innerHTML = '<p>Read <b>bold</b></p><p>Left in the picture</p>'
    const [read, bold] = Array.from(sheet.querySelectorAll('p')[0]!.childNodes, (node) =>
      node.nodeType === Node.TEXT_NODE ? (node as Text) : (node.firstChild as Text),
    )
    const before = sheet.innerHTML
    const svg = await pictures.svg(sheet, [read!, bold!])
    // each change to the laid-out copy cost a restyle; the markup's copy is free to change
    expect(sheet.innerHTML).toBe(before)
    expect(svg).toContain(`<span style="${HIDDEN_TEXT}">Read </span>`)
    expect(svg).toContain(`<b><span style="${HIDDEN_TEXT}">bold</span></b>`)
    expect(svg).toContain('<p>Left in the picture</p>')
  })

  it('a page picture carries only the rules that can match its page', () => {
    const rules = [
      { text: '.kept .doc-p {}', keys: selectorKeys('.kept .doc-p') },
      { text: '.ribbon-tab {}', keys: selectorKeys('.ribbon-tab, .ribbon-group > button') },
      { text: 'p:not(.x) {}', keys: selectorKeys('p:not(.x)') },
      { text: '[data-a="b.c"] {}', keys: selectorKeys('[data-a="b.c"]') },
      { text: 'td.cell::before {}', keys: selectorKeys('td.cell::before') },
      { text: '@keyframes spin {}', keys: null },
    ]
    const css = pageCss(rules, new Set(['div', 'p', '.doc-p', 'td']))
    expect(css).toContain('.kept .doc-p')
    expect(css).toContain('p:not(.x)')
    expect(css).toContain('[data-a="b.c"]')
    expect(css).toContain('@keyframes spin')
    expect(css).not.toContain('.ribbon-tab')
    expect(css).not.toContain('td.cell')
  })

  it("a page picture decides @media rules in the editor's window", () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('screen') }))
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent =
      '@media screen { .shown { color: red } } @media print { .printed { color: blue } }' +
      '@font-face { font-family: Gone; src: url(gone.ttf) }'
    try {
      const css = documentRules(document)
        .map((rule) => rule.text)
        .join('\n')
      expect(css).toContain('.shown')
      expect(css).not.toContain('@media')
      expect(css).not.toContain('.printed')
      expect(css).not.toContain('Gone')
    } finally {
      style.remove()
    }
  })

  it('a page picture fetches each picture once per export, as a data URL', async () => {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = '.pic-bg { background-image: url(pictures/bg.png) }'
    const holder = createHolder(document.body)
    const fetchUrl = vi.fn(async (_url: string) => 'data:image/png;base64,AAAA')
    const pictures = pagePictures(holder, '', fetchUrl)
    const sheet = holder.appendChild(document.createElement('div'))
    sheet.className = 'pv-page'
    sheet.innerHTML =
      '<img src="blob:pic-1" srcset="a.png 2x"><div style="background-image: url(blob:pic-1)"></div>' +
      '<p class="pic-bg"></p>'
    const first = await pictures.svg(sheet)
    const second = await pictures.svg(sheet)
    style.remove()
    expect(fetchUrl.mock.calls.map(([url]) => url)).toEqual([
      'blob:pic-1',
      new URL('pictures/bg.png', document.baseURI).href,
    ])
    for (const svg of [first, second]) {
      // the page CSS is XML character data in the SVG, its quotes escaped
      expect(svg).toContain(
        '.pic-bg { background-image: url(&quot;data:image/png;base64,AAAA&quot;)',
      )
      expect(svg).toContain('src="data:image/png;base64,AAAA"')
      expect(svg).toContain('url(&quot;data:image/png;base64,AAAA&quot;)')
      expect(svg).not.toContain('blob:')
      expect(svg).not.toContain('srcset')
    }
  })

  it('a page picture keeps a fragment url(#id) as it is and fetches nothing for it', async () => {
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = '.pic-clip { clip-path: url(#clip-a) }'
    const holder = createHolder(document.body)
    const fetchUrl = vi.fn(async (_url: string) => 'data:image/png;base64,AAAA')
    const pictures = pagePictures(holder, '', fetchUrl)
    const sheet = holder.appendChild(document.createElement('div'))
    sheet.className = 'pv-page'
    sheet.innerHTML = '<p class="pic-clip"></p><div style="mask: url(#mask-b)"></div>'
    const svg = await pictures.svg(sheet)
    style.remove()
    expect(fetchUrl).not.toHaveBeenCalled()
    expect(svg).toMatch(/clip-path: url\((?:&quot;)?#clip-a(?:&quot;)?\)/)
    expect(svg).toMatch(/mask: url\((?:&quot;)?#mask-b(?:&quot;)?\)/)
  })

  it('a page picture keeps a drawing in a data URL whose own gradient is a url(#id)', async () => {
    const drawing = encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg"><path fill="url(#g)"/></svg>',
    )
    const holder = createHolder(document.body)
    const fetchUrl = vi.fn(async (_url: string) => '')
    const pictures = pagePictures(holder, '', fetchUrl)
    const sheet = holder.appendChild(document.createElement('div'))
    const box = sheet.appendChild(document.createElement('div'))
    box.setAttribute('style', `background-image:url("data:image/svg+xml,${drawing}")`)
    const svg = await pictures.svg(sheet)
    expect(fetchUrl).not.toHaveBeenCalled()
    expect(svg).toContain(`url(&quot;data:image/svg+xml,${drawing}&quot;)`)
  })

  // docs/spec/docs-pdf-export.md, Speed: each sheet of a 38-page report held the whole
  // document, and the font scans read every element of every sheet
  it('the font scan reads each document block once, not once per sheet', () => {
    const sheets = [0, 1].map((n) => {
      const sheet = document.body.appendChild(document.createElement('div'))
      sheet.className = 'pv-page'
      sheet.innerHTML =
        `<div class="pv-hf">Page ${n + 1}</div><div class="pv-clip"><div class="pv-content">` +
        '<p data-idx="0">One <b>bold</b></p><p data-idx="1">Two</p></div></div>'
      return sheet
    })
    const texts = [...sheetNodes(sheets, NodeFilter.SHOW_TEXT)].map((node) => node.nodeValue)
    expect(texts).toEqual(['Page 1', 'One ', 'bold', 'Two', 'Page 2'])
    const elements = [...sheetNodes(sheets, NodeFilter.SHOW_ELEMENT)] as Element[]
    expect(elements.filter((element) => element.localName === 'b')).toHaveLength(1)
    expect(elements.filter((element) => element.classList.contains('pv-page'))).toHaveLength(2)
  })

  it('the PDF copy holder sits outside the app, so a copy never restyles the preview', () => {
    const app = document.body.appendChild(document.createElement('div'))
    app.className = 'app'
    const preview = app.appendChild(document.createElement('div'))
    preview.className = 'pagination-preview'
    const holder = createHolder(preview)
    try {
      expect(holder.parentElement).toBe(document.body)
      expect(app.contains(holder)).toBe(false)
    } finally {
      holder.remove()
      app.remove()
    }
  })

  // docs/spec/docs-pdf-export.md, Markup: the copy shows what the preview shows
  it("the PDF copy holder carries the app's markup view", () => {
    const app = document.body.appendChild(document.createElement('div'))
    app.className = 'app read-mode rev-display-none'
    const preview = app.appendChild(document.createElement('div'))
    preview.className = 'pagination-preview'
    const holder = createHolder(preview)
    try {
      expect([...holder.classList]).toEqual(['docs-pdf-copy', 'rev-display-none'])
    } finally {
      holder.remove()
      app.remove()
    }
  })

  // docs/spec/docs-pdf-export.md, Pages: a pruned copy whose spacer lays out a pixel
  // short (rounding, margins the computed style does not show) once fell back to the
  // whole document on that page, a picture of thousands of elements
  it('a PDF copy keeps only the blocks near its page when a spacer lands a pixel off', async () => {
    const BLOCK = 50
    // a stand-in layout: blocks stack, each spacer 0.7 px taller than its height says
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const box = (top: number, height: number) =>
        ({ top, bottom: top + height, height, left: 0, right: 600, width: 600 }) as DOMRect
      if (this.classList.contains('pv-clip')) return box(0, 1000)
      // the page window starts 2000 px into the document
      if (this.classList.contains('pv-content')) return box(-2000, 5000)
      const content = this.parentElement
      if (!content?.classList.contains('pv-content')) return box(0, 0)
      let y = -2000
      for (const child of content.children) {
        const height = child.classList.contains('pv-prune-spacer')
          ? Number.parseFloat((child as HTMLElement).style.height) + 0.7
          : BLOCK
        if (child === this) return box(y, height)
        y += height
      }
      return box(0, 0)
    })
    const sheet = document.createElement('div')
    sheet.className = 'pv-page'
    // the first block holds a picture, so it is kept from further away
    sheet.innerHTML = `<div class="pv-clip"><div class="pv-content">${Array.from(
      { length: 100 },
      (_, i) => (i === 0 ? '<p><svg></svg></p>' : `<p>Block ${i}</p>`),
    ).join('')}</div></div>`
    document.body.append(sheet)
    const holder = createHolder(sheet)
    const measured = vi.mocked(HTMLElement.prototype.getBoundingClientRect)
    const copy = await copySheet(sheet, holder)
    // the copy's blocks are measured only once it is pruned (docs/spec/docs-pdf-export.md,
    // Speed): laying the whole document out again for every page took seconds
    const copyReads = measured.mock.contexts.filter(
      (element) => (element as HTMLElement).closest('.docs-pdf-copy') !== null,
    )
    expect(copyReads.length).toBeLessThan(80)
    const kept = copy.querySelectorAll('.pv-content > p')
    // the picture block and the blocks within a line or two of the 2000-3000 window
    expect(kept.length).toBeLessThan(30)
    expect(kept[1]?.textContent).toBe('Block 38')
  })
})

describe('Docs PDF copy fonts', () => {
  /** A document whose font set never reports ready, as WebKit's editor frame does. */
  const stuckDocument = (faces: Partial<FontFace>[]) =>
    ({
      fonts: Object.assign(faces, { ready: new Promise(() => {}), status: 'loading' }),
    }) as unknown as Document

  it('the PDF copy waits only for faces that are loading', async () => {
    let finish!: () => void
    const face: { status: FontFaceLoadStatus; loaded?: Promise<unknown> } = { status: 'loading' }
    face.loaded = new Promise((resolve) => {
      finish = () => {
        face.status = 'loaded'
        resolve(face)
      }
    })
    let done = false
    const wait = facesLoaded(stuckDocument([face as FontFace, { status: 'unloaded' }])).then(
      () => (done = true),
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(done).toBe(false)
    finish()
    await wait
    expect(done).toBe(true)
    // nothing loading: no wait for the font set's ready
    await facesLoaded(stuckDocument([{ status: 'loaded' }, { status: 'unloaded' }]))
  })

  it('the PDF copy waits for a face that reads as an error until it has failed', async () => {
    // WebKit's status for a face it is still fetching
    let finish!: () => void
    const late: { status: FontFaceLoadStatus; loaded?: Promise<unknown> } = { status: 'error' }
    late.loaded = new Promise((resolve) => {
      finish = () => {
        late.status = 'loaded'
        resolve(late)
      }
    })
    const failed = { status: 'error' as const, loaded: Promise.reject(new Error('404')) }
    let done = false
    const wait = facesLoaded(stuckDocument([late as FontFace, failed])).then(() => (done = true))
    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(done).toBe(false)
    finish()
    await wait
    // a face that failed holds nothing, not even one 50 ms look
    vi.useFakeTimers()
    try {
      await facesLoaded(stuckDocument([failed]))
    } finally {
      vi.useRealTimers()
    }
  })

  it('the PDF copies wait once for a face that never settles', async () => {
    const stuck = { status: 'loading', loaded: new Promise(() => {}) } as unknown as FontFace
    const late = new Set<FontFace>()
    vi.useFakeTimers()
    try {
      const first = facesLoaded(stuckDocument([stuck]), 10_000, late)
      await vi.advanceTimersByTimeAsync(10_000)
      await first
      // the next page: no timer has to pass
      await facesLoaded(stuckDocument([stuck]), 10_000, late)
    } finally {
      vi.useRealTimers()
    }
  })

  it('the PDF copy stops waiting for a face that never settles', async () => {
    const stuck = { status: 'loading', loaded: new Promise(() => {}) } as unknown as FontFace
    const started = Date.now()
    await facesLoaded(stuckDocument([stuck]), 50)
    // Hang guard: the 50 ms limit, not the face, ends the wait
    expect(Date.now() - started).toBeLessThan(4000)
    // a face that has loaded while its loaded promise stays pending, as in WebKit
    const settled = { status: 'loading' as FontFaceLoadStatus, loaded: new Promise(() => {}) }
    setTimeout(() => (settled.status = 'loaded'), 20)
    const again = Date.now()
    await facesLoaded(stuckDocument([settled as unknown as FontFace]), 5000)
    // Hang guard: the face's status, not the 5,000 ms limit, ends this one
    expect(Date.now() - again).toBeLessThan(4000)
  })
})

describe('Docs PDF equations', () => {
  it("the PDF copy hides the display equation's Edit button", () => {
    const preview = document.body.appendChild(document.createElement('div'))
    preview.className = 'pagination-preview'
    const holder = createHolder(preview)
    // its rules as the browser parses them (jsdom cannot match the pseudo-elements in them)
    const rules = Array.from(holder.querySelector('style')!.sheet!.cssRules) as CSSStyleRule[]
    const hiding = rules.filter((rule) =>
      rule.selectorText
        .split(',')
        .some((part) => part.trim() === '.docs-pdf-copy .doc-formula-edit'),
    )
    expect(hiding.map((rule) => rule.style.getPropertyValue('display'))).toEqual(['none'])
  })

  // docs/spec/docs-shared-agent.md, Render: the model took the highlight for formatting
  it('the PDF copy and the render picture leave out the AI-change highlight', () => {
    const preview = document.body.appendChild(document.createElement('div'))
    preview.className = 'pagination-preview'
    const holder = createHolder(preview)
    const rules = Array.from(holder.querySelector('style')!.sheet!.cssRules) as CSSStyleRule[]
    const plain = rules.filter((rule) =>
      rule.selectorText.split(',').some((part) => part.trim() === '.docs-pdf-copy .ai-changed'),
    )
    expect(plain.map((rule) => rule.style.getPropertyValue('background'))).toEqual(['none'])
    expect(plain.map((rule) => rule.style.getPropertyValue('box-shadow'))).toEqual(['none'])
  })

  // docs/spec/fonts.md, The math font (jsdom drops an @font-face's src, so the face itself)
  it('a page picture with an equation carries the math font whole', async () => {
    const woff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 1, 2, 3])
    const load = async () => ({ bytes: woff2, has: () => true, baseline: 0.8 })
    const subset = { subset: vi.fn() }
    const face = (math: boolean) =>
      pictureFace(
        'https://font0.gladoffice.com/f.woff2',
        [...'f(x)'],
        load,
        subset,
        async () => null,
        math,
      )
    // Latin text alone never needs another WOFF2 face in the picture: the PDF draws it
    expect(await face(false)).toEqual([])
    // the math font's delimiter variants have no characters of their own: it goes in whole
    expect(await face(true)).toEqual([
      { src: 'url(data:font/woff2;base64,d09GMgECAw==) format("woff2")' },
    ])
    expect(subset.subset).not.toHaveBeenCalled()
  })

  // docs/spec/docs-pdf-export.md, Faces: the CLI's page lays CJK out in these slices
  it('a page picture draws a GladOffice Noto Sans SC slice from the shared CJK subsets', async () => {
    const woff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 1, 2, 3])
    const load = async () => ({ bytes: woff2, has: () => true, baseline: 0.8 })
    const cjk = vi.fn(async (text: string) => [{ bytes: new Uint8Array([0, 1, 0, 0]), text }])
    const sources = await pictureFace(
      '/fonts/notosanssc/0049f7154dcc3fa0.woff2',
      [...'中文'],
      load,
      { subset: vi.fn() },
      cjk,
    )
    expect(cjk).toHaveBeenCalledWith('中文', false)
    expect(sources).toEqual([
      { src: 'url(data:font/ttf;base64,AAEAAA==) format("truetype")', range: 'U+4e2d,U+6587' },
    ])
  })

  // docs/spec/docs-pdf-export.md, Faces: a line takes its height from the first face with a space
  it("a page picture's CJK subsets claim only the characters of the page's own rule", async () => {
    class FontFaceRule {
      style: unknown
      constructor(css: Record<string, string>) {
        this.style = Object.assign(Object.keys(css), {
          getPropertyValue: (name: string) => css[name] ?? '',
        })
      }
    }
    vi.stubGlobal('CSSFontFaceRule', FontFaceRule)
    vi.stubGlobal('CSSGroupingRule', class {})
    const src = 'url("/fonts/notosanssc/0049f7154dcc3fa0.woff2") format("woff2")'
    const rule = (range: Record<string, string>) =>
      new FontFaceRule({ 'font-family': '"Noto Sans CJK GO"', src, ...range })
    const sheet = document.createElement('div')
    sheet.innerHTML = '<p style="font-family: Mangal, \'Noto Sans CJK GO\'">a 中</p>'
    document.body.append(sheet)
    const css = async (range: Record<string, string>) => {
      vi.spyOn(document, 'styleSheets', 'get').mockReturnValue([
        { cssRules: [rule(range)] },
      ] as never)
      const woff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32])
      return pictureFontCss(
        [sheet],
        async () => ({ bytes: woff2, has: () => true, baseline: 0.8 }),
        { subset: vi.fn() },
        async (text) => [{ bytes: new Uint8Array([0, 1, 0, 0]), text }],
      )
    }
    const cjkOnly = await css({ 'unicode-range': 'U+4E00-9FFF' })
    expect(/unicode-range:([^;}]*)/.exec(cjkOnly)?.[1]).toBe('U+4e2d')
    expect(await css({})).toMatch(/unicode-range:[^;}]*U\+20,/)
  })

  // text that stays in the picture (vertical text) keeps the face it was laid out in
  it('a page picture draws a GladOffice Noto Serif SC slice from Noto Serif SC subsets', async () => {
    const woff2 = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 1, 2, 3])
    const load = async () => ({ bytes: woff2, has: () => true, baseline: 0.8 })
    const cjk = vi.fn(async (text: string) => [{ bytes: new Uint8Array([0, 1, 0, 0]), text }])
    await pictureFace(
      '/fonts/notoserifsc/0049f7154dcc3fa0.woff2',
      [...'中文'],
      load,
      { subset: vi.fn() },
      cjk,
    )
    expect(cjk).toHaveBeenCalledWith('中文', true)
  })

  // docs/spec/fonts.md, Bundled metric-compatible faces: the screen draws them from WOFF2
  // docs/spec/fonts.md, Bundled metric-compatible faces: the page draws them from WOFF2
  it('a page picture cuts a bundled metric face from the TrueType file the export embeds', () => {
    const [carlito] = faceChooser(NO_EXPORT_FONTS)({
      fontFamily: 'Calibri',
      fontWeight: '400',
      fontStyle: 'normal',
    } as CSSStyleDeclaration)
    // the bundler's hashed name, the dev server's plain one, with or without a query
    expect(trueTypeSibling('https://gladoffice.com/assets/Carlito-Regular-CdY1noVI.woff2')).toBe(
      carlito!.url,
    )
    expect(trueTypeSibling('/@fs/repo/packages/ui/src/fonts/Carlito-Regular.woff2?v=1')).toBe(
      carlito!.url,
    )
    expect(carlito!.url).toMatch(/Carlito-Regular[^/]*\.ttf$/)
    // a style is never taken for a longer one, and other WOFF2 files have no sibling
    expect(trueTypeSibling('/assets/Carlito-BoldItalic-0dXjwGA0.woff2')).toMatch(
      /Carlito-BoldItalic[^/]*\.ttf$/,
    )
    expect(trueTypeSibling('/assets/Carlito-Bold-D4miuaZ4.woff2')).toMatch(
      /Carlito-Bold(-[^/]*)?\.ttf$/,
    )
    expect(trueTypeSibling('/assets/LiberationMono-Italic.woff2')).toMatch(/LiberationMono-Italic/)
    expect(
      trueTypeSibling('https://font0.gladoffice.com/inter/3100e775e8616cd2.woff2'),
    ).toBeUndefined()
    expect(trueTypeSibling('/assets/NotoSansCJKsc-Regular-subset-BuHGXxnc.woff2')).toBeUndefined()
  })

  it('each picture face is read and cut once per export, however many rules name it', async () => {
    const ttf = new Uint8Array(
      readFileSync(
        resolve(import.meta.dirname, '../../../packages/ui/src/fonts/Carlito-Regular.ttf'),
      ),
    )
    const load = vi.fn(async () => ({ bytes: ttf, has: () => true, baseline: 0.8 }))
    const subset = { subset: vi.fn(async () => new Uint8Array([0, 1, 0, 0])) }
    const face = pictureFaces([...'Hi'], load, subset, async () => null)
    // Calibri, Carlito, Aptos and their GO aliases all draw from Carlito-Regular
    const url = '/assets/Carlito-Regular.ttf'
    const [a, b, c] = await Promise.all([face(url), face(url), face(url)])
    expect(b).toBe(a)
    expect(c).toBe(a)
    expect(load).toHaveBeenCalledTimes(1)
    expect(subset.subset).toHaveBeenCalledTimes(1)
  })

  it('a page picture keeps the glyphless strut face that sizes CJK lines', () => {
    // docs/spec/docs-layout-fields.md, East Asian line boxes: without the strut face the
    // picture laid 12 pt SimSun lines out 27 px apart instead of 24, so the text of a long
    // paragraph slid down the page and lines outside the page window showed in it
    const rule = (descriptors: Record<string, string>) =>
      ({ style: { getPropertyValue: (name: string) => descriptors[name] ?? '' } }) as never
    const strut = { 'font-family': '"GladOffice Grid Strut"', 'ascent-override': '86%' }
    expect(isStrutFace(rule(strut))).toBe(true)
    expect(isStrutFace(rule({ ...strut, 'font-family': '"GladOffice Strut FangSong"' }))).toBe(true)
    // ordinary faces are still cut to the document's characters
    expect(isStrutFace(rule({ ...strut, 'font-family': '"Carlito GO"' }))).toBe(false)
    // WebKit does not know ascent-override: the rule stands there without it
    expect(isStrutFace(rule({ 'font-family': 'GladOffice Grid Strut' }))).toBe(true)
  })

  it('a piecewise brace opens with a stretchy { and has no closing delimiter', () => {
    // fixtures/docs/16-equations.docx: f(x) = { x, x >= 0 / -x, x < 0
    const row = (text: string) => `<m:e><m:r><m:t>${text}</m:t></m:r></m:e>`
    const mathml = ommlToMathML(
      '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' +
        '<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr>' +
        `<m:e><m:eqArr>${row('x,x≥0')}${row('−x,x<0')}</m:eqArr></m:e></m:d></m:oMath>`,
    )
    const math = new DOMParser().parseFromString(mathml, 'application/xml').documentElement
    const fences = Array.from(math.getElementsByTagName('mo'), (mo) => [
      mo.textContent,
      mo.getAttribute('stretchy'),
    ])
    expect(fences.filter(([text]) => '{}()[]'.includes(text ?? 'x'))).toEqual([['{', 'true']])
    expect(math.getElementsByTagName('mtr')).toHaveLength(2)
  })
})

const rendering = vi.hoisted(() => ({
  render: vi.fn<(pages: HTMLElement[], isCurrent: () => boolean) => Promise<Uint8Array>>(),
  substituted: [] as string[],
  options: undefined as object | undefined,
  pictureTexts: [] as string[],
}))
vi.mock('../src/web/pdf-export/render', () => ({
  renderSheets: async (
    pages: HTMLElement[],
    isCurrent: () => boolean,
    _families: string[],
    onPage?: (done: number, total: number) => void,
    options?: object,
  ) => {
    rendering.options = options
    const bytes = await rendering.render(pages, isCurrent)
    pages.forEach((_, index) => onPage?.(index + 1, pages.length))
    return { bytes, substituted: rendering.substituted, pictureTexts: rendering.pictureTexts }
  },
}))
const pdfjs = vi.hoisted(() => ({ pages: 3 }))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: pdfjs.pages,
      getPage: async (index: number) => ({
        getViewport: () => ({ width: 10, height: 10 }),
        render: () => ({
          promise: Promise.resolve().then(() => {
            pageDrawn = index
          }),
        }),
        cleanup: () => {},
      }),
    }),
    destroy: async () => {},
  }),
}))
let pageDrawn = 0

function setup(fileName = 'Quarterly Report.docx') {
  setModuleLang('en')
  const preview = document.body.appendChild(document.createElement('div'))
  preview.className = 'pagination-preview'
  const sheets = [0, 1, 2].map((index) => {
    const sheet = preview.appendChild(document.createElement('div'))
    sheet.className = 'pv-page'
    sheet.dataset.pvPage = String(index)
    return sheet
  })
  const exported: ExportedFile[] = []
  const exportFile = vi.fn<DocsHost['exportFile']>(async (file) => {
    exported.push(file)
    return true
  })
  rendering.render.mockReset()
  rendering.substituted = []
  rendering.pictureTexts = []
  rendering.render.mockImplementation(async (pages, isCurrent) => {
    expect(isCurrent()).toBe(true)
    const pdf = await PDFDocument.create()
    for (const _ of pages) pdf.addPage([612, 792])
    return pdf.save()
  })
  const pending: { current: PendingPdfExport | false } = { current: false }
  const ctx = {
    host: { exportFile, onBusy: vi.fn() },
    doc: { fileName, filePath: null, hash: '', parsed: { docDefaults: { lang: 'fr-FR' } } },
    docInfo: { title: 'Budget' },
    editor: null,
    setStatus: vi.fn(),
    setExportBusy: vi.fn(),
    pendingMixedExportRef: pending,
    setShowPagePreview: vi.fn(),
    bumpPendingExportTick: vi.fn(),
  } as unknown as FileActionContext & { setStatus: ReturnType<typeof vi.fn> }
  return {
    ctx,
    sheets,
    preview,
    exported,
    exportFile,
    pending,
    // another document replaces this one (the editor's generation moves on)
    close: () => noteDocumentSwapped(null),
  }
}

describe('Docs PDF export', () => {
  it('Docs PDF export writes rendered bytes through the shell export without save receipts', async () => {
    const ui = setup()
    ui.sheets[1]!.classList.add('pv-print-skip')
    const saved = vi.fn()
    window.addEventListener('gladoffice-save-complete', saved)
    expect(await exportPdf(ui.ctx)).toBe(true)
    window.removeEventListener('gladoffice-save-complete', saved)
    expect(rendering.render).toHaveBeenCalledOnce()
    expect(rendering.render.mock.calls[0]![0]).toEqual([ui.sheets[0], ui.sheets[2]])
    // a tagged PDF of the document's title and language
    expect(rendering.options).toMatchObject({ tagged: { title: 'Budget', lang: 'fr-FR' } })
    expect(ui.exported).toHaveLength(1)
    const file = ui.exported[0]!
    expect(file).toMatchObject({ name: 'Quarterly Report.pdf', mimeType: 'application/pdf' })
    expect((await PDFDocument.load(file.bytes)).getPageCount()).toBe(2)
    expect(ui.ctx.setStatus).toHaveBeenLastCalledWith(
      t('appExportedPdf', { path: 'Quarterly Report.pdf' }),
    )
    expect(saved).not.toHaveBeenCalled()
  })

  it('Export PDF says which words are in the page picture only', async () => {
    const ui = setup()
    rendering.pictureTexts = ['0', 'North', 'North']
    expect(await exportPdf(ui.ctx)).toBe(true)
    expect(ui.ctx.setStatus).toHaveBeenLastCalledWith(
      `${t('appExportedPdf', { path: 'Quarterly Report.pdf' })} ${await openErrorText(getLang(), 'textInPdfPicture', { texts: '"North", "0"' })}`,
    )
  })

  it('Docs PDF export returns cancellation without fallback', async () => {
    const declined = setup('A.docx')
    const notice = vi.spyOn(await import('@gladoffice/pdf-text/picture-notice'), 'pictureNotice')
    rendering.pictureTexts = ['North']
    declined.exportFile.mockResolvedValueOnce(false)
    expect(await exportPdf(declined.ctx)).toBe(false)
    expect(declined.ctx.setStatus).toHaveBeenLastCalledWith(t('appExportPdfCanceled'))
    expect(notice).not.toHaveBeenCalled()
    document.body.replaceChildren()

    // the platform's own picker, cancelled
    const aborted = setup('A.docx')
    aborted.exportFile.mockRejectedValueOnce(
      new DOMException('The user aborted a request.', 'AbortError'),
    )
    expect(await exportPdf(aborted.ctx)).toBe(false)
    expect(aborted.exportFile).toHaveBeenCalledOnce()
    expect(aborted.ctx.setStatus).toHaveBeenLastCalledWith(t('appExportPdfCanceled'))
    document.body.replaceChildren()

    // other failures are reported
    const failing = setup('A.docx')
    failing.exportFile.mockRejectedValueOnce(new Error('disk full'))
    expect(await exportPdf(failing.ctx)).toBe(false)
    expect(failing.ctx.setStatus).toHaveBeenLastCalledWith(
      t('appExportPdfFailed', { error: 'disk full' }),
    )
  })

  it('Docs PDF export drops renders whose document closed or changed', async () => {
    // replaced while rendering: no destination is requested and nothing is reported
    const late = setup('A.docx')
    rendering.render.mockImplementationOnce(async () => {
      late.close()
      return new Uint8Array([1, 2, 3])
    })
    expect(await exportPdf(late.ctx)).toBe(false)
    expect(late.exportFile).not.toHaveBeenCalled()
    expect(late.ctx.setStatus).toHaveBeenLastCalledWith(t('appExportingPdf'))
    document.body.replaceChildren()

    // the preview closed while rendering: its sheets are gone, the export is cancelled
    const preview = setup('A.docx')
    rendering.render.mockImplementationOnce(async (_pages, isCurrent) => {
      preview.preview.remove()
      expect(isCurrent()).toBe(false)
      return new Uint8Array([1, 2, 3])
    })
    expect(await exportPdf(preview.ctx)).toBe(false)
    expect(preview.exportFile).not.toHaveBeenCalled()
    expect(preview.ctx.setStatus).toHaveBeenLastCalledWith(t('appExportPdfCanceled'))
    document.body.replaceChildren()

    // a destination that settles after the document was replaced reports nothing
    const settled = setup('A.docx')
    settled.exportFile.mockImplementationOnce(async () => {
      settled.close()
      return true
    })
    expect(await exportPdf(settled.ctx)).toBe(false)
    expect(settled.ctx.setStatus).toHaveBeenLastCalledWith(
      t('appExportingPdfPage', { n: 3, total: 3 }),
    )
  })

  it('Docs PDF export ignores a document replaced while its content loads', async () => {
    const ui = setup('A.docx')
    const pending = exportPdf(ui.ctx)
    ui.close()
    expect(await pending).toBe(false)
    expect(rendering.render).not.toHaveBeenCalled()
    // the click's own feedback only: nothing reported after the document was replaced
    expect(ui.ctx.setStatus.mock.calls).toEqual([[t('appExportingPdf')]])
  })

  it('Docs page-image export renders the PDF in memory and writes one PNG or one ZIP', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback) {
      callback(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, pageDrawn])]))
    })
    pdfjs.pages = 3
    const ui = setup('Report.docx')
    expect(await exportImages(ui.ctx)).toBe(true)
    // the PDF stays in memory: the only file is the ZIP
    expect(ui.exported).toHaveLength(1)
    const zipFile = ui.exported[0]!
    expect(zipFile).toMatchObject({ name: 'Report-pages.zip', mimeType: 'application/zip' })
    const zip = await JSZip.loadAsync(zipFile.bytes)
    expect(Object.keys(zip.files)).toEqual(['Report-01.png', 'Report-02.png', 'Report-03.png'])
    expect([...(await zip.file('Report-02.png')!.async('uint8array'))]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 2,
    ])
    expect(ui.ctx.setStatus).toHaveBeenLastCalledWith(
      t('appExportImagesDone', { count: 3, dir: 'Report-pages.zip' }),
    )
    document.body.replaceChildren()

    // one page: the PNG itself
    pdfjs.pages = 1
    const single = setup('Memo.docx')
    expect(await exportImages(single.ctx)).toBe(true)
    expect(single.exported).toHaveLength(1)
    expect(single.exported[0]).toMatchObject({ name: 'Memo-01.png', mimeType: 'image/png' })
    expect([...single.exported[0]!.bytes]).toEqual([0x89, 0x50, 0x4e, 0x47, 1])
    document.body.replaceChildren()

    // a cancelled destination
    const cancelled = setup('Memo.docx')
    cancelled.exportFile.mockResolvedValueOnce(false)
    expect(await exportImages(cancelled.ctx)).toBe(false)
    expect(cancelled.ctx.setStatus).toHaveBeenLastCalledWith(t('appExportImagesCanceled'))
  })
})

describe('Docs export progress', () => {
  it('a second export request joins the running one and starts nothing new', async () => {
    const ui = setup('Joined.docx')
    let finish!: () => void
    const held = new Promise<void>((resolve) => (finish = resolve))
    rendering.render.mockImplementationOnce(async (pages) => {
      await held
      const pdf = await PDFDocument.create()
      for (const _ of pages) pdf.addPage([612, 792])
      return pdf.save()
    })
    const first = runUserExport(ui.ctx, 'pdf')
    // feedback before any wait: the status and the busy mark are set in the click
    expect(ui.ctx.setStatus).toHaveBeenCalledWith(t('appExportingPdf'))
    expect(ui.ctx.setExportBusy).toHaveBeenLastCalledWith(true)
    // closing the tab asks first
    expect(ui.ctx.host.onBusy).toHaveBeenLastCalledWith(t('appExportingPdf'))
    await vi.waitFor(() => expect(rendering.render).toHaveBeenCalledOnce())
    // the preview's Export PDF, and File › Export Pages as Images, join it
    const fromPreview = runUserExport(ui.ctx, 'pdf')
    const images = runUserExport(ui.ctx, 'images')
    expect(fromPreview).toBe(first)
    expect(images).toBe(first)
    finish()
    expect(await first).toBe(true)
    expect(rendering.render).toHaveBeenCalledOnce()
    expect(ui.exported).toHaveLength(1)
    expect(ui.ctx.setExportBusy).toHaveBeenLastCalledWith(false)
    expect(ui.ctx.host.onBusy).toHaveBeenLastCalledWith(null)
    // once settled, the next request starts a new export
    expect(await runUserExport(ui.ctx, 'pdf')).toBe(true)
    expect(ui.exported).toHaveLength(2)
  })

  it('an export reports each page in the words of the running export', async () => {
    const pdf = setup('Pages.docx')
    expect(await runUserExport(pdf.ctx, 'pdf')).toBe(true)
    const pdfStatus = pdf.ctx.setStatus.mock.calls.map(([status]) => status)
    expect(pdfStatus[0]).toBe(t('appExportingPdf'))
    for (const n of [1, 2, 3])
      expect(pdfStatus).toContain(t('appExportingPdfPage', { n, total: 3 }))
    document.body.replaceChildren()

    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback) {
      callback(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]))
    })
    pdfjs.pages = 3
    const images = setup('Pages.docx')
    expect(await runUserExport(images.ctx, 'images')).toBe(true)
    const imageStatus = images.ctx.setStatus.mock.calls.map(([status]) => status)
    expect(imageStatus[0]).toBe(t('appExportingImages'))
    for (const n of [1, 2, 3])
      expect(imageStatus).toContain(t('appExportingImagesPage', { n, total: 3 }))
    // never the PDF's words: the user asked for images
    expect(imageStatus.some((status) => status.includes('PDF'))).toBe(false)
  })
})

describe('Docs PDF export names', () => {
  it('a .gladdoc exports as <stem>.pdf, without its extension', async () => {
    const ui = setup('Report.gladdoc')
    expect(await exportPdf(ui.ctx)).toBe(true)
    expect(ui.exported[0]).toMatchObject({ name: 'Report.pdf' })
  })
})

describe('Docs exports for the workspace control', () => {
  it("Docs hands File › Export's PDF and page images to the workspace control with progress", async () => {
    const ui = setup('Report.docx')
    rendering.render.mockImplementation(async (pages, isCurrent) => {
      expect(isCurrent()).toBe(true)
      const pdf = await PDFDocument.create()
      for (const _ of pages) pdf.addPage([612, 792])
      return pdf.save()
    })
    const progress = vi.fn()
    const pdf = await exportFile(ui.ctx, 'pdf', progress)
    expect(pdf).toMatchObject({ name: 'Report.pdf', mimeType: 'application/pdf' })
    expect((await PDFDocument.load(pdf!.bytes)).getPageCount()).toBe(3)
    expect(progress.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ])
    // handed back, not written
    expect(ui.exportFile).not.toHaveBeenCalled()
    expect(ui.ctx.setStatus).toHaveBeenLastCalledWith(t('appExportedPdf', { path: 'Report.pdf' }))
    document.body.replaceChildren()

    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback) {
      callback(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, pageDrawn])]))
    })
    pdfjs.pages = 3
    const pages = setup('Report.docx')
    const images = await exportFile(pages.ctx, 'images', progress)
    expect(images).toMatchObject({ name: 'Report-pages.zip', mimeType: 'application/zip' })
    expect(Object.keys((await JSZip.loadAsync(images!.bytes)).files)).toHaveLength(3)
    expect(pages.exportFile).not.toHaveBeenCalled()
    // the PNGs, page by page, after the PDF's pages
    expect(progress).toHaveBeenLastCalledWith(3, 3)
    document.body.replaceChildren()

    // the document replaced while rendering: nothing is handed back
    const late = setup('A.docx')
    rendering.render.mockImplementationOnce(async () => {
      late.close()
      return new Uint8Array([1, 2, 3])
    })
    expect(await exportFile(late.ctx, 'pdf')).toBeNull()
  })
})

describe('Docs browser PDF export actions', () => {
  it('Docs browser PDF export renders preview pages in one pass and opens the preview first', async () => {
    const ui = setup('Mixed.docx')
    ui.preview.remove()
    // the preview is closed: the export opens it and waits for its sheets
    const deferred = exportPdf(ui.ctx)
    await vi.waitFor(() => expect(ui.pending.current).not.toBe(false))
    expect(ui.ctx.setShowPagePreview).toHaveBeenCalledWith(true)
    expect(rendering.render).not.toHaveBeenCalled()

    // 12 sheets: three Letter landscape, then nine A4 portrait
    const preview = document.body.appendChild(document.createElement('div'))
    preview.className = 'pagination-preview'
    for (let i = 0; i < 12; i++) {
      const sheet = preview.appendChild(document.createElement('div'))
      sheet.className = 'pv-page'
      sheet.style.width = i < 3 ? '1056px' : `${11906 / 15}px`
      sheet.style.height = i < 3 ? '816px' : `${16838 / 15}px`
    }
    const parked = ui.pending.current as PendingPdfExport
    ui.pending.current = false
    parked.resolve(await exportPdf(ui.ctx, parked.take))
    expect(await deferred).toBe(true)
    // one pass over every sheet, so each face is embedded once
    expect(rendering.render).toHaveBeenCalledOnce()
    expect(rendering.render.mock.calls[0]![0]).toHaveLength(12)
    expect(ui.exported.map((file) => file.name)).toEqual(['Mixed.pdf'])
    expect(ui.ctx.setStatus).toHaveBeenLastCalledWith(
      t('appExportedPdfMixed', { path: 'Mixed.pdf', n: 2 }),
    )

    // a print job holds every sheet: busy, without reopening or re-deferring
    for (const sheet of preview.children) sheet.classList.add('pv-print-skip')
    expect(await exportPdf(ui.ctx)).toBe(false)
    expect(ui.pending.current).toBe(false)
    expect(rendering.render).toHaveBeenCalledOnce()
    expect(ui.ctx.setStatus).toHaveBeenLastCalledWith(t('appExportingPdf'))
  })

  it('File › Export PDF closes the preview it opened once the export ends, and leaves one the user opened', async () => {
    const mountSheets = () => {
      const preview = document.body.appendChild(document.createElement('div'))
      preview.className = 'pagination-preview'
      const sheet = preview.appendChild(document.createElement('div'))
      sheet.className = 'pv-page'
      sheet.style.width = '816px'
      sheet.style.height = '1056px'
      return preview
    }
    const resume = async (ui: ReturnType<typeof setup>) => {
      await vi.waitFor(() => expect(ui.pending.current).not.toBe(false))
      const parked = ui.pending.current as PendingPdfExport
      ui.pending.current = false
      parked.resolve(await exportPdf(ui.ctx, parked.take))
    }

    // closed preview: the export opens it, and closes it again once the PDF is written
    const closed = setup('Closed.docx')
    closed.preview.remove()
    const fromMenu = exportPdf(closed.ctx)
    await vi.waitFor(() => expect(closed.pending.current).not.toBe(false))
    expect(closed.ctx.setShowPagePreview).toHaveBeenLastCalledWith(true)
    mountSheets()
    await resume(closed)
    expect(await fromMenu).toBe(true)
    expect(closed.exported.map((file) => file.name)).toEqual(['Closed.pdf'])
    expect(closed.ctx.setShowPagePreview).toHaveBeenLastCalledWith(false)
    document.body.replaceChildren()

    // a preview the user opened, its sheets still mounting: it stays open
    const open = setup('Open.docx')
    for (const sheet of [...open.preview.children]) sheet.remove()
    const fromOpen = exportPdf(open.ctx)
    await vi.waitFor(() => expect(open.pending.current).not.toBe(false))
    const sheet = open.preview.appendChild(document.createElement('div'))
    sheet.className = 'pv-page'
    sheet.style.width = '816px'
    sheet.style.height = '1056px'
    await resume(open)
    expect(await fromOpen).toBe(true)
    expect(open.ctx.setShowPagePreview).not.toHaveBeenCalledWith(false)
  })
})
