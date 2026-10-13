// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The faces of a Design or Slides PDF export (docs/spec/fonts.md, Exports).
import { loadFontkit } from '@gladoffice/pdf-text'
import { resetDeviceFonts } from '@gladoffice/fonts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fontData, localFontAccess, repoFont, serveOwnOrigin } from '../../../fonts/tests/helpers'
import { createPage, createText } from '../utils/factory'
import { pdfFonts } from './pdf-faces'

beforeEach(() => {
  serveOwnOrigin()
  resetDeviceFonts()
})
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'queryLocalFonts')
  Reflect.deleteProperty(navigator, 'permissions')
})

const style = (fontFamily: string, fontWeight = '400', fontStyle = 'normal') =>
  ({ fontFamily, fontWeight, fontStyle }) as CSSStyleDeclaration

// WOFF2 decoding and the subsetter's wasm take seconds when the suite runs in parallel
describe('PDF faces', { timeout: 30_000 }, () => {
  it('GladOffice and granted device fonts give subset faces; the CJK fallback is Noto', async () => {
    localFontAccess([
      fontData('Device Sans', 'Regular', 'CarlitoGO', repoFont('Carlito-Regular.ttf')),
    ])
    const page = createPage()
    page.elements.push(
      createText({ text: 'Hello', fontFamily: 'Lora' }),
      createText({ text: 'Bold', fontFamily: 'Lora', fontWeight: 700 }),
      createText({ text: 'Hi', fontFamily: 'Device Sans' }),
      createText({ text: 'Lost', fontFamily: 'Comic Nope' }),
      createText({ text: 'Cal', fontFamily: 'Calibri' }),
      createText({ text: '季度', fontFamily: 'Inter' }),
    )
    const fonts = await pdfFonts([page])
    // no bytes: its text stays in the page picture, and the notice names it
    expect(fonts.missing).toEqual(['Comic Nope'])
    expect(fonts.choose(style('"Comic Nope", sans-serif'))).toEqual([])

    const fontkit = await loadFontkit()
    const face = (url: string) => fontkit.create(fonts.bytes.get(url)!)
    const [lora] = fonts.choose(style('Lora, serif'))
    expect(lora).toMatchObject({ bold: false, italic: false })
    expect(face(lora!.url).postscriptName).toMatch(/Lora/)
    expect(face(lora!.url).hasGlyphForCodePoint('H'.codePointAt(0)!)).toBe(true)
    const [bold] = fonts.choose(style('Lora', '700'))
    expect(bold).toMatchObject({ bold: true })
    expect(bold!.url).not.toBe(lora!.url)
    // the faces are upright: italic text uses them, and the PDF slants it
    expect(fonts.choose(style('Lora', '400', 'italic'))[0]).toMatchObject({
      url: lora!.url,
      italic: false,
    })

    const [device] = fonts.choose(style('"Device Sans"'))
    expect(face(device!.url).postscriptName).toBe('CarlitoGO')

    // Calibri without device bytes: its metric-compatible face, from our origin
    const [calibri] = fonts.choose(style('Calibri'))
    expect(fonts.bytes.has(calibri!.url)).toBe(false)
    expect(calibri!.url).toMatch(/Carlito/)

    // CJK text in any face falls back to the GladOffice Noto CJK families
    const inter = fonts.choose(style('Inter'))
    const cjk = inter.find((s) => face(s.url).hasGlyphForCodePoint('季'.codePointAt(0)!))
    expect(face(cjk!.url).postscriptName).toMatch(/NotoSansSC/)
  })
})
