// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Fonts site: every hosted font file has one URL, under the
// font base: the font site, the build's own fonts/ folder, or the package's own files.
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fontFaceRule } from '../src/face-rule'
import { HOSTED, MATH_FAMILY } from '../src/hosted'
import { NEW_FONT_SITE, fontSite, newFontSlug, withFontSites } from '../src/sites.mjs'
import { fontFileUrl, fontsBase } from '../src/urls'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('font URLs', () => {
  it('fonts load from the font base URL', () => {
    // a deploy build: the font site
    vi.stubEnv('GLADOFFICE_FONTS_URL', 'https://font0.gladoffice.com/')
    expect(fontsBase()).toBe('https://font0.gladoffice.com/')
    expect(fontFileUrl('inter', 'faces.json')).toBe('https://font0.gladoffice.com/inter/faces.json')
    expect(fontFileUrl('mashanzheng', '0123456789abcdef.woff2')).toBe(
      'https://font0.gladoffice.com/mashanzheng/0123456789abcdef.woff2',
    )

    // a local build or the desktop app: the build's own fonts/ folder, beside the page
    vi.stubEnv('GLADOFFICE_FONTS_URL', 'fonts/')
    vi.stubGlobal('document', { baseURI: 'https://gladoffice.com/editor.html' })
    expect(fontFileUrl('inter', 'faces.json')).toBe('https://gladoffice.com/fonts/inter/faces.json')
    vi.stubGlobal('document', { baseURI: 'tauri://localhost/editor.html' })
    expect(fontFileUrl('inter', 'faces.json')).toBe('tauri://localhost/fonts/inter/faces.json')
    // a worker has no page: its chunk is in assets/, one folder below the build's root
    vi.stubGlobal('document', undefined)
    const chunk = new URL('../src/urls.ts', import.meta.url)
    expect(fontFileUrl('inter', 'faces.json')).toBe(
      new URL('../fonts/inter/faces.json', chunk).href,
    )
  })

  it("a family's slug gives its font site", () => {
    // docs/spec/architecture.md, Fonts site: font<N>- slugs are on site N, the rest on font0
    expect(NEW_FONT_SITE).toBe(1)
    expect(fontSite('inter')).toBe(0)
    expect(fontSite('font1-wenkaitc')).toBe(1)
    expect(fontSite('font12-a')).toBe(12)
    expect(fontSite('font01-a')).toBe(0)
    expect(fontSite('fontawesome')).toBe(0)
    // new families go to font1
    expect(newFontSlug('wenkaitc')).toBe('font1-wenkaitc')
    expect(newFontSlug('font1-wenkaitc')).toBe('font1-wenkaitc')
    vi.stubEnv(
      'GLADOFFICE_FONTS_URL',
      'https://font0.gladoffice.com/,https://font1.gladoffice.com/',
    )
    expect(fontFileUrl('inter', 'faces.json')).toBe('https://font0.gladoffice.com/inter/faces.json')
    expect(fontFileUrl('font1-wenkaitc', 'faces.json')).toBe(
      'https://font1.gladoffice.com/font1-wenkaitc/faces.json',
    )
    expect(fontsBase(1)).toBe('https://font1.gladoffice.com/')
    // a build's own fonts/ folder holds every site's families
    vi.stubEnv('GLADOFFICE_FONTS_URL', 'fonts/')
    vi.stubGlobal('document', { baseURI: 'https://gladoffice.com/editor.html' })
    expect(fontFileUrl('font1-wenkaitc', 'faces.json')).toBe(
      'https://gladoffice.com/fonts/font1-wenkaitc/faces.json',
    )
    // stylesheets and prompts written with a placeholder get each family's site
    const sites = ['https://font0.gladoffice.com/', 'https://font1.gladoffice.com/']
    expect(
      withFontSites('url("{FONTS}inter/a.woff2") {FONTS}font1-x/font.css', '{FONTS}', sites),
    ).toBe(
      'url("https://font0.gladoffice.com/inter/a.woff2") https://font1.gladoffice.com/font1-x/font.css',
    )
    expect(() => withFontSites('{FONTS}font2-x/font.css', '{FONTS}', sites)).toThrow(
      /font site 2, which GLADOFFICE_FONTS_URL does not list/,
    )
    // one base serves every family: a build's own fonts/ folder
    expect(withFontSites('{FONTS}font1-x/font.css', '{FONTS}', ['/styles/_font/'])).toBe(
      '/styles/_font/font1-x/font.css',
    )
  })

  // docs/spec/fonts.md, The math font
  it('the math font loads from the font base URL', () => {
    vi.stubEnv('GLADOFFICE_FONTS_URL', 'https://font0.gladoffice.com/')
    const info = HOSTED[MATH_FAMILY]!
    const face = {
      weight: [400, 400] as [number, number],
      file: '094191335def3f04.woff2',
      sha256: '',
    }
    const url = fontFileUrl(info.slug, face.file)
    expect(url).toBe('https://font0.gladoffice.com/stixtwomath/094191335def3f04.woff2')
    expect(fontFaceRule(MATH_FAMILY, face, [], url)).toBe(
      '@font-face{font-family:"STIX Two Math";font-style:normal;font-weight:400;font-display:swap;' +
        'src:url("https://font0.gladoffice.com/stixtwomath/094191335def3f04.woff2") format("woff2");}',
    )
    // without a font site: the build's own fonts/ folder
    vi.stubEnv('GLADOFFICE_FONTS_URL', 'fonts/')
    vi.stubGlobal('document', { baseURI: 'https://gladoffice.com/docs' })
    expect(fontFileUrl(info.slug, face.file)).toBe(
      'https://gladoffice.com/fonts/stixtwomath/094191335def3f04.woff2',
    )
  })

  it('dev servers and unit tests read the package files', () => {
    vi.stubEnv('GLADOFFICE_FONTS_URL', '')
    const url = fontFileUrl('inter', 'faces.json')
    expect(url).toMatch(/\/packages\/fonts\/hosted\/inter\/faces\.json$/)
    expect(existsSync(fileURLToPath(url))).toBe(true)
  })
})
