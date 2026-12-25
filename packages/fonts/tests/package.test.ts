// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/fonts.md, The package
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadFontkit } from '@gladoffice/pdf-text'
import { resetDeviceFonts } from '../src/device'
import { ensureFont, previewable } from '../src/loader'
import { sfntBytes } from '../src/sfnt-bytes'
import { forbidsEmbedding, postscriptName } from '../src/sfnt'
import { fontsBase } from '../src/urls'
import {
  collection,
  fontData,
  localFontAccess,
  repoFont,
  serveOwnOrigin,
  tables,
  weightClass,
  withFsType,
} from './helpers'

const carlito = repoFont('Carlito-Regular.ttf')
const carlitoBold = repoFont('Carlito-Bold.ttf')

let requested: string[]
beforeEach(() => {
  requested = serveOwnOrigin()
  resetDeviceFonts()
})
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'queryLocalFonts')
  Reflect.deleteProperty(navigator, 'permissions')
  Reflect.deleteProperty(document, 'fonts')
})

const okFaces = async (result: ReturnType<typeof sfntBytes>) => {
  const r = await result
  if (!r.ok) throw new Error(`no bytes: ${r.reason}`)
  return r.faces
}

describe('the package', () => {
  it('a font file whose server never answers is unavailable, not waited for', async () => {
    const serve = globalThis.fetch
    // as a browser's fetch: it ends only when it is aborted
    vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
      url.endsWith('.woff2')
        ? new Promise((_, reject) =>
            init.signal!.addEventListener('abort', () => reject(init.signal!.reason)),
          )
        : serve(url),
    )
    vi.useFakeTimers()
    try {
      const result = sfntBytes('Pacifico', 400, 'late')
      await vi.waitFor(() => expect(requested).toHaveLength(1))
      await vi.advanceTimersByTimeAsync(20_000)
      expect(await result).toEqual({ ok: false, reason: 'unavailable' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('Simplified Chinese sample text loads only matching slices and exports glyph-complete subsets', async () => {
    const fontkit = await loadFontkit()
    const cases: [string, number[], string, string][] = [
      ['GladOffice WenKai GB', [400, 500], '春日山水 ABC かな 한글 體國 ꓐꓲ', 'GladOfficeWenKaiGB-'],
      ['GladOffice Joy Sans', [400], '春日山水 ABC かな', 'GladOfficeJoySans-'],
      ['Zhuque Fangsong', [400], '春日山水 ABC かな', 'ZhuqueFangsong-'],
      ['Resource Han Rounded CN', [400, 700], '春日山水 ABC かな 體國', 'Resource-Han-Rounded-CN-'],
      [
        'Fusion Pixel 12px',
        [400],
        '春日山水 ABC かな 한글 體國',
        'Fusion-Pixel-12px-Prop-zh-Hans-',
      ],
    ]
    for (const [family, weights, text, name] of cases) {
      expect(previewable(family)).toBe(true)
      for (const weight of weights) {
        const start = requested.length
        const faces = await okFaces(sfntBytes(family, weight, text))
        expect(new Set(faces.flatMap((face) => [...face.text]))).toEqual(new Set(text))
        const downloads = requested.slice(start).filter((url) => url.includes('.woff2'))
        expect(downloads.length).toBe(faces.length)
        expect(downloads.length).toBeGreaterThan(1)
        expect(downloads.length).toBeLessThan(15)
        for (const face of faces) {
          const font = fontkit.create(face.bytes)
          expect(font.postscriptName).toMatch(new RegExp(`^${name}`))
          expect(weightClass(face.bytes)).toBe(weight)
          expect(font.numGlyphs).toBeLessThan(80)
          expect(font.layout(face.text).glyphs.every((glyph) => glyph.id !== 0)).toBe(true)
          for (const ch of face.text)
            expect(font.hasGlyphForCodePoint(ch.codePointAt(0)!)).toBe(true)
          for (const ch of face.text.replace(/\s/g, ''))
            expect(
              font.glyphForCodePoint(ch.codePointAt(0)!).path.toSVG().length,
              ch,
            ).toBeGreaterThan(0)
        }
      }
    }
  }, 60_000)

  it('Xiaolai sample text loads only matching slices and exports glyph-complete subsets', async () => {
    const fontkit = await loadFontkit()
    for (const family of ['Xiaolai SC', 'Xiaolai Mono SC']) {
      const start = requested.length
      const text = '春日小赖 ABC かなカナ 한글 㐀𠀋'
      const faces = await okFaces(sfntBytes(family, 400, text))
      expect(new Set(faces.flatMap((face) => [...face.text]))).toEqual(new Set(text))
      const downloads = requested.slice(start).filter((url) => url.includes('.woff2'))
      expect(downloads.length).toBe(faces.length)
      expect(downloads.length).toBeGreaterThan(1)
      expect(downloads.length).toBeLessThan(15)
      for (const face of faces) {
        const font = fontkit.create(face.bytes)
        expect(font.numGlyphs).toBeLessThan(80)
        expect(font.layout(face.text).glyphs.every((glyph) => glyph.id !== 0)).toBe(true)
        for (const ch of face.text) expect(font.hasGlyphForCodePoint(ch.codePointAt(0)!)).toBe(true)
        for (const ch of face.text.replace(/\s/g, ''))
          expect(
            font.glyphForCodePoint(ch.codePointAt(0)!).path.toSVG().length,
            ch,
          ).toBeGreaterThan(0)
      }
    }
  }, 60_000)

  it('static CJK slices remain previewable and produce glyph-complete export subsets', async () => {
    const fontkit = await loadFontkit()
    for (const family of [
      'Ma Shan Zheng',
      'ZCOOL QingKe HuangYou',
      'LXGW WenKai TC',
      'Cactus Classical Serif',
    ]) {
      expect(previewable(family), family).toBe(true)
      const text = '春日山水 ABC'
      const faces = await okFaces(sfntBytes(family, 400, text))
      expect(faces.length, family).toBeGreaterThan(1)
      expect(new Set(faces.flatMap((face) => [...face.text]))).toEqual(new Set(text))
      for (const face of faces) {
        const font = fontkit.create(face.bytes)
        for (const char of face.text)
          expect(font.hasGlyphForCodePoint(char.codePointAt(0)!)).toBe(true)
        expect(font.layout(face.text).glyphs.every((glyph) => glyph.id !== 0)).toBe(true)
      }
    }
  }, 60_000) // Cold import of the full font URL table and the subsetter on a shared machine.

  it('GladOffice fonts load only the faces and shards the text needs, from our own domain', async () => {
    const load = vi.fn(async () => [])
    Object.defineProperty(document, 'fonts', { value: { load }, configurable: true })
    await ensureFont('Inter', 700, 'Привет')
    // the browser fetches a file only when text in its unicode-range is drawn: the wait is
    // for this text at this weight, and every file is declared with its range
    expect(load).toHaveBeenCalledWith('700 16px "Inter"', 'Привет')
    const css = document.querySelector('style[data-gladoffice-fonts]')!.textContent!
    const rules = css.match(/@font-face\{[^}]*\}/g)!
    // upright and italic faces (fonts.md, Italics and variable axes)
    expect(rules.length).toBe(10)
    expect(rules.filter((rule) => rule.includes('font-style:italic')).length).toBe(5)
    for (const rule of rules) {
      expect(rule).toContain('font-family:"Inter"')
      expect(rule).toMatch(/unicode-range:U\+/)
      const src = /src:url\("([^"]+)"\)/.exec(rule)![1]
      // the font base: here the package's own files, in a build the font site or fonts/
      expect(src.startsWith(fontsBase())).toBe(true)
      expect(src).not.toMatch(/^blob:/)
    }
    // only the face list was fetched: no font file before text needs it
    expect(requested.every((url) => url.includes('/hosted/inter/faces.json'))).toBe(true)
  })

  it('families asked for together are declared in one stylesheet, their face lists arriving frames apart', async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f))
    const serve = globalThis.fetch
    let release!: () => void
    const late = new Promise<void>((done) => (release = done))
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      if (String(input).includes('/manrope/')) await late
      return serve(input)
    })
    const sheets = () => document.querySelectorAll('style[data-gladoffice-fonts]')
    const before = sheets().length
    const frame = async () => {
      await new Promise((done) => setTimeout(done, 0))
      frames.splice(0).forEach((f) => f(0))
    }
    const both = Promise.all([ensureFont('Karla'), ensureFont('Manrope')])
    // Karla's list is in; its stylesheet waits for Manrope's
    await frame()
    await frame()
    expect(sheets().length).toBe(before)
    release()
    for (let i = 0; i < 3; i++) await frame()
    await both
    expect(sheets().length).toBe(before + 1)
    const css = sheets()[before]!.textContent!
    expect(css).toContain('font-family:"Karla"')
    expect(css).toContain('font-family:"Manrope"')
  })

  it('a WOFF2 GladOffice font becomes subset TrueType bytes at the requested weight', async () => {
    const fontkit = await loadFontkit()
    const [bold] = await okFaces(sfntBytes('Inter', 700, 'Hello'))
    const [regular] = await okFaces(sfntBytes('Inter', 400, 'Hello'))
    for (const face of [bold, regular]) {
      expect([...face.bytes.subarray(0, 4)]).toEqual([0, 1, 0, 0])
      // a static instance: no variation tables left
      expect(tables(face.bytes).has('fvar')).toBe(false)
      expect(tables(face.bytes).has('gvar')).toBe(false)
      expect(face.text).toBe('Helo')
    }
    expect(weightClass(bold.bytes)).toBe(700)
    expect(weightClass(regular.bytes)).toBe(400)
    const b = fontkit.create(bold.bytes)
    const r = fontkit.create(regular.bytes)
    expect(b.hasGlyphForCodePoint(72)).toBe(true) // H
    expect(b.hasGlyphForCodePoint(90)).toBe(false) // Z: cut away
    expect(b.hasGlyphForCodePoint(32)).toBe(true) // Blank glyph for PDF cluster mappings.
    expect(b.numGlyphs).toBeLessThan(20)
    expect(b.glyphForCodePoint(72).advanceWidth).toBeGreaterThan(
      r.glyphForCodePoint(72).advanceWidth,
    )
    // text across unicode-range files gives one subset per file
    const faces = await okFaces(sfntBytes('Inter', 400, 'Hi Привет'))
    expect(faces.map((f) => f.text).sort()).toEqual(['Hi ', 'Привет'].sort())
    for (const face of faces) expect(fontkit.create(face.bytes).hasGlyphForCodePoint(32)).toBe(true)
  })

  it('a device font inside a collection is read by its own face', async () => {
    const ttc = collection([carlito, carlitoBold])
    localFontAccess([
      fontData('Device Sans', 'Regular', 'CarlitoGO', ttc),
      fontData('Device Sans', 'Bold', 'CarlitoGO-Bold', ttc),
    ])
    const [bold] = await okFaces(sfntBytes('Device Sans', 700, 'Hi'))
    const [regular] = await okFaces(sfntBytes('Device Sans', 400, 'Hi'))
    expect(postscriptName(bold.bytes)).toBe('CarlitoGO-Bold')
    expect(weightClass(bold.bytes)).toBe(700)
    expect(postscriptName(regular.bytes)).toBe('CarlitoGO')
    expect(weightClass(regular.bytes)).toBe(400)
    // a subset, never the whole collection
    expect(bold.bytes.length).toBeLessThan(carlitoBold.length / 4)
  })

  it('a font whose license forbids embedding is not embedded and the reason is shown', async () => {
    localFontAccess([
      fontData('Restricted Sans', 'Regular', 'CarlitoGO', withFsType(carlito, 0x0002)),
    ])
    await expect(sfntBytes('Restricted Sans', 400, 'Hi')).resolves.toEqual({
      ok: false,
      reason: 'restricted-license',
    })
    // Restricted License, and Bitmap embedding only, forbid it; Preview & Print and
    // Editable allow it, also when an old font sets them beside the Restricted bit
    expect(forbidsEmbedding(withFsType(carlito, 0x0002))).toBe(true)
    expect(forbidsEmbedding(withFsType(carlito, 0x0200))).toBe(true)
    expect(forbidsEmbedding(withFsType(carlito, 0x0004))).toBe(false)
    expect(forbidsEmbedding(withFsType(carlito, 0x0008))).toBe(false)
    expect(forbidsEmbedding(withFsType(carlito, 0x0006))).toBe(false)
    expect(forbidsEmbedding(withFsType(carlito, 0x0000))).toBe(false)
  })

  it('a device font is read only after the user granted access', async () => {
    const query = localFontAccess(
      [fontData('Device Sans', 'Regular', 'CarlitoGO', carlito)],
      'prompt',
    )
    await expect(sfntBytes('Device Sans', 400, 'Hi')).resolves.toEqual({
      ok: false,
      reason: 'unavailable',
    })
    expect(query).not.toHaveBeenCalled()
  })
})
