// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { auditTemplate } from '../tools/audit-core.mjs'

const fonts = new Map([
  ['Inter', { w: [400, 700], s: new Set(['latin', 'latin-ext', 'vietnamese']), i: true }],
  // a variable family: its faces cover every weight from 100 to 900
  ['Archivo', { w: [100, 400, 900], r: [[100, 900]], s: new Set(['latin']), i: true }],
  ['Playfair Display', { w: [400, 700], s: new Set(['latin']), i: true }],
  ['Cairo', { w: [400, 700], s: new Set(['arabic', 'latin']), i: false }],
  ['Hind Siliguri', { w: [400, 700], s: new Set(['bengali', 'latin']), i: false }],
  ['Noto Sans JP', { w: [400, 700], s: new Set(['japanese', 'latin']), i: false }],
  ['Noto Sans TC', { w: [400, 700], s: new Set(['chinese-traditional', 'latin']), i: false }],
  ['Noto Color Emoji', { w: [400], s: new Set(['emoji']), i: false }],
])
const text = (over: Record<string, unknown>) => ({
  id: 't',
  type: 'text',
  text: 'Hi',
  fontFamily: 'Inter',
  fontWeight: 400,
  letterSpacing: 0,
  ...over,
})
const image = (src: string) => ({ id: 'i', type: 'image', src })
const tpl = (els: unknown[], over: Record<string, unknown> = {}) => ({
  id: 'poster-x-g2262',
  name: 'X',
  category: 'poster',
  i18n: { zh: { name: '测试', tags: ['一'] } },
  pages: [{ id: 'p', elements: [image('asset:x.webp'), ...els] }],
  ...over,
})
const rules = (t: unknown, names = new Map<string, string[]>()) =>
  auditTemplate(t, { fonts, names }).map((w: { rule: string }) => w.rule)

describe('audit rules', () => {
  it('a clean template has no warnings', () => {
    expect(rules(tpl([text({})]))).toEqual([])
  })
  it('font-weight: flags weights the font neither ships nor covers with a variable axis', () => {
    expect(rules(tpl([text({ fontWeight: 900 })]))).toContain('font-weight')
    expect(rules(tpl([text({ fontWeight: 700 })]))).not.toContain('font-weight')
    expect(rules(tpl([text({ fontFamily: 'Archivo', fontWeight: 180 })]))).not.toContain(
      'font-weight',
    )
    expect(rules(tpl([text({ fontFamily: 'Archivo', fontWeight: 900 })]))).not.toContain(
      'font-weight',
    )
    expect(rules(tpl([text({ fontFamily: 'Archivo', fontWeight: 950 })]))).toContain('font-weight')
  })
  it('vietnamese: flags VN text in a font without the subset, not French accents', () => {
    expect(rules(tpl([text({ text: 'Phở bò', fontFamily: 'Playfair Display' })]))).toContain(
      'vietnamese',
    )
    expect(rules(tpl([text({ text: 'Phở bò' })]))).not.toContain('vietnamese')
    expect(rules(tpl([text({ text: 'Fête côtière', fontFamily: 'Playfair Display' })]))).toEqual([])
    // ă (Romanian) and đ (Croatian) are latin-ext letters, not Vietnamese ones
    expect(rules(tpl([text({ text: 'Sâmbătă', fontFamily: 'Playfair Display' })]))).toEqual([
      'latin-ext',
    ])
    expect(rules(tpl([text({ text: 'Đakovo', fontFamily: 'Playfair Display' })]))).toEqual([
      'latin-ext',
    ])
  })
  it('latin-ext: a font with the vietnamese subset covers ă and đ', () => {
    const vnOnly = new Map([
      ...fonts,
      ['GFS Didot', { w: [400], s: new Set(['latin', 'vietnamese']), i: false }],
    ])
    const vn = (t: string) =>
      auditTemplate(tpl([text({ text: t, fontFamily: 'GFS Didot' })]), {
        fonts: vnOnly,
        names: new Map(),
      }).map((w: { rule: string }) => w.rule)
    expect(vn('Một tuyến đường, hai cách')).not.toContain('latin-ext')
    expect(vn('Łódź')).toContain('latin-ext')
  })
  it('latin-ext: flags Turkish/Polish/Czech letters in a latin-only font', () => {
    expect(rules(tpl([text({ text: 'Łódź', fontFamily: 'Playfair Display' })]))).toContain(
      'latin-ext',
    )
    expect(rules(tpl([text({ text: 'Łódź' })]))).not.toContain('latin-ext')
  })
  it('bengali / tamil: flags scripts the font lacks', () => {
    expect(rules(tpl([text({ text: 'বাংলা' })]))).toContain('bengali')
    expect(rules(tpl([text({ text: 'বাংলা', fontFamily: 'Hind Siliguri' })]))).not.toContain(
      'bengali',
    )
    expect(rules(tpl([text({ text: 'தமிழ்' })]))).toContain('tamil')
  })
  it('zh-simplified: flags traditional-only characters in i18n.zh', () => {
    expect(rules(tpl([text({})], { i18n: { zh: { name: '臺灣書展', tags: ['一'] } } }))).toContain(
      'zh-simplified',
    )
    expect(
      rules(tpl([text({})], { i18n: { zh: { name: '台湾书展', tags: ['一'] } } })),
    ).not.toContain('zh-simplified')
  })
  it('arabic-spacing: flags tracking on Arabic', () => {
    expect(
      rules(tpl([text({ text: 'مرحبا', fontFamily: 'Cairo', letterSpacing: 0.1 })])),
    ).toContain('arabic-spacing')
    expect(rules(tpl([text({ text: 'مرحبا', fontFamily: 'Cairo' })]))).not.toContain(
      'arabic-spacing',
    )
  })
  it('nakaguro: flags ・ outside Japanese fonts', () => {
    expect(rules(tpl([text({ text: 'A・B' })]))).toContain('nakaguro')
    expect(rules(tpl([text({ text: 'A・B', fontFamily: 'Noto Sans TC' })]))).toContain('nakaguro')
    expect(rules(tpl([text({ text: 'ア・イ', fontFamily: 'Noto Sans JP' })]))).not.toContain(
      'nakaguro',
    )
  })
  it('dingbats: flags dingbats/emoji in non-emoji fonts', () => {
    expect(rules(tpl([text({ text: '✂ cut' })]))).toContain('dingbats')
    expect(rules(tpl([text({ text: '🌊' })]))).toContain('dingbats')
    expect(rules(tpl([text({ text: '🌊', fontFamily: 'Noto Color Emoji' })]))).not.toContain(
      'dingbats',
    )
    expect(rules(tpl([text({ text: '© 2026' })]))).not.toContain('dingbats')
  })
  it('deck-pages: presentations need 4–11 pages, a deck for the phone up to 10', () => {
    const pages = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `p${i}`, elements: [image('asset:x.webp')] }))
    expect(rules(tpl([], { category: 'presentation', pages: pages(3) }))).toContain('deck-pages')
    expect(rules(tpl([], { category: 'presentation', pages: pages(12) }))).toContain('deck-pages')
    expect(rules(tpl([], { category: 'presentation', pages: pages(11) }))).not.toContain(
      'deck-pages',
    )
    const phone = { category: 'presentation', width: 1080, height: 1920 }
    expect(rules(tpl([], { ...phone, pages: pages(10) }))).not.toContain('deck-pages')
    expect(rules(tpl([], { ...phone, pages: pages(11) }))).toContain('deck-pages')
    expect(rules(tpl([], { category: 'presentation', pages: pages(6) }))).not.toContain(
      'deck-pages',
    )
  })
  it('duplicate-name: flags an English name another template already uses', () => {
    const names = new Map([['harbour lights', ['poster-a-g1', 'poster-x-g2262']]])
    expect(rules(tpl([text({})], { name: 'Harbour Lights' }), names)).toContain('duplicate-name')
    expect(rules(tpl([text({})], { name: 'Harbour Lights' }), new Map())).not.toContain(
      'duplicate-name',
    )
  })
  it('no-artwork: new templates must use at least one image', () => {
    const bare = { ...tpl([]), pages: [{ id: 'p', elements: [text({})] }] }
    expect(rules(bare)).toContain('no-artwork')
    expect(rules({ ...bare, id: 'poster-x-g2100' })).not.toContain('no-artwork')
  })
  describe('websites and apps', () => {
    const site = (pages: Record<string, unknown>[], over: Record<string, unknown> = {}) =>
      tpl([], { category: 'website', width: 1440, height: 900, pages, ...over })
    const pg = (id: string, over: Record<string, unknown> = {}) => ({
      id,
      name: id,
      height: 3000,
      elements: [image('asset:x.webp')],
      ...over,
    })
    const nav = (to: string) => ({ ...text({ id: `nav-${to}` }), link: { page: to } })

    it('site-links: a multi-page site needs links from its home page', () => {
      expect(rules(site([pg('home'), pg('about')]))).toContain('site-links')
      const linked = site([
        pg('home', { elements: [image('asset:x.webp'), nav('about')] }),
        pg('about'),
      ])
      expect(rules(linked)).not.toContain('site-links')
    })
    it('page-names: multi-page sites and apps name every page', () => {
      const unnamed = site([
        pg('home', { elements: [image('asset:x.webp'), nav('b')] }),
        pg('b', { name: undefined }),
      ])
      expect(rules(unnamed)).toContain('page-names')
      const app = tpl([], {
        category: 'mobile-app',
        width: 390,
        height: 844,
        pages: [pg('a', { height: undefined }), pg('b', { name: undefined, height: undefined })],
      })
      expect(rules(app)).toContain('page-names')
    })
    it('web-type: flags website body over 22 px and UI over 18 px, not display type', () => {
      const sized = (
        role: string,
        fontSize: number,
        t = 'A paragraph of running text that wraps',
      ) => text({ id: `${role}-${fontSize}`, role, fontSize, text: t })
      const page = (...els: unknown[]) =>
        site([pg('home', { elements: [image('asset:x.webp'), nav('home'), ...els] })])
      const webType = (t: unknown) =>
        auditTemplate(t, { fonts, names: new Map() }).filter(
          (w: { rule: string }) => w.rule === 'web-type',
        )
      expect(webType(page(sized('body', 18), sized('body', 22), sized('nav', 16)))).toEqual([])
      const big = webType(page(sized('body', 26), sized('body', 18), sized('nav', 24)))
      expect(big.map((w: { detail: string }) => w.detail)).toEqual([
        expect.stringMatching(/^1 body text over 22 px \(largest 26\)/),
        expect.stringMatching(/^1 UI text over 18 px \(largest 24\)/),
      ])
      // a short line far above its role's usual size is display type
      expect(
        webType(page(sized('body', 18), sized('body', 18), sized('body', 48, 'Begin here'))),
      ).toEqual([])
      expect(
        webType(page(sized('label', 14), sized('label', 14), sized('label', 60, '01'))),
      ).toEqual([])
      // other categories have their own scales
      const poster = tpl([sized('body', 40)])
      expect(rules(poster)).not.toContain('web-type')
    })
    it('site-format: websites are 1440 wide with long pages', () => {
      const short = site([pg('home', { height: 900 })])
      expect(rules(short)).toContain('site-format')
      expect(rules(site([pg('home')], { width: 1920 }))).toContain('site-format')
      expect(rules(site([pg('home')]))).not.toContain('site-format')
    })
  })
})
