// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Semantic boxes and links (docs/spec/editors.md, Website & App design, Semantic boxes and links)
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, AutoLayout, CanvasElement, ElementAnimation } from '../../types'
import {
  createDocument,
  createImage,
  createLine,
  createShape,
  createText,
} from '../../utils/factory'
import { buildHtmlFiles } from './bundle'
import { gradientCss, linkCss } from './semantic'

const al = (more: Partial<AutoLayout> = {}): AutoLayout => ({
  direction: 'column',
  gap: 0,
  padding: { t: 20, r: 16, b: 20, l: 16 },
  align: 'start',
  justify: 'start',
  ...more,
})

function site(elements: CanvasElement[]): ArtboardDocument {
  const doc = createDocument({ name: 'Site', width: 1440, height: 900 })
  doc.kind = 'site'
  doc.pages.push({ ...doc.pages[0]!, id: 'two', elements: [] })
  doc.pages[0]!.elements = elements
  doc.pages[0]!.autoLayout = al({ padding: { t: 0, r: 0, b: 0, l: 0 } })
  return doc
}

const fx = (effect: string, trigger: ElementAnimation['trigger'] = 'auto'): ElementAnimation =>
  ({ effect, duration: 500, delay: 0, trigger, order: 0 }) as ElementAnimation

const frame = (children: CanvasElement[], more: object = {}): CanvasElement =>
  ({
    id: 'btn',
    type: 'group',
    x: 0,
    y: 0,
    width: 300,
    height: 60,
    rotation: 0,
    opacity: 1,
    autoLayout: al(),
    children,
    ...more,
  }) as never

const ground = (more: object = {}) => ({
  ...createShape({
    id: 'bg',
    x: 0,
    y: 0,
    width: 300,
    height: 60,
    shapeId: 'rounded-rect',
    fill: '#173c47',
  }),
  layout: { absolute: true, constraints: { h: 'left-right' as const, v: 'top-bottom' as const } },
  ...more,
})

const label = (more: object = {}) =>
  createText({
    id: 'label',
    x: 16,
    y: 20,
    width: 268,
    height: 20,
    text: 'Discover',
    color: '#ffffff',
    link: { page: 'two' },
    ...more,
  })

function exported(doc: ArtboardDocument) {
  const html = buildHtmlFiles(doc, 'site').get('index.html') as string
  const dom = new DOMParser().parseFromString(html, 'text/html')
  const timeline = JSON.parse(/var TIMELINE = (.*);\n/.exec(html)![1]!)
  return {
    html,
    dom,
    timeline,
    el: (id: string) => dom.querySelector<HTMLElement>(`[data-el-id="${id}"]`),
  }
}

describe('the default button hover', () => {
  it('tints a button with pure white or black, away from its label, never a mid grey', () => {
    const css = linkCss()
    const tint = css.match(
      /\.gl-ohb\)::before\{[^}]*background:oklch\(from var\(--gl-ink,currentColor\) ([^ ]+(?: [^ ]+)*?) 0 h\)/,
    )
    expect(tint).not.toBeNull()
    // the lightness the rule computes for a label of OKLCH lightness l
    const lightness = (l: number) => {
      const m = tint![1]!.match(/^clamp\(0, calc\(\(([0-9.]+) - l\) \* (\d+)\), 1\)$/)
      expect(m).not.toBeNull()
      return Math.min(1, Math.max(0, (Number(m![1]) - l) * Number(m![2])))
    }
    // a dark label lightens the fill, a light one darkens it; a mid-tone teal (l 0.49) as well
    expect(lightness(0.2)).toBe(1)
    expect(lightness(0.49)).toBe(1)
    expect(lightness(0.62)).toBe(0)
    expect(lightness(0.95)).toBe(0)
  })
})

describe('semantic boxes and links', () => {
  it('a plain rounded rectangle exports as a div with CSS and no SVG', () => {
    const shape = createShape({
      id: 'card',
      shapeId: 'rounded-rect',
      fill: '#ff0000',
      stroke: '#0000ff',
      strokeWidth: 4,
      shadow: { x: 0, y: 4, blur: 12, color: 'rgba(0,0,0,0.3)' },
    })
    const { el } = exported(site([shape]))
    const n = el('card')!
    expect(n.querySelector('svg')).toBeNull()
    const box = n.querySelector<HTMLElement>(':scope > div')!
    // round corners, 12 % of the shorter side
    expect(box.style.borderRadius).toBe('24px')
    expect(box.style.backgroundColor).toBe('rgb(255, 0, 0)')
    // the border as a ring centred on the outline, then the drop shadow
    expect(box.style.boxShadow).toContain('inset 0 0 0 2px #0000ff, 0 0 0 2px #0000ff')
    expect(box.style.boxShadow).toContain('0px 4px 12px rgba(0,0,0,0.3)')
  })

  it('a freeform shape keeps its SVG', () => {
    const star = createShape({ id: 'star', shapeId: 'star-5' })
    const dashed = createShape({
      id: 'dash',
      shapeId: 'rect',
      strokeWidth: 2,
      stroke: '#000',
      strokeStyle: 'dashed',
    })
    const { el } = exported(site([star, dashed]))
    expect(el('star')!.querySelector('svg')).not.toBeNull()
    expect(el('dash')!.querySelector('svg')).not.toBeNull()
  })

  it('a semicircle, a circle drawn as its own path and an unstroked hand-drawn box are CSS', () => {
    const half = createShape({
      id: 'half',
      shapeId: 'semicircle',
      fill: '#53615b',
      width: 18,
      height: 18,
    })
    const ring = createShape({
      id: 'ring',
      shapeId: 'circle',
      fill: 'transparent',
      stroke: '#ff2e88',
      strokeWidth: 3,
      path: 'M50 0 A50 50 0 1 1 50 100 A50 50 0 1 1 50 0 Z',
    } as never)
    const paper = createShape({
      id: 'paper',
      shapeId: 'rect',
      fill: '#f7f4ec',
      strokeWidth: 0,
      strokeKind: 'hand-drawn',
    } as never)
    const moon = createShape({ id: 'moon', shapeId: 'crescent', fill: '#e9a87c' })
    const { el } = exported(site([half, ring, paper, moon]))
    for (const id of ['half', 'ring', 'paper']) expect(el(id)!.querySelector('svg'), id).toBeNull()
    expect(el('half')!.querySelector<HTMLElement>(':scope > div')!.style.borderRadius).toBe(
      '50% 50% 0 0 / 100% 100% 0 0',
    )
    expect(el('ring')!.querySelector<HTMLElement>(':scope > div')!.style.borderRadius).toBe('50%')
    expect(el('moon')!.querySelector('svg')).not.toBeNull()
  })

  it('a hand-drawn, yarn or chalk line or outline exports as its drawn pieces, never a plain CSS rule or border', () => {
    const els = [
      createLine({
        id: 'hand',
        width: 400,
        height: 2,
        strokeWidth: 4,
        stroke: '#aa0000',
        strokeKind: 'hand-drawn',
      }),
      createLine({
        id: 'yarn',
        y: 100,
        width: 400,
        height: 2,
        strokeWidth: 4,
        stroke: '#00aa00',
        strokeKind: 'yarn',
      }),
      createShape({
        id: 'chalk',
        y: 200,
        shapeId: 'rect',
        fill: '#f7f4ec',
        stroke: '#0000aa',
        strokeWidth: 4,
        strokeKind: 'chalk',
      }),
    ]
    const { el } = exported(site(els))
    for (const [id, colour] of [
      ['hand', '#aa0000'],
      ['yarn', '#00aa00'],
      ['chalk', '#0000aa'],
    ] as const) {
      const n = el(id)!
      expect(n.querySelector('[data-line]'), id).toBeNull()
      expect(n.style.border, id).toBe('')
      // the drawn stroke is filled pieces in the stroke colour, as the canvas and the SVG
      // export draw it
      expect(n.querySelectorAll(`svg g[fill="${colour}"] > path`).length, id).toBeGreaterThan(0)
    }
  })

  it('a straight line exports as a div where the canvas draws it', () => {
    const rule = createLine({
      id: 'rule',
      width: 400,
      height: 2,
      strokeWidth: 4,
      stroke: '#f2ba66',
    })
    const { el } = exported(site([rule]))
    const n = el('rule')!
    expect(n.querySelector('svg')).toBeNull()
    const bar = n.querySelector<HTMLElement>('[data-line]')!
    // the box is 6 px tall as drawn (the stroke and a pixel each side): the stroke its middle 4
    expect(bar.style.top).toBe('16.6667%')
    expect(bar.style.height).toBe('66.6667%')
    expect(bar.style.background).toBe('rgb(242, 186, 102)')
  })

  it("a frame's plain ground is CSS on the frame and its element is left out", () => {
    const { el } = exported(site([frame([ground(), label()])]))
    expect(el('bg')).toBeNull()
    const f = el('btn')!
    expect(f.style.backgroundColor).toBe('rgb(23, 60, 71)')
    expect(f.style.borderRadius).toBe('7.2px')
    expect(f.querySelector('svg')).toBeNull()
  })

  it("a gradient ground keeps the canvas's direction on a wide box", () => {
    // 90°: left to right whatever the box
    expect(
      gradientCss(
        {
          type: 'linear',
          angle: 90,
          stops: [
            { offset: 0, color: '#000' },
            { offset: 1, color: '#fff' },
          ],
        },
        400,
        100,
      ),
    ).toBe('linear-gradient(90deg, #000 0%, #fff 100%)')
    // 45° on a 400 × 100 box: the canvas sets it in the unit square (one unit long, the square's
    // diagonal √2) and stretches it, so the CSS angle is steeper and the stops lie inside
    const css = gradientCss(
      {
        type: 'linear',
        angle: 45,
        stops: [
          { offset: 0, color: '#000' },
          { offset: 1, color: '#fff' },
        ],
      },
      400,
      100,
    )
    expect(css).toBe('linear-gradient(14.04deg, #000 14.64%, #fff 85.36%)')
    expect(
      gradientCss(
        {
          type: 'radial',
          angle: 0,
          stops: [
            { offset: 0, color: '#000' },
            { offset: 1, color: '#fff' },
          ],
        },
        400,
        100,
      ),
    ).toBe('radial-gradient(50% 50% at 50% 50%, #000 0%, #fff 100%)')
  })

  it("the ground's entrance plays on the frame", () => {
    const { timeline } = exported(site([frame([ground({ animation: fx('fade') }), label()])]))
    expect(timeline.auto.map((s: { id: string }) => s.id)).toEqual(['btn'])
    // a frame with an entrance of its own keeps it; the ground's is left out
    const own = exported(
      site([frame([ground({ animation: fx('fade') }), label()], { animation: fx('rise') })]),
    )
    expect(
      own.timeline.auto.map((s: { id: string; effect: string }) => `${s.id}:${s.effect}`),
    ).toEqual(['btn:rise'])
  })

  it("a button's label link becomes the frame's link", () => {
    const { el, dom } = exported(site([frame([ground(), label()])]))
    const a = el('btn')!
    expect(a.tagName).toBe('A')
    expect(a.getAttribute('href')).toBe('discover.html')
    expect(el('label')!.tagName).toBe('DIV')
    expect(el('label')!.hasAttribute('href')).toBe(false)
    expect(dom.querySelectorAll('a[href]:not(.gl-skip)')).toHaveLength(1)
    // a link on the ground is the frame's too
    const onGround = exported(
      site([frame([ground({ link: { page: 'two' } }), label({ link: undefined })])]),
    )
    expect(onGround.el('btn')!.tagName).toBe('A')
    // and with the label linking to the same place: one link, no link inside it
    const both = exported(site([frame([ground({ link: { page: 'two' } }), label()])]))
    expect(both.el('btn')!.tagName).toBe('A')
    expect(both.el('btn')!.querySelectorAll('a')).toHaveLength(0)
    expect(both.el('bg')).toBeNull()
  })

  it("the button's hover effects listen on its link", () => {
    const { timeline, el } = exported(
      site([frame([ground(), label({ animations: [fx('hover-fill', 'hover')] })])]),
    )
    expect(timeline.hover[0].id).toBe('label')
    expect(timeline.hover[0].on).toEqual(['btn'])
    // the fill it slides in is drawn inside the frame, under its content
    const part = el('btn')!.firstElementChild as HTMLElement
    expect(part.getAttribute('data-motion-part')).toBe('hover-fill')
    expect(part.getAttribute('data-for')).toBe('label')
    // in the ground's colours in either scheme
    expect(part.getAttribute('data-scheme-owner')).toBe('bg')
    // the button has a hover of its own: no default
    expect(el('btn')!.className).not.toMatch(/gl-h/)
  })

  it('a card with several texts keeps its inner link', () => {
    const title = createText({
      id: 'title',
      x: 16,
      y: 0,
      width: 268,
      height: 20,
      text: 'Our rooms',
    })
    const { el } = exported(site([frame([ground(), title, label()], { height: 120 })]))
    expect(el('btn')!.tagName).toBe('SECTION')
    expect(el('label')!.tagName).toBe('A')
  })

  it("a link without a hover of its own gets its kind's default", () => {
    const text = createText({ id: 'nav', text: 'About', link: { page: 'two' } })
    const pic = createShape({ id: 'pic', shapeId: 'star-5', link: { page: 'two' } })
    const { el, html } = exported(site([text, pic, frame([ground(), label()])]))
    expect(el('nav')!.classList.contains('gl-ht')).toBe(true)
    expect(el('pic')!.classList.contains('gl-hc')).toBe(true)
    expect(el('btn')!.classList.contains('gl-hb')).toBe(true)
    // the button's tint is its label's colour
    expect(el('btn')!.style.getPropertyValue('--gl-ink')).toBe('#ffffff')
    expect(html).toContain('.gl-ht:is(:hover,:focus-visible)')
  })

  it('a link with a hover of its own gets no default', () => {
    const text = createText({
      id: 'nav',
      text: 'About',
      link: { page: 'two' },
      animations: [fx('hover-lift', 'hover')],
    })
    const { el } = exported(site([text]))
    expect(el('nav')!.className).not.toMatch(/gl-h/)
  })

  it('a press is not a hover: a pressed link keeps its default hover', () => {
    const text = createText({
      id: 'nav',
      text: 'About',
      link: { page: 'two' },
      animations: [fx('tap-press', 'hover')],
    })
    const { el } = exported(
      site([text, frame([ground({ animations: [fx('tap-press', 'hover')] }), label()])]),
    )
    expect(el('nav')!.classList.contains('gl-ht')).toBe(true)
    expect(el('btn')!.classList.contains('gl-hb')).toBe(true)
  })

  it('a link with a press of its own plays only its own press', () => {
    const { el, html } = exported(
      site([frame([ground({ animations: [fx('tap-press', 'hover')] }), label()])]),
    )
    expect(el('btn')!.classList.contains('gl-np')).toBe(true)
    // the default press leaves it alone
    expect(html).toMatch(/\.gl-ohb\):not\(\.gl-np\):is\(:hover,:focus-visible\):active::before\{/)
    const plain = exported(site([frame([ground(), label()])]))
    expect(plain.el('btn')!.classList.contains('gl-np')).toBe(false)
  })

  it('a press on a box holding one link plays on that link', () => {
    // a list row (two texts, one of them a link) pressed as a whole: the press listens on
    // the link, which is what a click follows
    const title = createText({
      id: 'title',
      x: 16,
      y: 10,
      width: 200,
      height: 20,
      text: 'Hill tomatoes',
    })
    const view = createText({
      id: 'view',
      x: 220,
      y: 10,
      width: 60,
      height: 20,
      text: 'View',
      link: { page: 'two' },
    })
    const row = frame([title, view], {
      id: 'row',
      height: 40,
      autoLayout: al({ direction: 'row' }),
      animations: [fx('tap-press', 'hover')],
    })
    const { timeline } = exported(site([row]))
    const press = timeline.hover.filter((s: { effect: string }) => s.effect === 'tap-press')
    expect(press.length).toBeGreaterThan(0)
    for (const s of press) expect(s.on).toEqual(['view'])
  })

  it("a header's band is not pressed by the logo link on it", () => {
    // the band under the logo (not the frame's ground) joins the logo's press group
    const band = createShape({
      id: 'band',
      x: 0,
      y: 40,
      width: 300,
      height: 60,
      shapeId: 'rect',
      fill: '#e3e8e1',
    })
    const brand = createText({
      id: 'brand',
      x: 16,
      y: 60,
      width: 120,
      height: 20,
      text: 'Brand',
      link: { page: 'two' },
      animations: [fx('tap-press', 'hover')],
    })
    const time = createText({ id: 'time', x: 16, y: 10, width: 60, height: 20, text: '9:41' })
    const pinned = {
      absolute: true,
      constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
    }
    const head = frame([{ ...band, layout: pinned }, { ...time, layout: pinned }, brand], {
      id: 'head',
      height: 100,
      autoLayout: al({ padding: { t: 60, r: 16, b: 20, l: 16 } }),
    })
    const { timeline } = exported(site([head]))
    const press = timeline.hover.filter((s: { effect: string }) => s.effect === 'tap-press')
    expect(press.find((s: { id: string }) => s.id === 'brand')).toBeTruthy()
    for (const s of press) if (s.id !== 'brand') expect(s.on ?? [s.id]).not.toContain('brand')
  })

  it('a link with a hover of its own keeps a still hover when motion is off', () => {
    const own = () => [
      createText({
        id: 'nav',
        text: 'About',
        link: { page: 'two' },
        animations: [fx('hover-underline', 'hover')],
      }),
      frame([ground(), label({ animations: [fx('hover-fill', 'hover')] })]),
    ]
    const at = (policy?: 'never' | 'hover-only' | 'system' | 'always') => {
      const doc = site(own())
      if (policy) doc.motion = { policy }
      return exported(doc)
    }
    // its kind's still default waits behind its own hover
    const never = at('never')
    expect(never.el('nav')!.classList.contains('gl-oht')).toBe(true)
    expect(never.el('btn')!.classList.contains('gl-ohb')).toBe(true)
    // no animation: the runtime plays no hover, the still one shows at once
    expect(never.timeline.hover ?? []).toHaveLength(0)
    // the page outside its reduced-motion blocks
    const outside = (html: string) => {
      const css = html
      let out = ''
      for (let i = 0; i < css.length; i++) {
        if (!css.startsWith('@media (prefers-reduced-motion:reduce){', i)) {
          out += css[i]
          continue
        }
        let depth = 0
        for (i = css.indexOf('{', i); i < css.length; i++) {
          if (css[i] === '{') depth++
          else if (css[i] === '}' && --depth === 0) break
        }
      }
      return out
    }
    expect(outside(never.html)).toMatch(/\.gl-oht[^{]*:is\(:hover,:focus-visible\)/)
    expect(outside(never.html)).toMatch(
      /\.gl-ohb[^{]*:is\(:hover,:focus-visible\)::before\{opacity:0\.12\}/,
    )
    // the viewer's system decides: only under reduced motion, where the runtime drops hovers
    const system = at()
    expect(system.timeline.hover.length).toBeGreaterThan(0)
    expect(outside(system.html)).not.toContain('.gl-oht')
    expect(system.html).toMatch(/@media \(prefers-reduced-motion:reduce\)\{[^@]*\.gl-oht/)
    // always: its own hover plays everywhere (a button's default press is not a hover)
    expect(at('always').html).not.toMatch(/\.gl-oh[a-z]+[^{]*:hover(?![^{]*:active)/)
    // hover only: as the system's, its own hover plays unless the viewer asks for less motion
    const hover = at('hover-only')
    expect(hover.timeline.hover.length).toBeGreaterThan(0)
    expect(outside(hover.html)).not.toContain('.gl-oht')
    expect(hover.html).toMatch(/@media \(prefers-reduced-motion:reduce\)\{[^@]*\.gl-oht/)
  })

  it('hover only: a card lifts on hover, and brightens when the viewer asks for less motion', () => {
    const name = createText({
      id: 'name',
      x: 0,
      y: 0,
      width: 200,
      height: 24,
      text: 'Tea Towel',
      link: { page: 'two' },
    })
    const doc = site([
      frame(
        [
          createImage({ id: 'pic', x: 0, y: 0, width: 300, height: 300, link: { page: 'two' } }),
          name,
        ],
        { id: 'card', height: 420, autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 0 } }) },
      ),
    ])
    doc.motion = { policy: 'hover-only' }
    const { el, html } = exported(doc)
    expect(el('card')!.classList.contains('gl-hc')).toBe(true)
    // the moving default, outside the reduced-motion block
    expect(html).toMatch(
      /@media \(hover:hover\)\{\.gl-hc:hover\{translate:0 -3px\}\}\.gl-hc:is\(:focus-visible,:has\(\.gl-stretch:focus-visible\)\)\{translate:0 -3px\}/,
    )
    expect(html).toMatch(
      /@media \(prefers-reduced-motion:reduce\)\{[^@]*@media \(hover:hover\)\{[^}]*:hover\{filter:brightness\(1\.08\)/,
    )
  })

  it('no animation: a card brightens on hover instead of lifting', () => {
    const pic = createImage({
      id: 'pic',
      x: 0,
      y: 0,
      width: 300,
      height: 300,
      link: { page: 'two' },
      animations: [fx('hover-zoom', 'hover')],
    })
    const name = createText({
      id: 'name',
      x: 0,
      y: 0,
      width: 200,
      height: 24,
      text: 'Linen Tea Towel',
      link: { page: 'two' },
    })
    const card = () =>
      frame([pic, name], {
        id: 'card',
        height: 420,
        autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 0 } }),
      })
    const doc = site([card()])
    doc.motion = { policy: 'never' }
    const { el, html } = exported(doc)
    // its picture zooms on its own: the card's still hover stands in, on the stretched link
    expect(el('card')!.classList.contains('gl-ohc')).toBe(true)
    expect(el('name')!.classList.contains('gl-stretch')).toBe(true)
    expect(html).toMatch(
      /\.gl-ohc[^{]*:is\(:focus-visible,:has\(\.gl-stretch:focus-visible\)\)\{filter:brightness\(1\.08\)/,
    )
    // nothing moves: no lift, no transition longer than 150 ms
    expect(html).not.toContain('translate:0 -3px')
    expect(html).not.toMatch(/transition:[^;}]*\.(1[6-9]|[2-9])\d*s/)
    // a card with no hover of its own brightens too
    const plain = site([
      frame(
        [
          createImage({ id: 'pic', x: 0, y: 0, width: 300, height: 300, link: { page: 'two' } }),
          name,
        ],
        { id: 'card', height: 420, autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 0 } }) },
      ),
    ])
    plain.motion = { policy: 'never' }
    const p = exported(plain)
    expect(p.el('card')!.classList.contains('gl-hc')).toBe(true)
    expect(p.html).not.toContain('translate:0 -3px')
  })

  it('an external link opens a new tab without the referrer', () => {
    const text = createText({ id: 'out', text: 'Shop', link: { url: 'https://example.com' } })
    const { el } = exported(site([text]))
    expect(el('out')!.getAttribute('target')).toBe('_blank')
    expect(el('out')!.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it("a fading picture that is a section's ground fades to the colour designed behind it", () => {
    const photo = {
      ...createImage({ id: 'photo', x: 0, y: 0, width: 1440, height: 600 }),
      layout: {
        absolute: true,
        constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
      },
      animation: {
        effect: 'scroll-fade',
        duration: 1000,
        delay: 0,
        trigger: 'scroll',
        order: 0,
      } as ElementAnimation,
    }
    const title = createText({
      id: 'title',
      x: 80,
      y: 80,
      width: 600,
      height: 60,
      text: 'One night',
    })
    const doc = site([frame([photo, title], { id: 'hero', width: 1440, height: 600 })])
    doc.pages[0]!.background = '#100d10'
    const { el } = exported(doc)
    expect(el('hero')!.style.backgroundColor).toBe('rgb(16, 13, 16)')
    // with a scrim over the picture, the same
    const scrim = {
      ...createShape({ id: 'scrim', x: 0, y: 0, width: 1440, height: 600 }),
      layout: photo.layout,
    }
    const doc2 = site([frame([photo, scrim, title], { id: 'hero', width: 1440, height: 600 })])
    doc2.pages[0]!.background = '#100d10'
    expect(exported(doc2).el('hero')!.style.backgroundColor).toBe('rgb(16, 13, 16)')
  })

  it("a button's label is centred in it", () => {
    // as converted templates have it: the label at the top of a taller ground, no padding below
    const b = frame([ground(), label({ align: 'center' })], {
      autoLayout: al({ padding: { t: 20, r: 16, b: 0, l: 16 } }),
      layout: { width: 'fixed', height: 'hug', minHeight: 60 },
      responsive: { tablet: { autoLayout: { padding: { t: 12, r: 16, b: 4, l: 16 } } } },
    })
    const { html, el } = exported(site([b]))
    const box = el('btn')!.querySelector<HTMLElement>(':scope > .al-in')!
    // the padding even, its mean, so the button keeps its height; the label centred down it
    expect(box.style.padding).toBe(
      'calc(10 * var(--s, 1px)) calc(16 * var(--s, 1px)) calc(10 * var(--s, 1px)) calc(16 * var(--s, 1px))',
    )
    expect(box.style.justifyContent).toBe('center')
    // at a breakpoint too
    expect(html).toMatch(
      /\[data-el-id="btn"\]>\.al-in\{padding:calc\(8 \* var\(--s, 1px\)\) calc\(16 \* var\(--s, 1px\)\) calc\(8 /,
    )
    // a row button: centred across
    const row = exported(
      site([
        frame([ground(), label()], {
          autoLayout: al({ direction: 'row', padding: { t: 20, r: 16, b: 0, l: 16 } }),
        }),
      ]),
    )
    expect(row.el('btn')!.querySelector<HTMLElement>(':scope > .al-in')!.style.alignItems).toBe(
      'center',
    )
    // a frame that is not a button keeps its layout
    const title = createText({
      id: 'title',
      x: 16,
      y: 0,
      width: 268,
      height: 20,
      text: 'Our rooms',
    })
    const card = exported(
      site([
        frame([ground(), title, label()], {
          height: 120,
          autoLayout: al({ padding: { t: 20, r: 16, b: 0, l: 16 } }),
        }),
      ]),
    )
    expect(
      card.el('btn')!.querySelector<HTMLElement>(':scope > .al-in')!.style.justifyContent,
    ).toBe('flex-start')
  })

  it('a button with no link is a button element with the button hover', () => {
    const b = frame([
      ground(),
      label({
        link: undefined,
        role: 'cta',
        text: 'Add to cart',
        animations: [fx('hover-fill', 'hover')],
      }),
    ])
    const { el, timeline, dom } = exported(site([b]))
    const n = el('btn')!
    expect(n.tagName).toBe('BUTTON')
    expect(n.getAttribute('type')).toBe('button')
    // its label's hover listens on it
    expect(timeline.hover[0].on).toEqual(['btn'])
    expect(dom.querySelectorAll('a[href]:not(.gl-skip)')).toHaveLength(0)
    // with no hover of its own: the button default
    const plain = exported(site([frame([ground(), label({ link: undefined, role: 'cta' })])]))
    expect(plain.el('btn')!.classList.contains('gl-hb')).toBe(true)
    // a badge (a label that is not a call to action) stays a plain element
    const badge = exported(
      site([frame([ground(), label({ link: undefined, role: 'label', text: 'New' })])]),
    )
    expect(badge.el('btn')!.tagName).toBe('DIV')
  })

  it('a card with one destination is clickable as a whole', () => {
    const pic = createImage({
      id: 'pic',
      x: 0,
      y: 0,
      width: 300,
      height: 300,
      link: { page: 'two' },
    })
    const name = createText({
      id: 'name',
      x: 0,
      y: 0,
      width: 200,
      height: 24,
      text: 'Linen Tea Towel',
      link: { page: 'two' },
    })
    const price = createText({ id: 'price', x: 0, y: 0, width: 60, height: 24, text: '$18' })
    const row = frame([name, price], {
      id: 'row',
      height: 24,
      autoLayout: al({ direction: 'row', padding: { t: 0, r: 0, b: 0, l: 0 } }),
    })
    const buy = frame([ground(), label({ link: undefined, role: 'cta', text: 'Add to cart' })], {
      id: 'buy',
    })
    const card = frame([pic, row, buy], {
      id: 'card',
      height: 420,
      autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 0 } }),
    })
    const { el, dom, html } = exported(site([card]))
    expect(el('card')!.hasAttribute('data-gl-card')).toBe(true)
    // one link, the title, stretched over the card; the picture's same link folded into it
    const links = el('card')!.querySelectorAll('a[href]')
    expect(links).toHaveLength(1)
    expect(el('name')!.classList.contains('gl-stretch')).toBe(true)
    expect(el('pic')!.tagName).toBe('DIV')
    expect(el('row')!.classList.contains('gl-thru')).toBe(true)
    expect(html).toContain('.gl-stretch::after{content:"";position:absolute;inset:0')
    // the button inside stays above it, its own control; nothing interactive nested
    expect(el('buy')!.tagName).toBe('BUTTON')
    expect(el('buy')!.classList.contains('gl-above')).toBe(true)
    expect(dom.querySelector('a button, button a, a a')).toBeNull()
    // the card lifts as a whole
    expect(el('card')!.classList.contains('gl-hc')).toBe(true)
    // a card placed on its row by constraints keeps its place: the card's rule yields to it
    expect(html).toContain(':where([data-gl-card]){position:relative;')
    // two destinations: no card
    const other = createText({
      id: 'other',
      x: 0,
      y: 0,
      width: 200,
      height: 24,
      text: 'Care',
      link: { url: 'https://example.com' },
    })
    const two = exported(site([frame([pic, name, other], { id: 'card', height: 420 })]))
    expect(two.el('card')!.hasAttribute('data-gl-card')).toBe(false)
  })

  it('a frame with a hover of its own round one destination is clickable as a whole', () => {
    const title = createText({
      id: 'title',
      x: 0,
      y: 0,
      width: 300,
      height: 24,
      text: 'Friday screening',
    })
    const more = createText({
      id: 'more',
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      text: 'Tickets',
      link: { page: 'two' },
    })
    // its ground inside a frame that covers it, as converted templates draw cards
    const inner = frame([ground({ width: 340, height: 200 }), title, more], {
      id: 'inner',
      width: 340,
      height: 200,
    })
    const card = frame([inner], {
      id: 'card',
      width: 340,
      height: 200,
      animations: [fx('hover-lift', 'hover')],
      autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 0 } }),
    })
    const { el, timeline } = exported(site([card]))
    expect(el('card')!.hasAttribute('data-gl-card')).toBe(true)
    expect(el('more')!.classList.contains('gl-stretch')).toBe(true)
    // its lift listens on the link: the whole card answers, and keyboard focus too
    expect(timeline.hover[0].id).toBe('card')
    expect(timeline.hover[0].on).toEqual(['more'])
  })

  it("a frame's hover listens on the one link it holds", () => {
    const more = createText({
      id: 'more',
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      text: 'Tickets',
      link: { page: 'two' },
    })
    const other = createText({
      id: 'other',
      x: 0,
      y: 0,
      width: 300,
      height: 20,
      text: 'Doors at seven',
    })
    // a section's size: not a card
    const row = frame([other, more], {
      id: 'row',
      width: 1280,
      height: 400,
      animations: [fx('hover-lift', 'hover')],
    })
    const { el, timeline } = exported(site([row]))
    expect(el('row')!.hasAttribute('data-gl-card')).toBe(false)
    expect(timeline.hover[0].on).toEqual(['more'])
  })

  it('a button with a margin round its plate, or in a frame of its own, is one link', () => {
    const plate = ground({ x: 4, y: 4, width: 292, height: 52 })
    const inset = exported(
      site([frame([plate, label({ animations: [fx('hover-fill', 'hover')] })])]),
    )
    expect(inset.el('btn')!.tagName).toBe('A')
    expect(inset.el('btn')!.querySelector('[data-motion-part="hover-fill"]')).not.toBeNull()
    const inner = frame([ground(), label()], { id: 'inner' })
    const { el, timeline } = exported(
      site([frame([inner], { id: 'wrap', animations: [fx('hover-fill', 'hover')] })]),
    )
    expect(el('wrap')!.tagName).toBe('A')
    expect(el('wrap')!.querySelectorAll('a')).toHaveLength(0)
    expect(timeline.hover[0].id).toBe('wrap')
  })

  it("a press on a card's link plays on the card", () => {
    const pic = createImage({ id: 'pic', x: 0, y: 0, width: 100, height: 90 })
    const name = createText({
      id: 'name',
      x: 0,
      y: 0,
      width: 200,
      height: 24,
      text: 'Hill tomatoes',
    })
    const view = createText({
      id: 'view',
      x: 0,
      y: 0,
      width: 80,
      height: 20,
      text: 'View box',
      link: { page: 'two' },
      animations: [fx('tap-press', 'hover')],
    })
    const text = frame([name, view], {
      id: 'text',
      height: 60,
      autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 0 } }),
    })
    const row = frame([pic, text], {
      id: 'row',
      height: 100,
      autoLayout: al({ direction: 'row', padding: { t: 0, r: 0, b: 0, l: 0 } }),
    })
    const { el, timeline } = exported(site([row]))
    expect(el('row')!.hasAttribute('data-gl-card')).toBe(true)
    expect(el('view')!.classList.contains('gl-stretch')).toBe(true)
    // the press scales the card, on the link's press: a scaled link would hold its ::after
    const step = timeline.hover.find((s: { effect: string }) => s.effect === 'tap-press')
    expect(step.id).toBe('row')
    expect(step.on).toEqual(['view'])
  })

  it('a frame with nothing of its own to point at lets the pointer through to the link under it', () => {
    // a logo placed on the bar, under the menu's row that spans the bar
    const logo = {
      ...createText({
        id: 'logo',
        x: 470,
        y: 28,
        width: 500,
        height: 40,
        text: 'Afterlight',
        link: { page: 'two' },
      }),
      layout: { absolute: true },
    }
    const item = createText({
      id: 'item',
      x: 0,
      y: 0,
      width: 90,
      height: 18,
      text: 'Walks',
      link: { page: 'two' },
    })
    const menu = frame([item], {
      id: 'menu',
      width: 1280,
      height: 18,
      autoLayout: al({ direction: 'row' }),
    })
    const lift = frame([createText({ id: 'note', text: 'Hi' })], {
      id: 'lift',
      animations: [fx('hover-lift', 'hover')],
    })
    const bar = frame([logo, menu, lift], {
      id: 'bar',
      width: 1440,
      height: 110,
      responsive: { phone: { collapse: true } },
    })
    const { el, html } = exported(site([bar]))
    // the menu it turns into on a phone keeps its box
    expect(el('bar')!.querySelector(':scope > details.al-menu')).not.toBeNull()
    expect(html).toContain('.gl-pass>:not(.al-in,.gl-pass)')
    expect(el('menu')!.classList.contains('gl-pass')).toBe(true)
    expect(el('bar')!.classList.contains('gl-pass')).toBe(true)
    // what it holds still takes the pointer; a frame with a hover of its own keeps its box
    expect(el('lift')!.classList.contains('gl-pass')).toBe(false)
    expect(html).toContain('.gl-pass,.gl-pass>.al-in{pointer-events:none}')
    // a painted frame keeps its box
    const painted = exported(
      site([frame([ground(), label({ link: undefined }), createText({ id: 't2', text: 'More' })])]),
    )
    expect(painted.el('btn')!.classList.contains('gl-pass')).toBe(false)
  })

  it("a nav link whose state shows no change on hover gets its kind's default", () => {
    const nav = createText({
      id: 'nav',
      text: 'Routines',
      link: { page: 'two' },
      navState: { style: 'weight', active: false, color: '#E2E8DC' },
    } as never)
    const pill = createText({
      id: 'pill',
      text: 'Visit',
      link: { page: 'two' },
      navState: { style: 'pill', active: false, color: '#E2E8DC' },
    } as never)
    const { el } = exported(site([nav, pill]))
    expect(el('nav')!.classList.contains('gl-ht')).toBe(true)
    expect(el('pill')!.classList.contains('gl-ht')).toBe(false)
  })

  it('a link on a run of text gets the text-link hover, inline in its sentence', () => {
    const text = createText({ id: 'contact', text: 'Write to hello@example.com today' })
    ;(text as unknown as Record<string, unknown>).paragraphs = [
      {
        runs: [
          { text: 'Write to ' },
          { text: 'hello@example.com', href: 'mailto:hello@example.com' },
          { text: ' today' },
        ],
      },
    ]
    const { el, html } = exported(site([text]))
    const run = el('contact')!.querySelector<HTMLElement>('a[data-run]')!
    expect(run.getAttribute('href')).toBe('mailto:hello@example.com')
    expect(run.style.display).toBe('inline')
    expect(run.classList.contains('gl-hr')).toBe(true)
    expect(html).toContain('.gl-hr:is(:hover,:focus-visible)')
  })
})
