// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Script fallback in Design, Website & App and Slides (docs/spec/fonts.md, Script fallback).
import { loadFontkit } from '@gladoffice/pdf-text'
import { resetDeviceFonts } from '@gladoffice/fonts'
import { fontStack } from '@gladoffice/fonts/fallback'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serveOwnOrigin } from '../../../fonts/tests/helpers'
import { textCss } from '../components/canvas/bridge'
import { runCss } from '../text/dom'
import { pageToSvg } from '../export/svg'
import { createDocument, createText } from '../utils/factory'
import { collectFonts, usage } from './embed'
import { ensureDocumentFonts } from './loader'
import { pdfFonts } from './pdf-faces'

beforeEach(() => {
  serveOwnOrigin()
  resetDeviceFonts()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

function design(...texts: [string, string, number?][]) {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = texts.map(([fontFamily, text, fontWeight = 400], i) =>
    createText({ text, fontFamily, fontWeight, y: i * 100 }),
  )
  return doc
}

const declared = () =>
  [...document.querySelectorAll('style[data-gladoffice-fonts]')]
    .map((s) => s.textContent)
    .join('\n')

// WOFF2 decoding and the subsetter's wasm take seconds when the suite runs in parallel
describe('script fallback', { timeout: 30_000 }, () => {
  it('a run the element’s font cannot draw falls back to the hosted font for its script', () => {
    const el = createText({ text: '多哈滨海路١٤号', fontFamily: 'Noto Sans SC' })
    expect(textCss(el)).toContain(`font-family:${fontStack('Noto Sans SC')};`)
    expect(fontStack('Noto Sans SC')).toContain("'Noto Sans Arabic'")
    expect(runCss(el, { fontFamily: 'Lora' })).toBe(`font-family:${fontStack('Lora')}`)
    // a family that is not a GladOffice font keeps the system's fallback
    expect(textCss({ ...el, fontFamily: 'Calibri' })).toContain(
      "font-family:'Calibri', sans-serif;",
    )
    // compared as parsed: the export writes the stack's apostrophes as &#39; (escapeMarkup)
    const svg = new DOMParser().parseFromString(
      pageToSvg(design(['Noto Sans SC', '春 ١٤']), 0),
      'image/svg+xml',
    )
    expect(svg.querySelector('text')?.getAttribute('font-family')).toBe(fontStack('Noto Sans SC'))
  })

  it('the fallback is declared only for text that needs it', async () => {
    await ensureDocumentFonts(design(['Noto Sans SC', '春季集市 2026'], ['Calibri', 'دبي']))
    expect(declared()).toContain('font-family:"Noto Sans SC"')
    expect(declared()).not.toContain('font-family:"Noto Sans Arabic"')
    await ensureDocumentFonts(design(['Noto Sans SC', '多哈滨海路١٤号']))
    expect(declared()).toContain('font-family:"Noto Sans Arabic"')
    expect(declared()).not.toContain('font-family:"Noto Sans Thai"')
  })

  it('each character counts in the family that draws it', () => {
    const used = usage(design(['Noto Sans SC', '多哈١٤号', 700], ['Calibri', 'دبي']).pages)
    expect(String.fromCodePoint(...used.get('Noto Sans SC')!.chars)).toBe('多哈号')
    expect(String.fromCodePoint(...used.get('Noto Sans Arabic')!.chars)).toBe('١٤')
    expect([...used.get('Noto Sans Arabic')!.weights]).toEqual([700])
    expect(String.fromCodePoint(...used.get('Calibri')!.chars)).toBe('دبي')
  })

  it('an HTML export carries the fallback fonts’ files', async () => {
    const embedded = await collectFonts(design(['Noto Sans SC', 'ขาว（白色）']).pages)
    expect(embedded.missing).toEqual([])
    expect(embedded.fonts.some((f) => f.family === 'Noto Sans Thai')).toBe(true)
    expect(embedded.licenses.some((l) => l.path.startsWith('notosansthai/'))).toBe(true)
  })

  it('a PDF export embeds the fallback face for the characters it draws', async () => {
    const fonts = await pdfFonts(design(['Noto Sans SC', 'ขาว（白色）١٤', 700]).pages)
    expect(fonts.missing).toEqual([])
    const fontkit = await loadFontkit()
    const face = (url: string) => fontkit.create(fonts.bytes.get(url)!)
    const style = {
      fontFamily: fontStack('Noto Sans SC').replaceAll("'", '"'),
      fontWeight: '700',
      fontStyle: 'normal',
    } as CSSStyleDeclaration
    const sources = fonts.choose(style)
    const drawing = (char: string) =>
      face(sources.find((s) => face(s.url).hasGlyphForCodePoint(char.codePointAt(0)!))!.url)
    expect(drawing('白').postscriptName).toMatch(/NotoSansSC/)
    expect(drawing('ข').postscriptName).toMatch(/NotoSansThai/)
    expect(drawing('١').postscriptName).toMatch(/NotoSansArabic/)
    // at the run's weight
    expect(
      sources.find((s) => s.url.startsWith('gladoffice-sfnt:Noto%20Sans%20Thai/700/')),
    ).toMatchObject({ bold: true })
    // a stand-in keeps the baseline of the text's own font (docs/spec/fonts.md, Script fallback)
    expect(sources[0]!.fallback).toBeUndefined()
    expect(sources.filter((s) => /Thai|Arabic/.test(s.url)).every((s) => s.fallback)).toBe(true)
  })
})
