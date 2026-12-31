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
  doc.pages[0]!.autoLayout = al({
    direction: 'column',
    gap: 0,
    padding: { t: 0, r: 0, b: 0, l: 0 },
  })
  return doc
}
const group = (id: string, children: CanvasElement[], more: object = {}): CanvasElement =>
  ({
    id,
    type: 'group',
    x: 0,
    y: 0,
    width: 1440,
    height: 200,
    rotation: 0,
    opacity: 1,
    children,
    ...more,
  }) as never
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
    const css = Array.from(parsed.querySelectorAll('style'))
      .map((s) => s.textContent)
      .join('\n')
    const sel = /\[data-el-id="x[^"]*"\]/.exec(css)?.[0]
    expect(sel).toBeTruthy()
    expect(parsed.querySelector(sel!)?.getAttribute('data-el-id')).toBe(id)
  }, 60_000)
})

describe('flow export, visibility', () => {
  it('a link hidden on a phone is not shown again by the tap-target rule', () => {
    // the tap target rule is weaker than any element's own rule
    expect(FLOW_CSS).toContain(
      ':where(a.artboard-el,button.artboard-el,[data-href]){min-height:44px;display:flex!important',
    )
  })

  it('a narrow link and a link on a run of text get a 44 px hit area on a phone, the layout unmoved', () => {
    const phone = FLOW_CSS.slice(FLOW_CSS.indexOf('@media (max-width:639.98px){'))
    // an out-of-flow pseudo-element at least 44 px each way, centred on the link, under its content
    expect(phone).toMatch(
      /\.artboard-text a\[href\]\):not\(\.gl-stretch,\.gl-thru\)::after\{content:"";position:absolute;inset:min\(0px,calc\(50% - 22.5px\)\);z-index:-1\}/,
    )
    // the text around the links lets taps through to the hit areas, its links keep theirs
    expect(phone).toContain(
      ':is(.artboard-text:has(a[href]),.artboard-text:has(a[href]) *){pointer-events:none}',
    )
    expect(phone).toContain(
      ':is(.artboard-text a[href],.artboard-text a[href] *){pointer-events:auto}',
    )
  })

  it('an element hidden on desktop and shown on a phone is in the export', () => {
    const ghost = setOverride(createShape({ id: 'ghost', hidden: true }), 'phone', {
      hidden: false,
    })
    const html = page(site([createShape({ id: 'a' }), ghost]))
    expect(html).toMatch(/<div[^>]*data-el-id="ghost"[^>]*display: ?none/)
    expect(block(html, PHONE)).toContain('[data-el-id="ghost"]{display:block!important')
  })
})

describe('flow export, order', () => {
  it('a reorder at a breakpoint exports every sibling’s place', () => {
    const doc = site([])
    const row = group(
      'row',
      [createShape({ id: 'A' }), createShape({ id: 'B' }), createShape({ id: 'C' })],
      {
        autoLayout: al(),
      },
    )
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
    const link = (id: string) => ({
      ...createText({ id, text: id, role: 'nav' }),
      link: { page: doc.pages[0]!.id },
    })
    const doc = site([])
    let nav = setOverride(
      group('nav', [link('Home'), link('About')], { autoLayout: al() }),
      'tablet',
      { collapse: true },
    )
    nav = setOverride(nav, 'phone', { collapse: false })
    doc.pages[0]!.elements = [nav]
    const html = page(doc)
    expect(block(html, TABLET_ONLY)).toContain('[data-el-id="nav"]>.al-in{display:none!important')
    expect(block(html, TABLET)).not.toContain('[data-el-id="nav"]>.al-in{display:none')
    expect(block(html, PHONE)).not.toContain('[data-el-id="nav"]>.al-in{display:none')
    expect(block(html, PHONE)).not.toContain('[data-el-id="nav"]>.al-menu{display:block')
  })
})

describe('flow export, mobile patterns (docs/spec/auto-layout.md, Mobile patterns)', () => {
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

  it("a drawn status bar is never exported and the top bar's padding leaves out its band", () => {
    const topBar = (chrome: boolean) => {
      const clock = {
        ...createText({ id: 'clock', text: '9:41', x: 0, y: 0, width: 60, height: 44 }),
        ...(chrome ? { chrome: 'status-bar' as const } : {}),
      }
      const title = createText({ id: 'title', text: 'Inbox', y: 54, height: 40 })
      return group('top', [clock, title], {
        height: 104,
        autoLayout: al({ direction: 'column', padding: { t: 54, r: 16, b: 10, l: 16 } }),
      })
    }
    const s = (n: number) => `calc(${n} * var(--s, 1px))`
    const html = page(site([topBar(true)]))
    expect(parse(html).querySelector('[data-el-id="clock"]')?.getAttribute('style')).toBe(
      'display:none',
    )
    // 54 px designed above the title, less the 44 px band the device's own bar takes
    expect(html).toContain(`[data-el-id="top"]>.al-in{padding:${s(10)} ${s(16)} ${s(10)} ${s(16)}`)
    const drawn = page(site([topBar(false)]))
    expect(parse(drawn).querySelector('[data-el-id="clock"]')?.getAttribute('style')).not.toBe(
      'display:none',
    )
    expect(drawn).toContain(`[data-el-id="top"]>.al-in{padding:${s(54)} ${s(16)} ${s(10)} ${s(16)}`)
  })

  it('a phone accordion turns each heading and its answer into details, the designed stack hidden there', () => {
    const qa = (n: number) => [
      createText({ id: `q${n}`, text: `Question ${n}?`, role: 'heading' }),
      createText({ id: `a${n}`, text: `Answer ${n}.` }),
    ]
    const faq = setOverride(
      group('faq', [...qa(1), ...qa(2), ...qa(3)], { autoLayout: al({ direction: 'column' }) }),
      'phone',
      { accordion: true },
    )
    const html = page(site([faq]))
    const dom = parse(html)
    const pairs = [...dom.querySelectorAll('[data-el-id="faq"] > .al-acc > details')]
    expect(pairs.map((d) => d.querySelector('summary')?.textContent?.trim())).toEqual([
      'Question 1?',
      'Question 2?',
      'Question 3?',
    ])
    expect(pairs.map((d) => d.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Question 1? Answer 1.',
      'Question 2? Answer 2.',
      'Question 3? Answer 3.',
    ])
    // the copies carry no element ids: each id stays one element of the page
    const ids = [...dom.querySelectorAll('[data-el-id]')].map((e) => e.getAttribute('data-el-id'))
    expect(new Set(ids).size).toBe(ids.length)
    // shown on a phone only, in place of the stack
    expect(FLOW_CSS).toMatch(/^\.al-acc\{display:none\}$/m)
    const phone = block(html, PHONE)
    expect(phone).toContain('[data-el-id="faq"]>.al-in{display:none!important')
    expect(phone).toContain('[data-el-id="faq"]>.al-acc{display:block!important')
    expect(block(html, TABLET_ONLY)).not.toContain('al-acc')
  })

  it('a heading of two lines leaves the plus sign its room in the accordion', () => {
    // the copy keeps the designed text's inline flex, which only an important rule outranks
    expect(FLOW_CSS).toContain('.al-acc summary>*{flex:1 1 auto!important;min-width:0!important}')
  })

  it('the strokes in scaled content scale with it', () => {
    const ring = (id: string) =>
      createShape({
        id,
        shapeId: 'ellipse',
        strokeWidth: 12,
        stroke: '#112233',
        strokeStyle: 'dashed',
      })
    const path = (els: CanvasElement[], id: string) =>
      parse(page(site(els))).querySelector(`[data-el-id="${id}"] [data-shape-d]`)!
    const art = group('art', [ring('in')], { width: 600, height: 400, scaleContent: true })
    const style = path([art], 'in').getAttribute('style')
    expect(style).toContain('stroke-width: calc(12 * var(--u))')
    expect(style).toContain('stroke-dasharray: calc(8 * var(--u)) calc(6 * var(--u))')
    expect(path([ring('out')], 'out').getAttribute('style')).toBeNull()
  })

  it('the sticky call to action brings the button its label is drawn on', () => {
    const cta = createText({
      id: 'cta',
      text: 'Book',
      color: '#ffffff',
      link: { url: 'https://example.org/book' },
    })
    const pill = {
      ...createShape({ id: 'pill', x: 0, y: 0, width: 200, height: 52, fill: '#9a4251' }),
      layout: { absolute: true },
    }
    const frame = (id: string, children: CanvasElement[], more: object) =>
      group(id, children, { autoLayout: al(), ...more })
    const bar = (hero: CanvasElement[]) => {
      const doc = site([frame('hero', hero, {})])
      doc.pages[0] = setOverride(doc.pages[0]!, 'phone', { ctaBar: 'cta' })
      return parse(page(doc)).querySelector('.al-cta-bar')!.outerHTML
    }
    const button = frame('button', [pill, cta], { width: 200, height: 52 })
    expect(bar([button])).toMatch(/background-color:\s*(#9a4251|rgb\(154, 66, 81\))/i)
    // the link lies on the button, whose arrow comes with it
    const arrow = createShape({ id: 'arrow', x: 160, y: 16, width: 20, height: 20 })
    const more = bar([frame('button', [pill, cta, arrow], { width: 200, height: 52 })])
    expect(more).toMatch(/<a [^>]*href="https:\/\/example.org\/book"/)
    expect(more).toMatch(/9a4251|154, 66, 81/i)
    // a label on no button of its own comes alone
    expect(
      bar([frame('row', [pill, cta, createText({ id: 'b' })], { width: 200, height: 52 })]),
    ).not.toMatch(/9a4251|154, 66, 81/i)
  })

  it("the sticky call to action is a copy of the page's link in the page's last block, shown on a phone only", () => {
    const cta = createText({
      id: 'cta',
      text: 'Book a table',
      role: 'cta',
      link: { url: 'https://example.org/book' },
    })
    const doc = site([
      group('hero', [cta], { autoLayout: al() }),
      group('foot', [createText({ id: 'f', text: 'Footer' })], { autoLayout: al() }),
    ])
    doc.pages[0] = setOverride(doc.pages[0]!, 'phone', { ctaBar: 'cta' })
    const dom = parse(page(doc))
    const bars = dom.querySelectorAll('.al-cta-bar')
    expect(bars).toHaveLength(1)
    const bar = bars[0]!
    expect([...bar.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'))).toEqual([
      'https://example.org/book',
    ])
    expect(bar.textContent?.trim()).toBe('Book a table')
    // after the footer, so at the end it rests below it and covers nothing
    expect(bar.nextElementSibling).toBeNull()
    expect(bar.parentElement!.querySelector('[data-el-id="foot"]')).not.toBeNull()
    expect(dom.querySelector('[data-el-id="cta"]')!.classList.contains('al-cta-source')).toBe(true)
    // hidden but on a phone, under the menu (20), anchors kept clear of it
    const phone = FLOW_CSS.slice(FLOW_CSS.indexOf('.al-cta-bar{display:block'))
    expect(FLOW_CSS.indexOf('.al-cta-bar{display:none}')).toBeLessThan(FLOW_CSS.indexOf(PHONE))
    expect(
      FLOW_CSS.slice(FLOW_CSS.lastIndexOf(PHONE, FLOW_CSS.indexOf('.al-cta-bar{display:block'))),
    ).toMatch(
      /^@media \(max-width:639\.98px\)\{\n\.al-cta-bar\{display:block;position:sticky;bottom:0;z-index:15;/,
    )
    expect(phone).toContain('html{scroll-padding-bottom:88px}')
    expect(phone).toContain('animation-range:exit 0% exit 100%')
    // a page without the switch has no bar
    doc.pages[0] = { ...doc.pages[0]!, responsive: undefined }
    expect(parse(page(doc)).querySelector('.al-cta-bar')).toBeNull()
  })
})

describe('the sticky call to action follows new ids', () => {
  const withCta = (): Page => {
    const p = { id: 'p1', background: '#fff', elements: [createShape({ id: 'cta' })] } as Page
    return setOverride(p, 'phone', { ctaBar: 'cta' })
  }
  it('from a template', () => {
    const doc = docFromTemplate({
      id: 't',
      name: 'T',
      category: 'website',
      width: 1440,
      height: 900,
      pages: [withCta()],
    } as never)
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
    const link = (id: string) => ({
      ...createText({ id, text: '首页和关于我们的花园', role: 'nav' }),
      link: { page: doc.pages[0]!.id },
    })
    const nav = setOverride(
      group('nav', [link('Home'), link('About')], { autoLayout: al() }),
      'tablet',
      { collapse: true },
    )
    doc.pages[0]!.elements = [nav, createText({ text: '欢迎来到我们的花园，春天的花开得正好。' })]
    const files = await exportHtmlFiles(doc, 'site')
    expect(files.get('index.html') as string).toContain('aria-label="菜单"')
  })
  it('names the site’s navigation, not a restaurant’s menu (the Menu template category)', async () => {
    const doc = site([])
    const text = 'Willkommen in unserem Garten, die Blumen blühen gerade so schön im Frühling.'
    const link = (id: string) => ({
      ...createText({ id, text, role: 'nav' }),
      link: { page: doc.pages[0]!.id },
    })
    const nav = setOverride(
      group('nav', [link('Home'), link('About')], { autoLayout: al() }),
      'tablet',
      { collapse: true },
    )
    doc.pages[0]!.elements = [nav, createText({ text })]
    const html = (await exportHtmlFiles(doc, 'site', { uiLang: 'de' })).get('index.html') as string
    expect(html).toMatch(/aria-label="[^"]+"/)
    expect(html).not.toContain('Speisekarte')
  })
})
