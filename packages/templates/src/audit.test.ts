import { describe, expect, it } from 'vitest'
import { auditTemplate } from '../tools/audit-core.mjs'

const fonts = new Map([
  ['Inter', { w: [400, 700], s: new Set(['latin', 'latin-ext', 'vietnamese']), i: true }],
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
  it('font-weight: flags weights the font does not ship, or outside 300–800', () => {
    expect(rules(tpl([text({ fontWeight: 900 })]))).toContain('font-weight')
    expect(rules(tpl([text({ fontWeight: 700 })]))).not.toContain('font-weight')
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
  it('deck-pages: presentations need 4–8 pages', () => {
    const pages = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `p${i}`, elements: [image('asset:x.webp')] }))
    expect(rules(tpl([], { category: 'presentation', pages: pages(3) }))).toContain('deck-pages')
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
})
