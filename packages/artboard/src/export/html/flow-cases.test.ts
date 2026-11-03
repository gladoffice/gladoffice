// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The flow export's edge cases: hostile ids, visibility, order and resets per breakpoint.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, AutoLayout, CanvasElement, Page } from '../../types'
import { setOverride } from '../../layout/breakpoints'
import { reorder } from '../../components/responsive/ops'
import { createDocument, createShape, createText, docFromTemplate } from '../../utils/factory'
import { clonePageWithNewIds } from '../../utils/resize'
import { buildHtmlFiles, exportHtmlFiles } from './bundle'
import { FLOW_CSS } from './flow'

const al = (more: Partial<AutoLayout> = {}): AutoLayout => ({
  direction: 'row',
  gap: 24,
  padding: { t: 10, r: 20, b: 10, l: 20 },
  align: 'start',
  justify: 'start',
  ...more,
})

function site(elements: CanvasElement[]): ArtboardDocument {
  const doc = createDocument({ name: 'Site', width: 1440, height: 900 })
  doc.kind = 'site'
  doc.pages[0]!.elements = elements
  doc.pages[0]!.autoLayout = al({ direction: 'column', gap: 0, padding: { t: 0, r: 0, b: 0, l: 0 } })
  return doc
}
const group = (id: string, children: CanvasElement[], more: object = {}): CanvasElement =>
  ({ id, type: 'group', x: 0, y: 0, width: 1440, height: 200, rotation: 0, opacity: 1, children, ...more }) as never
const page = (doc: ArtboardDocument) => buildHtmlFiles(doc, 'site').get('index.html') as string
/** the body of the page's own (last) media block that starts with `head` */
const block = (html: string, head: string): string => {
  const at = html.lastIndexOf(head)
  return at < 0 ? '' : html.slice(at, html.indexOf('\n}', at))
}
const PHONE = '@media (max-width:639.98px){'
const TABLET = '@media (max-width:1023.98px){'
const TABLET_ONLY = '@media (min-width:640px) and (max-width:1023.98px){'

describe('flow export, hostile ids', () => {
  it('an element id never closes the style block', () => {
    const id = 'x</style><script>globalThis.reviewExecuted=1</script><style>'
    const el = setOverride(createShape({ id }), 'phone', { hidden: true })
    const html = page(site([el]))
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    const scripts = Array.from(parsed.querySelectorAll('script')).map((s) => s.textContent ?? '')
    expect(scripts.some((s) => s.includes('reviewExecuted'))).toBe(false)
    // the rule still reaches the element
    const css = Array.from(parsed.querySelectorAll('style')).map((s) => s.textContent).join('\n')
    const sel = /\[data-el-id="x[^"]*"\]/.exec(css)?.[0]
    expect(sel).toBeTruthy()
    expect(parsed.querySelector(sel!)?.getAttribute('data-el-id')).toBe(id)
  }, 60_000)
})

describe('flow export, visibility', () => {
  it('a link hidden on a phone is not shown again by the tap-target rule', () => {
    // the tap target rule is weaker than any element's own rule
    expect(FLOW_CSS).toContain(':where(a.artboard-el,button.artboard-el,[data-href]){min-height:44px;display:flex!important')
  })

  it('a narrow link and a link on a run of text get a 44 px hit area on a phone, the layout unmoved', () => {
    const phone = FLOW_CSS.slice(FLOW_CSS.indexOf('@media (max-width:639.98px){'))
    // an out-of-flow pseudo-element at least 44 px each way, centred on the link, under its content
    expect(phone).toMatch(/\.artboard-text a\[href\]\):not\(\.gl-stretch,\.gl-thru\)::after\{content:"";position:absolute;inset:min\(0px,calc\(50% - 22.5px\)\);z-index:-1\}/)
    // the text around the links lets taps through to the hit areas, its links keep theirs
    expect(phone).toContain(':is(.artboard-text:has(a[href]),.artboard-text:has(a[href]) *){pointer-events:none}')
    expect(phone).toContain(':is(.artboard-text a[href],.artboard-text a[href] *){pointer-events:auto}')
  })

  it('an element hidden on desktop and shown on a phone is in the export', () => {
    const ghost = setOverride(createShape({ id: 'ghost', hidden: true }), 'phone', { hidden: false })
    const html = page(site([createShape({ id: 'a' }), ghost]))
    expect(html).toMatch(/<div[^>]*data-el-id="ghost"[^>]*display: ?none/)
    expect(block(html, PHONE)).toContain('[data-el-id="ghost"]{display:block!important')
  })
})

describe('flow export, order', () => {
  it('a reorder at a breakpoint exports every sibling’s place', () => {
    const doc = site([])
    const row = group('row', [createShape({ id: 'A' }), createShape({ id: 'B' }), createShape({ id: 'C' })], {
      autoLayout: al(),
    })
    doc.pages[0]!.elements = [row]
    doc.pages[0] = reorder(doc.pages[0]!, 'B', -1, 'phone')
    const phone = block(page(doc), PHONE)
    expect(phone).toContain('[data-el-id="B"]{order:0!important')
    expect(phone).toContain('[data-el-id="A"]{order:1!important')
    expect(phone).toContain('[data-el-id="C"]{order:2!important')
  })
})

describe('flow export, resets per breakpoint', () => {
  it('a menu collapsed on a tablet and open on a phone is open on a phone', () => {
    const link = (id: string) => ({ ...createText({ id, text: id, role: 'nav' }), link: { page: doc.pages[0]!.id } })
    const doc = site([])
    let nav = setOverride(group('nav', [link('Home'), link('About')], { autoLayout: al() }), 'tablet', { collapse: true })
    nav = setOverride(nav, 'phone', { collapse: false })
    doc.pages[0]!.elements = [nav]
    const html = page(doc)
    expect(block(html, TABLET_ONLY)).toContain('[data-el-id="nav"]>.al-in{display:none!important')
    expect(block(html, TABLET)).not.toContain('[data-el-id="nav"]>.al-in{display:none')
    expect(block(html, PHONE)).not.toContain('[data-el-id="nav"]>.al-in{display:none')
    expect(block(html, PHONE)).not.toContain('[data-el-id="nav"]>.al-menu{display:block')
  })
})

describe('the sticky call to action follows new ids', () => {
  const withCta = (): Page => {
    const p = { id: 'p1', background: '#fff', elements: [createShape({ id: 'cta' })] } as Page
    return setOverride(p, 'phone', { ctaBar: 'cta' })
  }
  it('from a template', () => {
    const doc = docFromTemplate({ id: 't', name: 'T', category: 'website', width: 1440, height: 900, pages: [withCta()] } as never)
    const p = doc.pages[0]!
    expect(p.responsive?.phone?.ctaBar).toBe(p.elements[0]!.id)
  })
  it('in a page copy', () => {
    const p = clonePageWithNewIds(withCta())
    expect(p.responsive?.phone?.ctaBar).toBe(p.elements[0]!.id)
  })
})

describe('the menu button speaks the document’s language', () => {
  it('in an ordinary auto-layout export', async () => {
    const doc = site([])
    const link = (id: string) => ({ ...createText({ id, text: '首页和关于我们的花园', role: 'nav' }), link: { page: doc.pages[0]!.id } })
    const nav = setOverride(group('nav', [link('Home'), link('About')], { autoLayout: al() }), 'tablet', { collapse: true })
    doc.pages[0]!.elements = [nav, createText({ text: '欢迎来到我们的花园，春天的花开得正好。' })]
    const files = await exportHtmlFiles(doc, 'site')
    expect(files.get('index.html') as string).toContain('aria-label="菜单"')
  })
  it('names the site’s navigation, not a restaurant’s menu (the Menu template category)', async () => {
    const doc = site([])
    const text = 'Willkommen in unserem Garten, die Blumen blühen gerade so schön im Frühling.'
    const link = (id: string) => ({ ...createText({ id, text, role: 'nav' }), link: { page: doc.pages[0]!.id } })
    const nav = setOverride(group('nav', [link('Home'), link('About')], { autoLayout: al() }), 'tablet', { collapse: true })
    doc.pages[0]!.elements = [nav, createText({ text })]
    const html = (await exportHtmlFiles(doc, 'site', { uiLang: 'de' })).get('index.html') as string
    expect(html).toMatch(/aria-label="[^"]+"/)
    expect(html).not.toContain('Speisekarte')
  })
})
