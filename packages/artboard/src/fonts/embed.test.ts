// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Fonts in the HTML and SVG exports (docs/spec/fonts.md, Exports).
import { HOSTED, familyFaces, inRange, resetDeviceFonts } from '@gladoffice/fonts'
import { characterMap } from '@gladoffice/fonts/sfnt'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fontData,
  localFontAccess,
  repoFont,
  serveOwnOrigin,
  withFsType,
} from '../../../fonts/tests/helpers'
import { buildHtmlFiles, exportHtmlFiles } from '../export/html/bundle'
import { pageToSvg } from '../export/svg'
import { createDocument, createPage, createText } from '../utils/factory'
import { styleRange } from '../text/runs'
import { collectFonts, usage } from './embed'

const carlito = repoFont('Carlito-Regular.ttf')

// the fly-through runtime's own file is built by the app; here it is a stub
vi.mock('../fly-through/site/asset', () => ({ flyThroughScript: async () => 'export {}' }))

beforeEach(() => {
  serveOwnOrigin()
  resetDeviceFonts()
})
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'queryLocalFonts')
  Reflect.deleteProperty(navigator, 'permissions')
})

function design(...texts: [string, string][]) {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = texts.map(([fontFamily, text], i) =>
    createText({ text, fontFamily, y: i * 100 }),
  )
  return doc
}

// WOFF2 decoding and the subsetter's wasm take seconds when the suite runs in parallel
describe('font embedding', { timeout: 30_000 }, () => {
  it('fonts of every run are embedded', () => {
    const page = createPage()
    const el = createText({ text: 'Hello world', fontFamily: 'Inter', fontWeight: 400 })
    styleRange(el, 6, 11, { fontFamily: 'Lora', fontWeight: 700 })
    page.elements.push(el, createText({ text: 'plain', fontFamily: 'Anton', fontWeight: 400 }))
    const used = usage([page])
    expect([...used.keys()].sort()).toEqual(['Anton', 'Inter', 'Lora'])
    expect([...used.get('Lora')!.weights]).toEqual([700])
    expect(String.fromCodePoint(...used.get('Lora')!.chars)).toBe('world')
    expect([...used.get('Inter')!.weights]).toEqual([400])
    expect(String.fromCodePoint(...used.get('Inter')!.chars)).toBe('Helo ')
  })

  it('HTML and SVG exports embed a granted device font whose license allows it', async () => {
    localFontAccess([
      fontData('Device Sans', 'Regular', 'CarlitoGO', carlito),
      fontData('Locked Sans', 'Regular', 'CarlitoGO', withFsType(carlito, 0x0002)),
    ])
    const doc = design(['Device Sans', 'Hello'], ['Locked Sans', 'Hi'], ['sans-serif', 'x'])
    const embedded = await collectFonts(doc.pages, 'characters')
    // the restricted face stays out and is named; a generic family never is
    expect(embedded.missing).toEqual(['Locked Sans'])
    expect(embedded.fonts.map((f) => [f.family, f.path, f.mime])).toEqual([
      ['Device Sans', 'device/device-sans-400.ttf', 'font/ttf'],
    ])
    // a subset of the face for the text drawn, never the whole file
    const [font] = embedded.fonts
    expect([...font!.bytes.subarray(0, 4)]).toEqual([0, 1, 0, 0])
    expect(font!.bytes.length).toBeLessThan(carlito.length / 4)

    const files = buildHtmlFiles(doc, 'design', embedded)
    const css = files.get('fonts/fonts.css') as string
    expect(css).toContain('font-family:"Device Sans"')
    expect(css).toContain('src:url("device/device-sans-400.ttf") format("truetype")')
    expect(css).not.toContain('Locked Sans')
    expect(files.get('fonts/device/device-sans-400.ttf')).toEqual(font!.bytes)
    expect(files.get('README.md')).toMatch(/Locked Sans.*not in this export/)

    const svg = pageToSvg(doc, 0, { fonts: embedded.fonts })
    expect(svg).toContain('src:url("data:font/ttf;base64,')
    expect(svg).toContain('format("truetype")')
  })

  it('collectFonts carries whole faces, used slices or used characters', async () => {
    localFontAccess([fontData('Device Sans', 'Regular', 'CarlitoGO', carlito)])
    const latin = 'GladOffice'
    const chinese = '你好，世界。文档字体嵌入'
    const doc = design(['Outfit', latin], ['Noto Sans SC', chinese], ['Device Sans', 'Hi'])
    const [font, slices, glyphs] = await Promise.all(
      (['font', 'slices', 'characters'] as const).map((scope) => collectFonts(doc.pages, scope)),
    )
    for (const out of [font, slices, glyphs]) expect(out.missing).toEqual([])
    const of = (out: typeof font, family: string) => out.fonts.filter((f) => f.family === family)
    const total = (fonts: { bytes: Uint8Array }[]) => fonts.reduce((n, f) => n + f.bytes.length, 0)
    for (const [family, text] of [
      ['Outfit', latin],
      ['Noto Sans SC', chinese],
    ] as const) {
      const touched = of(slices, family)
      // Used slices: the WOFF2 files whose unicode-range covers the text
      expect(touched.every((f) => f.mime === 'font/woff2')).toBe(true)
      for (const f of touched)
        expect([...text].some((c) => !f.range || inRange(f.range)(c.codePointAt(0)!))).toBe(true)
      // Whole font: every slice of the face
      const all = (await familyFaces(family))!.faces.filter((f) => !f.italic)
      expect(
        of(font, family)
          .map((f) => f.path)
          .sort(),
      ).toEqual(all.map((f) => `${HOSTED[family]!.slug}/${f.file}`).sort())
      // Used characters: the same slices, cut to the characters each draws, as TrueType
      const cut = of(glyphs, family)
      expect(cut.map((f) => f.range)).toEqual(touched.map((f) => f.range))
      expect(cut.every((f) => f.mime === 'font/ttf' && f.path.endsWith('.ttf'))).toBe(true)
      const drawn = new Set<number>()
      for (const f of cut) for (const code of characterMap(f.bytes).keys()) drawn.add(code)
      for (const c of `${text} `) expect(drawn.has(c.codePointAt(0)!), c).toBe(true)
      expect(drawn.size).toBeLessThanOrEqual(new Set(`${text} `).size + cut.length)
      expect(total(cut)).toBeLessThan(total(touched))
      expect(total(touched)).toBeLessThanOrEqual(total(of(font, family)))
    }
    expect(of(font, 'Noto Sans SC').length).toBeGreaterThan(of(slices, 'Noto Sans SC').length)
    // a device font: the whole face under Whole font and Used slices, cut under Used characters
    const whole = characterMap(carlito).size
    expect(characterMap(of(font, 'Device Sans')[0]!.bytes).size).toBe(whole)
    expect(characterMap(of(slices, 'Device Sans')[0]!.bytes).size).toBe(whole)
    expect([...characterMap(of(glyphs, 'Device Sans')[0]!.bytes).keys()].sort()).toEqual(
      [...'Hi '].map((c) => c.codePointAt(0)!).sort(),
    )
  }, 120_000)

  it("an export without a font's bytes names the font in its notice", async () => {
    // installed, but the user has not granted Local Font Access: no bytes, no prompt
    const query = localFontAccess(
      [fontData('Device Sans', 'Regular', 'CarlitoGO', carlito)],
      'prompt',
    )
    const embedded = await collectFonts(design(['Device Sans', 'Hello'], ['Inter', 'Hi']).pages)
    expect(embedded.missing).toEqual(['Device Sans'])
    expect(embedded.fonts.every((f) => f.family === 'Inter' && f.mime === 'font/woff2')).toBe(true)
    expect(embedded.fonts.length).toBeGreaterThan(0)
    expect(query).not.toHaveBeenCalled()
  })

  it('a decoration in a font no page text uses gets its @font-face in the website export', async () => {
    localFontAccess([fontData('Device Sans', 'Regular', 'CarlitoGO', carlito)])
    const doc = design(['Inter', 'Hello'])
    doc.kind = 'site'
    const section = { ...createText({ text: 'Section' }), id: 'sec', role: 'section' as const }
    doc.pages[0]!.elements.push(section)
    const words = createText({ text: 'On the plane', fontFamily: 'Device Sans' })
    doc.pages[0]!.flyThrough = { kind: 'canvas', decorations: [{ element: words }] }
    const files = await exportHtmlFiles(doc, 'site')
    const css = files.get('fonts/fonts.css') as string
    expect(css).toContain('font-family:"Device Sans"')
    expect(css).toContain('font-family:"Inter"')
  })
})
