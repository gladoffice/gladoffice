// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, AutoLayout, CanvasElement } from '../../types'
import { setOverride } from '../../layout/breakpoints'
import { createDocument, createImage, createLine, createShape, createText } from '../../utils/factory'
import { buildHtmlFiles } from './bundle'

const al = (more: Partial<AutoLayout> = {}): AutoLayout => ({
  direction: 'row',
  gap: 24,
  padding: { t: 10, r: 20, b: 10, l: 20 },
  align: 'start',
  justify: 'start',
  ...more,
})

function site(elements: CanvasElement[], auto = true): ArtboardDocument {
  const doc = createDocument({ name: 'Site', width: 1440, height: 900 })
  doc.kind = 'site'
  doc.pages[0]!.elements = elements
  if (auto) doc.pages[0]!.autoLayout = al({ direction: 'column', gap: 0, padding: { t: 0, r: 0, b: 0, l: 0 } })
  return doc
}

const group = (id: string, children: CanvasElement[], more: object = {}): CanvasElement =>
  ({ id, type: 'group', x: 0, y: 0, width: 1440, height: 200, rotation: 0, opacity: 1, children, ...more }) as never

const page = (doc: ArtboardDocument) => buildHtmlFiles(doc, 'site').get('index.html') as string

describe('flow export (docs/spec/auto-layout.md, CSS export)', () => {
  it('an auto-layout group exports as flex', () => {
    const html = page(site([group('row', [createShape({ id: 'a' }), createShape({ id: 'b' })], { autoLayout: al() })]))
    expect(html).toContain('display:flex;flex-direction:row;column-gap:calc(24 * var(--s, 1px))')
    expect(html).toContain('al-in')
    expect(html).not.toContain('artboard-scale" style="transform')
  })

  it('fill exports as flex-grow', () => {
    const a = { ...createShape({ id: 'a' }), layout: { width: 'fill' as const, grow: 3 } }
    const html = page(site([group('row', [a], { autoLayout: al() })]))
    expect(html).toMatch(/<div[^>]*data-el-id="a"[^>]*flex: ?3 1 0px/)
  })

  it('a fixed box in a column never outgrows its line less its side margins', () => {
    const a = { ...createShape({ id: 'a', width: 800 }), layout: { width: 'fixed' as const, margin: { t: 0, r: 0, b: 0, l: 460 } } }
    const b = { ...createShape({ id: 'b', width: 800 }), layout: { width: 'fixed' as const } }
    const html = page(site([group('col', [a, b], { autoLayout: al({ direction: 'column' }) })]))
    expect(html).toMatch(/<div[^>]*data-el-id="a"[^>]*max-width: ?calc\(100% - calc\(460 \* var\(--s, 1px\)\)\)/)
    expect(html).toMatch(/<div[^>]*data-el-id="b"[^>]*max-width: ?100%/)
  })

  it('right-to-left pages mirror every inline-direction spacing', () => {
    // a padding's and a margin's `l` is the start side: the right of an Arabic page
    const t = { ...createText({ id: 't', text: 'مرحبا بكم في معرض الكتاب السنوي', width: 400 }), layout: { width: 'fixed' as const, margin: { t: 0, r: 0, b: 0, l: 30 } } }
    const row = setOverride(group('row', [t], { autoLayout: al({ padding: { t: 10, r: 20, b: 10, l: 80 } }) }), 'phone', {
      autoLayout: { padding: { t: 10, r: 0, b: 10, l: 16 } },
    })
    const html = page(site([row]))
    expect(html).toContain('dir="rtl"')
    const s = (n: number) => `calc(${n} * var(--s, 1px))`
    expect(html).toContain(`padding:${s(10)} ${s(80)} ${s(10)} ${s(20)}`)
    expect(html).toMatch(/<div[^>]*data-el-id="t"[^>]*margin: ?0px calc\(30 \* var\(--s, 1px\)\) 0px 0px/)
    expect(html).toContain(`[data-el-id="row"]>.al-in{padding:${s(10)} ${s(16)} ${s(10)} 0px!important}`)
  })

  it('a narrower child at the start of a right-to-left column moves in from the right on a wide window', () => {
    const t = { ...createText({ id: 't', text: 'مرحبا بكم في معرض الكتاب السنوي', width: 1200 }), layout: { width: 'fixed' as const, margin: { t: 0, r: 0, b: 0, l: 80 } } }
    const html = page(site([group('col', [t], { autoLayout: al({ direction: 'column', padding: { t: 0, r: 0, b: 0, l: 0 } }), layout: { width: 'fill' } })]))
    // the start margin (right) widens with the window; the left stays
    expect(html).toMatch(/<div[^>]*data-el-id="t"[^>]*margin: ?0px calc\(calc\(80 \* var\(--s, 1px\)\) \+ max\(0px, calc\(50% - 720px\)\)\) 0px 0px/)
  })

  it('a ratio box takes its height from its ratio alone, never from its content', () => {
    const a = { ...createShape({ id: 'a', width: 1440, height: 32 }), layout: { width: 'fill' as const, height: 'ratio' as const } }
    const html = page(site([group('col', [a], { autoLayout: al({ direction: 'column' }) })]))
    expect(html).toMatch(/<div[^>]*data-el-id="a"[^>]*aspect-ratio: ?1440 \/ 32;[^>]*min-height: ?0px/)
  })

  it('breakpoint overrides become media rules', () => {
    const row = setOverride(group('row', [createShape({ id: 'a' })], { autoLayout: al() }), 'phone', {
      autoLayout: { direction: 'column' },
    })
    const html = page(site([row]))
    expect(html).toMatch(/@media \(max-width:639\.98px\)\{\n[^}]*\[data-el-id="row"\]>\.al-in\{flex-direction:column!important/)
  })

  it('a hug group with only absolute children exports its design aspect ratio', () => {
    const pic = { ...createImage({ id: 'pic', width: 1440, height: 960, src: '' }), layout: { absolute: true, constraints: { h: 'left-right' as const, v: 'top-bottom' as const } } }
    const section = setOverride(
      group('s', [pic], { height: 960, autoLayout: al({ direction: 'column', padding: { t: 0, r: 0, b: 0, l: 0 } }), layout: { width: 'fill', height: 'hug', minHeight: 960 } }),
      'tablet',
      { layout: { minHeight: 0 } },
    )
    const html = page(site([section]))
    expect(html).toMatch(/<div[^>]*data-el-id="s"[^>]*aspect-ratio: ?1440 \/ 960/)
    // the floor goes at tablet, the proportions stay
    expect(html).toMatch(/@media \(max-width:1023\.98px\)\{[^@]*\[data-el-id="s"\]\{min-height:0px!important\}/)
    // a group with content in flow hugs it
    const t = createText({ id: 't', text: 'Hello' })
    const html2 = page(site([group('s2', [pic, t], { autoLayout: al({ direction: 'column' }), layout: { width: 'fill', height: 'hug' } })]))
    expect(html2).not.toMatch(/<div[^>]*data-el-id="s2"[^>]*aspect-ratio/)
  })

  it('a hug group of only lines exports its design height', () => {
    const rule = { ...createLine({ id: 'rule', width: 1440, height: 2 }), layout: { absolute: true, constraints: { h: 'left-right' as const, v: 'top-bottom' as const } } }
    const html = page(site([group('r', [rule], { height: 2, autoLayout: al({ direction: 'column', padding: { t: 0, r: 0, b: 0, l: 0 } }), layout: { width: 'fill', height: 'hug' } })]))
    expect(html).toMatch(/<div[^>]*data-el-id="r"[^>]*height: ?2px/)
    expect(html).not.toMatch(/<div[^>]*data-el-id="r"[^>]*aspect-ratio/)
  })

  it('a collapsed nav exports a details menu', () => {
    const link = (id: string) => ({ ...createText({ id, text: id, role: 'nav' }), link: { page: doc.pages[0]!.id } })
    const doc = site([])
    const nav = setOverride(group('nav', [link('Home'), link('About')], { autoLayout: al() }), 'tablet', { collapse: true })
    doc.pages[0]!.elements = [nav]
    const html = page(doc)
    expect(html).toContain('<details class="al-menu"')
    // a menu only adds rules: scoped to the tablet's own range (the phone states its own)
    expect(html).toMatch(/@media \(min-width:640px\) and \(max-width:1023\.98px\)\{[^@]*\[data-el-id="nav"\]>\.al-in\{display:none!important/)
    expect(html).toMatch(/@media \(max-width:639\.98px\)\{[^@]*\[data-el-id="nav"\]>\.al-in\{display:none!important/)
  })

  it('links never take the browser\'s underline or colour', () => {
    const doc = site([])
    const t = { ...createText({ id: 'go', text: 'Go', role: 'nav' }), link: { page: doc.pages[0]!.id } }
    doc.pages[0]!.elements = [group('row', [t], { autoLayout: al() })]
    for (const html of [page(doc), page({ ...doc, pages: [{ ...doc.pages[0]!, autoLayout: undefined }] })]) {
      expect(html).toContain('a.artboard-el,a.artboard-el:visited{color:inherit;text-decoration:none}')
      expect(html).toMatch(/<a [^>]*class="[^"]*artboard-el[^"]*"[^>]*data-el-id="go"|<a [^>]*data-el-id="go"[^>]*class="[^"]*artboard-el/)
    }
  })

  it('exact layout keeps the fixed export for pages with auto layout', () => {
    const doc = site([group('row', [createShape({ id: 'a' })], { autoLayout: al() })])
    const fixed = buildHtmlFiles(doc, 'site', undefined, 'en', 'Pause', undefined, true).get('index.html') as string
    expect(fixed).not.toContain('al-page')
    expect(fixed).toContain('data-width="1440"')
    expect(page(doc)).toContain('al-page')
  })

  it('pages without auto layout keep the fixed export', () => {
    const html = page(site([createShape({ id: 'a' })], false))
    expect(html).not.toContain('al-page')
    expect(html).toContain('data-width="1440"')
  })

  it('system motion exports CSS that removes pin spacers and sticking under reduced motion', () => {
    const html = page(site([createShape({ id: 'a' })]))
    expect(html).toMatch(
      /@media \(prefers-reduced-motion:reduce\)\{\s*\.al-pin::after\{display:none\}\s*\.al-pinned,\.al-stick\{position:relative!important;top:auto!important\}/,
    )
  })

  it('always motion keeps desktop pin spacers under reduced motion', () => {
    const doc = site([createShape({ id: 'a' })])
    doc.motion = { policy: 'always' }
    const html = page(doc)
    expect(html).not.toMatch(/@media \(prefers-reduced-motion:reduce\)\{\s*\.al-pin::after/)
    expect(html).toContain('.al-pin::after{content:')
  })

  it('never motion emits no flow pin or sticky-stack structure', () => {
    const doc = site([
      group('pin', [createShape()], {
        animation: { effect: 'pin-scrub', trigger: 'scroll', duration: 1000, delay: 0 },
      }),
      createShape({
        id: 'card',
        y: 300,
        animation: { effect: 'sticky-stack', trigger: 'scroll', duration: 1000, delay: 0, order: 0 },
      }),
    ])
    const full = document.createElement('div')
    full.innerHTML = page(doc)
    expect(full.querySelector('.al-pin')).not.toBeNull()
    expect(full.querySelector('.al-stick')).not.toBeNull()
    doc.motion = { policy: 'never' }
    const off = document.createElement('div')
    off.innerHTML = page(doc)
    expect(off.querySelector('.al-pin,.al-pinned,.al-stick')).toBeNull()
  })

  it('Korean flow text keeps words together with an overlong-word fallback', () => {
    const html = page(
      site([
        createText({
          id: 'title',
          text: '소리를 키우기보다, 앉을 자리를 바꿉니다.',
          role: 'title',
        }),
      ]),
    )
    expect(html).toContain('lang="ko"')
    expect(html).toContain(
      '.al-page [data-el-type="text"]:lang(ko),.al-page [data-el-type="text"]:lang(ko) [style*="word-break"]{word-break:keep-all!important;overflow-wrap:anywhere}',
    )
  })
})

describe('flow export, a zooming picture stays inside its frame (docs/spec/motion.md, 2.4)', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgo='
  it("an infinite zoom's copies are drawn inside the picture's frame, hidden until it plays", () => {
    const pic = createImage({
      id: 'pic',
      width: 1440,
      height: 790,
      src: PNG,
      animations: [{ effect: 'infinite-zoom', duration: 12000, delay: 0, trigger: 'loop', order: 0 }],
    })
    const d = new DOMParser().parseFromString(page(site([pic])), 'text/html')
    const clip = d.querySelector<HTMLElement>('[data-el-id="pic"] [data-image-clip]')!
    expect(clip.style.overflow).toBe('hidden')
    const parts = Array.from(clip.querySelectorAll<HTMLElement>(':scope > [data-motion-part]'))
    expect(parts.map((n) => n.getAttribute('data-motion-part'))).toEqual(['picture', 'copy-1', 'copy-2', 'copy-3', 'copy-4'])
    for (const n of parts.slice(1)) {
      expect(n.style.opacity).toBe('0')
      expect(n.querySelector('img')).not.toBeNull()
    }
    // no copy of the whole element beside it: the copies are parts, not ghost pieces
    expect(page(site([pic]))).not.toContain('"look":"ghost"')
  })
})

describe('flow export, pictures cut to a shape (docs/spec/auto-layout.md, CSS export)', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgo='
  const pic = (more: object = {}) =>
    createImage({ id: 'pic', width: 600, height: 400, mask: 'arch', borderWidth: 6, borderColor: '#ff0000', src: PNG, ...more })
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
  const maskSvg = (v: string) => decodeURIComponent(/url\("data:image\/svg\+xml,([^"]*)"\)/.exec(v)![1]!)

  it('a picture cut to a shape exports its outline as a mask stretched over its box', () => {
    const d = parse(page(site([pic()])))
    const clip = d.querySelector<HTMLElement>('[data-el-id="pic"] [data-image-clip]')!
    expect(clip.style.clipPath).not.toContain('path(')
    const mask = clip.style.getPropertyValue('mask')
    expect(mask).toContain('100% 100%')
    expect(clip.style.getPropertyValue('-webkit-mask')).toBe(mask)
    const svg = maskSvg(mask)
    expect(svg).toContain('viewBox="0 0 600 400"')
    expect(svg).toContain('preserveAspectRatio="none"')
    expect(svg).toContain('d="M0 400V300A300 300 0 0 1 600 300V400Z"')
  })

  it("a masked picture's border stretches with the mask and keeps its width", () => {
    const d = parse(page(site([pic()])))
    const borders = d.querySelectorAll('[data-el-id="pic"] svg[data-image-border]')
    expect(borders.length).toBe(1)
    expect(borders[0]!.getAttribute('preserveAspectRatio')).toBe('none')
    const path = borders[0]!.querySelector('path')!
    expect(path.getAttribute('vector-effect')).toBe('non-scaling-stroke')
    expect(path.getAttribute('stroke-width')).toBe('12')
  })

  it('a masked picture resized at a breakpoint takes that breakpoint\'s outline', () => {
    const html = page(site([setOverride(pic(), 'phone', { width: 300, height: 400 })]))
    const phone = html.slice(html.lastIndexOf('@media (max-width:639.98px){'))
    const rule = /\[data-el-id="pic"\] \[data-image-clip\]\{([^}]*)\}/.exec(phone)
    expect(rule).not.toBeNull()
    const svg = maskSvg(rule![1]!)
    expect(svg).toContain('viewBox="0 0 300 400"')
    // the phone's own border drawing, shown only there
    const d = parse(html)
    const borders = Array.from(d.querySelectorAll<SVGElement>('[data-el-id="pic"] svg[data-image-border]'))
    expect(borders.length).toBe(2)
    const own = borders.find((b) => b.getAttribute('viewBox') === '0 0 300 400')!
    expect(own.style.display).toBe('none')
    expect(phone).toMatch(/svg\[data-image-border\]\[data-bp="2"\]\{display:block!important/)
  })

  it('a masked picture in scaled content keeps its mask', () => {
    const g = group('art', [pic({ x: 0, y: 0 })], { width: 600, height: 400, scaleContent: true })
    const d = parse(page(site([g])))
    const clip = d.querySelector<HTMLElement>('[data-el-id="pic"] [data-image-clip]')!
    expect(clip.style.clipPath).not.toContain('path(')
    expect(maskSvg(clip.style.getPropertyValue('mask'))).toContain('viewBox="0 0 600 400"')
  })

  it('a section that hugs past its minimum height keeps room below its last line', () => {
    const text = { ...createText({ id: 'last', x: 0, y: 30, width: 1440, height: 970 }), layout: { width: 'fill' as const } }
    const sec = group('sec', [text], {
      height: 1240,
      autoLayout: al({ direction: 'column', gap: 0, padding: { t: 30, r: 0, b: 0, l: 0 } }),
      layout: { width: 'fill', height: 'hug', minHeight: 1240 },
    })
    const html = page(site([sec]))
    // the top padding again below (30 of the 240 designed), on desktop only
    expect(html).toMatch(/data-el-id="sec"[^>]*>\s*<div style="[^"]*padding:calc\(30 \* var\(--s, 1px\)\) 0px calc\(30 \* var\(--s, 1px\)\) 0px/)
  })

  it('wider than designed, a section spans the window and its content stays centred at the design width', () => {
    const ground = { ...createShape({ id: 'gr', x: 0, y: 0, width: 1440, height: 300 }), layout: { absolute: true, constraints: { h: 'left-right' as const, v: 'top-bottom' as const } } }
    const badge = { ...createShape({ id: 'badge', x: 100, y: 20, width: 80, height: 80 }), layout: { absolute: true, constraints: { h: 'left' as const, v: 'top' as const } } }
    const text = { ...createText({ id: 'copy', x: 80, y: 40, width: 600, height: 40 }) }
    const sec = group('sec', [ground, badge, text], {
      height: 300,
      autoLayout: al({ direction: 'column', gap: 0, padding: { t: 40, r: 80, b: 40, l: 80 } }),
      layout: { width: 'fill', height: 'hug' },
    })
    const html = page(site([sec]))
    // the sides: the design padding and half of what the window adds to the design width
    expect(html).toContain('calc(calc(80 * var(--s, 1px)) + max(0px, calc(50% - 720px)))')
    // a child placed from the left moves with the centred box
    // (its desktop value, calc(100px + max(0px, calc(50% - 720px))), is set as a browser reads it;
    // below the desktop range it is back at its design place)
    expect(html).toContain('[data-el-id="badge"]{left:100px!important}')
    // the ground, drawn by the section itself, spans the window with it
    expect(html).toMatch(/data-el-id="sec"[^>]*background-color/)
  })

  it('wider than designed, a column set against an open edge grows to it and keeps its content in place', () => {
    const scrim = { ...createShape({ id: 'scrim', x: 0, y: 0, width: 980, height: 500 }), layout: { absolute: true, constraints: { h: 'left-right' as const, v: 'top-bottom' as const } } }
    const copy = createText({ id: 'copy2', x: 100, y: 100, width: 600, height: 40 })
    const col = group('col', [scrim, copy], {
      width: 980,
      height: 500,
      autoLayout: al({ direction: 'column', gap: 0, padding: { t: 100, r: 0, b: 100, l: 100 } }),
      layout: { width: 'fixed', height: 'hug' },
    })
    const hero = group('hero', [col], {
      height: 500,
      autoLayout: al({ direction: 'column', gap: 0, padding: { t: 0, r: 460, b: 0, l: 0 } }),
      layout: { width: 'fill', height: 'hug' },
    })
    const html = page(site([hero]))
    // the open left edge stays; the right padding widens; the column grows to the left edge and
    // its content moves in by what it grew
    expect(html).toContain('calc(calc(460 * var(--s, 1px)) + max(0px, calc(50% - 720px)))')
    expect(html).toContain('calc(980px + max(0px, calc(100% + calc(460 * var(--s, 1px)) - 1440px)))')
    expect(html).toContain('calc(calc(100 * var(--s, 1px)) + max(0px, calc(100% - 980px)))')
  })

  it('wider than designed, a narrower child of a section with no side padding moves in with the centred content', () => {
    const band = { ...createShape({ id: 'band', x: 0, y: 0, width: 1440, height: 200 }), layout: { width: 'fill' as const } }
    const title = { ...createText({ id: 'title2', x: 120, y: 200, width: 600, height: 60 }), layout: { margin: { t: 0, r: 0, b: 0, l: 120 } } }
    const sec = group('open', [band, title], {
      height: 260,
      autoLayout: al({ direction: 'column', gap: 0, padding: { t: 0, r: 0, b: 0, l: 0 } }),
      layout: { width: 'fill', height: 'hug' },
    })
    const html = page(site([sec]))
    // the band still spans; the title's left margin takes half of what the window adds
    expect(html).toContain('calc(calc(120 * var(--s, 1px)) + max(0px, calc(50% - 720px)))')
    expect(html).toContain('[data-el-id="title2"]{margin:0px 0px 0px calc(120 * var(--s, 1px))!important')
  })
})
