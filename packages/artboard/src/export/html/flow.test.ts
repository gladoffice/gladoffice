// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, AutoLayout, CanvasElement, GroupElement, Insets } from '../../types'
import { setOverride } from '../../layout/breakpoints'
import {
  createDocument,
  createImage,
  createLine,
  createShape,
  createText,
} from '../../utils/factory'
import { buildHtmlFiles } from './bundle'
import { schemeExport } from './scheme'
import { contrastRatio } from '../../utils/color'
import { MENU_SOURCE } from './links'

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
  if (auto)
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

describe('flow export (docs/spec/auto-layout.md, CSS export)', () => {
  it('an auto-layout group exports as flex', () => {
    const html = page(
      site([
        group('row', [createShape({ id: 'a' }), createShape({ id: 'b' })], { autoLayout: al() }),
      ]),
    )
    expect(html).toContain('display:flex;flex-direction:row;column-gap:calc(24 * var(--s, 1px))')
    expect(html).toContain('al-in')
    expect(html).not.toContain('artboard-scale" style="transform')
  })

  it('a flipped picture is mirrored in the box it covers', () => {
    const pic = createImage({ id: 'pic', src: 'photo.webp', width: 400, height: 300, cropX: 0.2 })
    const drawn = (more: object) => {
      const doc = new DOMParser().parseFromString(
        page(site([group('row', [{ ...pic, ...more }], { autoLayout: al() })])),
        'text/html',
      )
      const { transform, objectPosition } =
        doc.querySelector<HTMLElement>('[data-el-id="pic"] img')!.style
      return { transform, objectPosition }
    }
    expect(drawn({})).toEqual({ transform: 'none', objectPosition: '20% 50%' })
    expect(drawn({ flipH: true })).toEqual({
      transform: 'scale(-1, 1)',
      objectPosition: '20% 50%',
    })
  })

  it('fill exports as flex-grow', () => {
    const a = { ...createShape({ id: 'a' }), layout: { width: 'fill' as const, grow: 3 } }
    const html = page(site([group('row', [a], { autoLayout: al() })]))
    expect(html).toMatch(/<div[^>]*data-el-id="a"[^>]*flex: ?3 1 0px/)
  })

  it('height fill on a column exports as flex-grow', () => {
    const fill = { height: 'fill' as const, grow: 2 }
    const shape = { ...createShape({ id: 'a', height: 70 }), layout: fill }
    const words = { ...createText({ id: 't', text: 'Words' }), layout: fill }
    const html = (layout: object, children: CanvasElement[] = [shape, words]) =>
      page(site([group('col', children, { autoLayout: al({ direction: 'column' }), layout })]))
    const card = html({ height: 'fixed' })
    expect(card).toMatch(/<div[^>]*data-el-id="a"[^>]*flex: ?2 0 0px/)
    expect(card).toMatch(/<div[^>]*data-el-id="t"[^>]*flex: ?2 0 auto/)
    const hug = { height: 'hug' }
    expect(html(hug, [shape])).toMatch(/<div[^>]*data-el-id="a"[^>]*flex: ?2 0 70px/)
    // beside a filling text the picture keeps its height, as on the canvas
    expect(html(hug)).toMatch(/<div[^>]*data-el-id="a"[^>]*flex: ?0 0 70px/)
    expect(html(hug)).toMatch(/<div[^>]*data-el-id="t"[^>]*flex: ?2 0 auto/)
  })

  it('a fixed box in a column never outgrows its line less its side margins', () => {
    const a = {
      ...createShape({ id: 'a', width: 800 }),
      layout: { width: 'fixed' as const, margin: { t: 0, r: 0, b: 0, l: 460 } },
    }
    const b = { ...createShape({ id: 'b', width: 800 }), layout: { width: 'fixed' as const } }
    const html = page(site([group('col', [a, b], { autoLayout: al({ direction: 'column' }) })]))
    expect(html).toMatch(
      /<div[^>]*data-el-id="a"[^>]*max-width: ?calc\(100% - calc\(460 \* var\(--s, 1px\)\)\)/,
    )
    expect(html).toMatch(/<div[^>]*data-el-id="b"[^>]*max-width: ?100%/)
  })

  it('right-to-left pages mirror every inline-direction spacing', () => {
    // a padding's and a margin's `l` is the start side: the right of an Arabic page
    const t = {
      ...createText({ id: 't', text: 'مرحبا بكم في معرض الكتاب السنوي', width: 400 }),
      layout: { width: 'fixed' as const, margin: { t: 0, r: 0, b: 0, l: 30 } },
    }
    const row = setOverride(
      group('row', [t], { autoLayout: al({ padding: { t: 10, r: 20, b: 10, l: 80 } }) }),
      'phone',
      {
        autoLayout: { padding: { t: 10, r: 0, b: 10, l: 16 } },
      },
    )
    const html = page(site([row]))
    expect(html).toContain('dir="rtl"')
    const s = (n: number) => `calc(${n} * var(--s, 1px))`
    expect(html).toContain(`padding:${s(10)} ${s(80)} ${s(10)} ${s(20)}`)
    expect(html).toMatch(
      /<div[^>]*data-el-id="t"[^>]*margin: ?0px calc\(30 \* var\(--s, 1px\)\) 0px 0px/,
    )
    expect(html).toContain(
      `[data-el-id="row"]>.al-in{padding:${s(10)} ${s(16)} ${s(10)} 0px!important}`,
    )
  })

  it('a narrower child at the start of a right-to-left column moves in from the right on a wide window', () => {
    const t = {
      ...createText({ id: 't', text: 'مرحبا بكم في معرض الكتاب السنوي', width: 1200 }),
      layout: { width: 'fixed' as const, margin: { t: 0, r: 0, b: 0, l: 80 } },
    }
    const html = page(
      site([
        group('col', [t], {
          autoLayout: al({ direction: 'column', padding: { t: 0, r: 0, b: 0, l: 0 } }),
          layout: { width: 'fill' },
        }),
      ]),
    )
    // the start margin (right) widens with the window; the left stays
    expect(html).toMatch(
      /<div[^>]*data-el-id="t"[^>]*margin: ?0px calc\(calc\(80 \* var\(--s, 1px\)\) \+ max\(0px, calc\(50% - 720px\)\)\) 0px 0px/,
    )
  })

  it('a ratio box takes its height from its ratio alone, never from its content', () => {
    const a = {
      ...createShape({ id: 'a', width: 1440, height: 32 }),
      layout: { width: 'fill' as const, height: 'ratio' as const },
    }
    const html = page(site([group('col', [a], { autoLayout: al({ direction: 'column' }) })]))
    expect(html).toMatch(
      /<div[^>]*data-el-id="a"[^>]*aspect-ratio: ?1440 \/ 32;[^>]*min-height: ?0px/,
    )
  })

  it('text under 12 px reads at least 12 px below 390 px and as designed from 390 px up', () => {
    const small = {
      ...createText({ id: 's', text: 'Fine print', fontSize: 11 }),
      layout: { width: 'fill' as const },
    }
    const shrunk = setOverride(
      {
        ...createText({ id: 'p', text: 'Phone label', fontSize: 14 }),
        layout: { width: 'fill' as const },
      },
      'phone',
      { fontSize: 10 },
    )
    const body = {
      ...createText({ id: 'b', text: 'Body', fontSize: 16 }),
      layout: { width: 'fill' as const },
    }
    const html = page(
      site([group('col', [small, shrunk, body], { autoLayout: al({ direction: 'column' }) })]),
    )
    expect(html).toContain('@media (max-width:389.98px){.al-page{--fmin:12px}}')
    expect(html).toMatch(
      /data-el-id="s"[^]*?font-size: ?max\(var\(--fmin, ?0px\), ?calc\(11 \* var\(--fu, ?1px\)\)\)/,
    )
    expect(html).toMatch(
      /data-el-id="p"[^]*?font-size: ?max\(var\(--fmin, ?0px\), ?calc\(14 \* var\(--fu, ?1px\)\)\)/,
    )
    expect(html).toMatch(/data-el-id="b"[^]*?font-size: ?calc\(16 \* var\(--fu, ?1px\)\)/)
  })

  it("a breakpoint's text size never computes under its designed size", () => {
    // 12 / 14 = 0.857142…: rounded down to 0.8571 the phone size read 11.9994 px
    const label = setOverride(
      {
        ...createText({ id: 'l', text: 'TIME', fontSize: 14 }),
        layout: { width: 'fill' as const },
      },
      'phone',
      { fontSize: 12 },
    )
    const html = page(site([group('col', [label], { autoLayout: al({ direction: 'column' }) })]))
    const fu = [...html.matchAll(/\[data-el-id="l"\]\{[^}]*--fu: ?([0-9.]+)px/g)].map((m) =>
      Number(m[1]),
    )
    expect(fu.length).toBeGreaterThan(0)
    for (const k of fu) expect(14 * k).toBeGreaterThanOrEqual(12)
  })

  it('a section picture under its text shows whole above the text on a phone', () => {
    const fullBleed = { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } } as const
    const ground = {
      ...createShape({ id: 'ground', x: 0, y: 0, width: 1440, height: 760 }),
      layout: fullBleed,
    }
    const photo = {
      ...createImage({ src: 'photo.webp', id: 'photo', x: 0, y: 0, width: 1440, height: 760 }),
      cropX: 0.7,
      layout: fullBleed,
    }
    const title = {
      ...createText({ id: 'title', text: 'A whole world' }),
      layout: { width: 'fill' as const },
    }
    const hero = group('hero', [ground, photo, title], {
      height: 760,
      autoLayout: al({ direction: 'column', padding: { t: 40, r: 20, b: 40, l: 20 } }),
      layout: { width: 'fill', height: 'hug' },
    })
    const html = page(site([hero]))
    const phone = html.slice(html.indexOf('@media (max-width:639.98px){'))
    // the picture: a band at the top in its design proportions (at least half its width high)
    expect(phone).toContain(
      '[data-el-id="photo"]{bottom:auto!important;height:auto!important;aspect-ratio:1440 / 760!important}',
    )
    // the text starts under the band
    expect(phone).toContain(
      '[data-el-id="hero"]>.al-in{padding-top:calc(calc(40 * var(--s, 1px)) + 52.7778%)!important}',
    )
    // under the text the picture as before: the same crop, the ground behind it hidden
    expect(phone).toMatch(
      /\[data-el-id="hero"\]>\.al-in::before\{content:""!important;position:absolute!important;inset:0!important;background:url\("[^"]*photo\.webp"\) 70% 50% \/ cover no-repeat!important\}/,
    )
    expect(phone).toContain('[data-el-id="ground"]{visibility:hidden!important}')
    // desktop and tablet keep the design
    expect(html.slice(0, html.indexOf('@media (max-width:639.98px){'))).not.toContain(
      '::before{content:""',
    )
  })

  it('a section picture under the menu stays the ground on a phone', () => {
    const fullBleed = { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } } as const
    const photo = {
      ...createImage({ src: 'photo.webp', id: 'photo', x: 0, y: 0, width: 1440, height: 760 }),
      layout: fullBleed,
    }
    const nav = setOverride(
      group(
        'nav',
        [createText({ id: 'home', text: 'Home', link: { kind: 'url', url: '#' } } as never)],
        { autoLayout: al() },
      ),
      'phone',
      { collapse: true },
    )
    const hero = group('hero', [photo, nav], {
      height: 760,
      autoLayout: al({ direction: 'column' }),
      layout: { width: 'fill', height: 'hug' },
    })
    expect(page(site([hero]))).not.toContain('[data-el-id="photo"]{bottom:auto')
  })

  it('breakpoint overrides become media rules', () => {
    const row = setOverride(
      group('row', [createShape({ id: 'a' })], { autoLayout: al() }),
      'phone',
      {
        autoLayout: { direction: 'column' },
      },
    )
    const html = page(site([row]))
    expect(html).toMatch(
      /@media \(max-width:639\.98px\)\{\n[^}]*\[data-el-id="row"\]>\.al-in\{flex-direction:column!important/,
    )
  })

  it('orders at a breakpoint start at 0, so grounds and the page texture stay behind a section moved first', () => {
    const a = group('a', [createText({ id: 'a-t', text: 'A' })], {
      autoLayout: al({ direction: 'column' }),
    })
    const b = setOverride(
      group('b', [createText({ id: 'b-t', text: 'B' })], {
        autoLayout: al({ direction: 'column' }),
      }),
      'phone',
      { order: -5 },
    )
    const html = page(site([a, b]))
    const phone = html.slice(html.indexOf('@media (max-width:639.98px){'))
    expect(phone).toMatch(/\[data-el-id="b"\]\{[^}]*order:0!important/)
    expect(phone).toMatch(/\[data-el-id="a"\]\{[^}]*order:5!important/)
    expect(phone).not.toMatch(/order:-/)
    // Tab goes in the order shown, only where it changes
    expect(phone).toContain('.al-page{reading-flow:flex-visual!important}')
    expect(page(site([a]))).not.toContain('reading-flow')
  })

  it("a link's focus ring shows on any ground, inside a swipe row's card", () => {
    const card = createText({ id: 'card', text: 'A', link: { url: 'https://example.com' } })
    const row = setOverride(
      group('row', [card], { autoLayout: al({ direction: 'row' }) }),
      'phone',
      { autoLayout: { swipe: true } },
    )
    const html = page(site([row]))
    expect(html).toMatch(/ :focus-visible[^{]*\{outline:2px solid #000;[^}]*#fff/)
    expect(html.slice(html.indexOf('@media (max-width:639.98px){'))).toMatch(
      /\[data-el-id="row"\]>\.al-in>:focus-visible::after\{[^}]*outline-offset:-4px!important/,
    )
  })

  it("a panel behind a row's column follows the column where the row stacks", () => {
    const panel = {
      ...createShape({
        id: 'panel',
        x: 720,
        y: 0,
        width: 720,
        height: 600,
        shapeId: 'rect',
        fill: '#274d62',
      }),
      layout: { absolute: true, constraints: { h: 'scale' as const, v: 'scale' as const } },
    }
    const col = (id: string, x: number, color: string) =>
      group(
        id,
        [createText({ id: `${id}-t`, x: 0, y: 0, width: 600, height: 40, text: 'Words', color })],
        {
          x,
          y: 10,
          width: 660,
          height: 580,
          autoLayout: al({ direction: 'column' }),
        },
      )
    const row = setOverride(
      group('row', [col('left', 20, '#111111'), col('right', 740, '#ffffff')], {
        height: 600,
        autoLayout: al(),
      }),
      'phone',
      { autoLayout: { direction: 'column' } },
    )
    const sec = group('sec', [panel, row], {
      height: 600,
      autoLayout: al({ direction: 'column', padding: { t: 0, r: 0, b: 0, l: 0 } }),
    })
    const html = page(site([sec]))
    const dom = new DOMParser().parseFromString(html, 'text/html')
    // the right column carries the panel's colour, shown where the row stacks
    const ground = dom.querySelector<HTMLElement>('[data-el-id="right"] > [data-gl-col]')
    expect(ground?.getAttribute('style')).toMatch(/background-color:#274d62/i)
    // a column with padding of its own is as wide as its ground; a bare text gets some room
    expect(ground?.getAttribute('style')).toContain('inset:0')
    expect(dom.querySelector('[data-el-id="left"] > [data-gl-col]')).toBeNull()
    const phone = html.slice(html.indexOf('@media (max-width:639.98px){'))
    expect(phone).toMatch(/\[data-el-id="right"\]>\[data-gl-col\]\{display:block!important/)
    expect(phone).toMatch(/\[data-el-id="panel"\]\{display:none!important/)
    // and nowhere wider
    expect(html.slice(0, html.indexOf('@media (max-width:639.98px){'))).not.toMatch(
      /\[data-gl-col\]\{display:block/,
    )
  })

  it("a card's paper inside its border stays a panel where the card's buttons stack", () => {
    const cons = { h: 'left-right' as const, v: 'top-bottom' as const }
    const card = (inset: number) => {
      const paper = {
        ...createShape({
          id: 'paper',
          x: inset,
          y: 4,
          width: 580 - 2 * inset,
          height: 392,
          shapeId: 'rect',
          fill: '#fffdf9',
        }),
        layout: { absolute: true, constraints: cons },
      }
      const words = createText({
        id: 'words',
        x: 40,
        y: 36,
        width: 300,
        height: 40,
        text: 'Words',
        color: '#111111',
      })
      const buttons = setOverride(
        group('buttons', [createShape({ id: 'b1' }), createShape({ id: 'b2' })], {
          x: 40,
          y: 200,
          width: 500,
          height: 60,
          autoLayout: al(),
        }),
        'phone',
        { autoLayout: { direction: 'column' } },
      )
      return group('card', [paper, words, buttons], {
        width: 580,
        height: 400,
        autoLayout: al({ direction: 'column', padding: { t: 36, r: 40, b: 36, l: 40 } }),
      })
    }
    expect(page(site([card(4)]))).not.toMatch(/data-gl-col|\[data-el-id="paper"\]\{display:none/)
    // a panel under the lower part only is not under what stands above it
    const low = card(4) as GroupElement
    low.children[0] = { ...low.children[0]!, y: 50, height: 346 }
    expect(page(site([low]))).toMatch(/\[data-el-id="paper"\]\{display:none/)
    // set in further than the phone's padding: closer to the edges, the text still on it
    const narrow = (padding: Insets) =>
      page(site([setOverride(card(30) as GroupElement, 'phone', { autoLayout: { padding } })]))
        .split('@media (max-width:639.98px){')
        .at(-1)
    expect(narrow({ t: 36, r: 20, b: 36, l: 20 })).toMatch(
      /\[data-el-id="paper"\]\{inset:4px 10px 4px 10px!important/,
    )
    expect(narrow({ t: 36, r: 20, b: 36, l: 20 })).not.toMatch(/data-gl-col/)
  })

  it("a panel's colour reaches past a text that stands on it alone", () => {
    const panel = {
      ...createShape({
        id: 'panel',
        x: 0,
        y: 0,
        width: 700,
        height: 300,
        shapeId: 'ellipse',
        fill: '#274d62',
      }),
      layout: { absolute: true },
    }
    const words = createText({ id: 'words', x: 100, y: 100, width: 400, height: 40, text: 'Words' })
    const row = setOverride(
      group(
        'row',
        [panel, words, createShape({ id: 'art', x: 740, y: 0, width: 600, height: 300 })],
        { height: 300, autoLayout: al() },
      ),
      'phone',
      { autoLayout: { direction: 'column' } },
    )
    const dom = new DOMParser().parseFromString(page(site([row])), 'text/html')
    const ground = dom.querySelector('[data-el-id="words"] > [data-gl-col]')
    expect(ground?.getAttribute('style')).toContain('inset:-6px -12px')
  })

  it('a tilted or shaped panel follows its column too', () => {
    const panel = {
      ...createShape({
        id: 'panel',
        x: 720,
        y: 0,
        width: 720,
        height: 600,
        shapeId: 'ticket',
        fill: '#274d62',
      }),
      rotation: 2,
      layout: { absolute: true, constraints: { h: 'scale' as const, v: 'scale' as const } },
    }
    const col = (id: string, x: number) =>
      group(
        id,
        [
          createText({
            id: `${id}-t`,
            x: 0,
            y: 0,
            width: 600,
            height: 40,
            text: 'Words',
            color: '#ffffff',
          }),
        ],
        {
          x,
          y: 10,
          width: 660,
          height: 580,
          autoLayout: al({ direction: 'column' }),
        },
      )
    const row = setOverride(
      group('row', [col('left', 20), col('right', 740)], { height: 600, autoLayout: al() }),
      'phone',
      {
        autoLayout: { direction: 'column' },
      },
    )
    const sec = group('sec', [panel, row], {
      height: 600,
      autoLayout: al({ direction: 'column', padding: { t: 0, r: 0, b: 0, l: 0 } }),
    })
    const dom = new DOMParser().parseFromString(page(site([sec])), 'text/html')
    expect(
      dom.querySelector('[data-el-id="right"] > [data-gl-col]')?.getAttribute('style'),
    ).toMatch(/background-color:#274d62/i)
  })

  it("a panel never paints a column that lies on a nearer frame's own ground", () => {
    const panel = {
      ...createShape({
        id: 'paper',
        x: 60,
        y: 0,
        width: 1320,
        height: 900,
        shapeId: 'rect',
        fill: '#edf0e8',
      }),
      layout: {
        absolute: true,
        constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
      },
    }
    const ground = {
      ...createShape({
        id: 'band-ground',
        x: 0,
        y: 0,
        width: 1440,
        height: 300,
        shapeId: 'rect',
        fill: '#255485',
      }),
      layout: {
        absolute: true,
        constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
      },
    }
    const cols = setOverride(
      group(
        'cols',
        [
          createText({
            id: 'on-band',
            x: 0,
            y: 0,
            width: 600,
            height: 40,
            text: 'Words',
            color: '#edf0e8',
          }),
        ],
        {
          x: 80,
          y: 40,
          width: 1280,
          height: 200,
          autoLayout: al(),
        },
      ),
      'phone',
      { autoLayout: { direction: 'column' } },
    )
    const band = group('band', [ground, cols], {
      y: 500,
      height: 300,
      autoLayout: al({ direction: 'column', padding: { t: 40, r: 0, b: 0, l: 0 } }),
    })
    const sec = group('sec', [panel, band], {
      height: 900,
      autoLayout: al({ direction: 'column', padding: { t: 500, r: 0, b: 0, l: 0 } }),
    })
    const html = page(site([sec]))
    expect(html).not.toMatch(/data-scheme-owner="paper"/)
  })

  it("a panel never paints a text drawn on a card's own inset ground", () => {
    const panel = setOverride(
      {
        ...createShape({
          id: 'band',
          x: 0,
          y: 0,
          width: 1440,
          height: 600,
          shapeId: 'rect',
          fill: '#dde5d3',
        }),
        layout: { absolute: true, constraints: { h: 'scale' as const, v: 'scale' as const } },
      },
      'tablet',
      { hidden: true },
    )
    const cardBg = {
      ...createShape({
        id: 'card-bg',
        x: 0,
        y: 25,
        width: 1280,
        height: 250,
        shapeId: 'rounded-rect',
        fill: '#fffdf9',
      }),
      layout: {
        absolute: true,
        constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
      },
    }
    const t = (id: string, y: number) =>
      createText({ id, x: 50, y, width: 400, height: 30, text: 'Words', color: '#2f4a3a' })
    const card = group('card', [cardBg, t('on-card', 60), t('on-card-2', 200)], {
      x: 80,
      y: 200,
      width: 1280,
      height: 280,
      autoLayout: al({ direction: 'column' }),
    })
    const sec = group('sec', [panel, card], {
      height: 600,
      autoLayout: al({ direction: 'column', padding: { t: 200, r: 80, b: 0, l: 80 } }),
    })
    expect(page(site([sec]))).not.toMatch(/data-scheme-owner="band"/)
  })

  it('a page-level panel hidden at a breakpoint follows the columns lying wholly on it', () => {
    const panel = setOverride(
      {
        ...createShape({
          id: 'dark-field',
          x: 0,
          y: 400,
          width: 1440,
          height: 800,
          shapeId: 'rect',
          fill: '#164236',
        }),
        layout: { absolute: true, constraints: { h: 'left' as const, v: 'top' as const } },
      },
      'tablet',
      { hidden: true },
    )
    const t = (id: string, y: number, color: string) =>
      createText({ id, x: 0, y, width: 600, height: 40, text: 'Words', color })
    const top = group('top', [t('on-page', 0, '#164236')], {
      x: 40,
      y: 40,
      width: 1360,
      height: 100,
      autoLayout: al({ direction: 'column' }),
    })
    const low = group('low', [t('on-field', 0, '#ffffff')], {
      x: 40,
      y: 600,
      width: 1360,
      height: 100,
      autoLayout: al({ direction: 'column' }),
    })
    const sec = group('sec', [top, low], {
      height: 1200,
      autoLayout: al({ direction: 'column', padding: { t: 40, r: 40, b: 0, l: 40 } }),
    })
    const html = page(site([panel, sec]))
    const dom = new DOMParser().parseFromString(html, 'text/html')
    expect(dom.querySelector('[data-el-id="low"] > [data-gl-col]')?.getAttribute('style')).toMatch(
      /background-color:#164236/i,
    )
    // the section is partly on the page's own colour: neither it nor its first column takes the panel's
    expect(dom.querySelector('[data-el-id="sec"] > [data-gl-col]')).toBeNull()
    expect(dom.querySelector('[data-el-id="top"] > [data-gl-col]')).toBeNull()
    const tablet = html.slice(html.indexOf('@media (max-width:1023.98px){'))
    expect(tablet).toMatch(/\[data-el-id="low"\]>\[data-gl-col\]\{display:block!important/)
  })

  it('a hug group with only absolute children exports its design aspect ratio', () => {
    const pic = {
      ...createImage({ id: 'pic', width: 1440, height: 960, src: '' }),
      layout: {
        absolute: true,
        constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
      },
    }
    const section = setOverride(
      group('s', [pic], {
        height: 960,
        autoLayout: al({ direction: 'column', padding: { t: 0, r: 0, b: 0, l: 0 } }),
        layout: { width: 'fill', height: 'hug', minHeight: 960 },
      }),
      'tablet',
      { layout: { minHeight: 0 } },
    )
    const html = page(site([section]))
    expect(html).toMatch(/<div[^>]*data-el-id="s"[^>]*aspect-ratio: ?1440 \/ 960/)
    // the floor goes at tablet, the proportions stay
    expect(html).toMatch(
      /@media \(max-width:1023\.98px\)\{[^@]*\[data-el-id="s"\]\{min-height:0px!important\}/,
    )
    // a group with content in flow hugs it
    const t = createText({ id: 't', text: 'Hello' })
    const html2 = page(
      site([
        group('s2', [pic, t], {
          autoLayout: al({ direction: 'column' }),
          layout: { width: 'fill', height: 'hug' },
        }),
      ]),
    )
    expect(html2).not.toMatch(/<div[^>]*data-el-id="s2"[^>]*aspect-ratio/)
  })

  it('a hug group of only lines exports its design height', () => {
    const rule = {
      ...createLine({ id: 'rule', width: 1440, height: 2 }),
      layout: {
        absolute: true,
        constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
      },
    }
    const html = page(
      site([
        group('r', [rule], {
          height: 2,
          autoLayout: al({ direction: 'column', padding: { t: 0, r: 0, b: 0, l: 0 } }),
          layout: { width: 'fill', height: 'hug' },
        }),
      ]),
    )
    expect(html).toMatch(/<div[^>]*data-el-id="r"[^>]*height: ?2px/)
    expect(html).not.toMatch(/<div[^>]*data-el-id="r"[^>]*aspect-ratio/)
  })

  it('a collapsed nav exports a details menu', () => {
    const link = (id: string) => ({
      ...createText({ id, text: id, role: 'nav' }),
      link: { page: doc.pages[0]!.id },
    })
    const doc = site([])
    const nav = setOverride(
      group('nav', [link('Home'), link('About')], { autoLayout: al() }),
      'tablet',
      { collapse: true },
    )
    doc.pages[0]!.elements = [nav]
    const html = page(doc)
    expect(html).toContain('<details class="al-menu"')
    // a menu only adds rules: scoped to the tablet's own range (the phone states its own)
    expect(html).toMatch(
      /@media \(min-width:640px\) and \(max-width:1023\.98px\)\{[^@]*\[data-el-id="nav"\]>\.al-in\{display:none!important/,
    )
    expect(html).toMatch(
      /@media \(max-width:639\.98px\)\{[^@]*\[data-el-id="nav"\]>\.al-in\{display:none!important/,
    )
  })

  it('an external link in the collapsed menu opens in a new tab, as in the nav', () => {
    const doc = site([])
    const link = (id: string, to: { url: string } | { page: string }) => ({
      ...createText({ id, text: id, role: 'nav' }),
      link: to,
    })
    const links = [
      link('Home', { page: doc.pages[0]!.id }),
      link('Shop', { url: 'https://example.org/shop' }),
    ]
    doc.pages[0]!.elements = [
      setOverride(group('nav', links, { autoLayout: al() }), 'tablet', { collapse: true }),
    ]
    const dom = new DOMParser().parseFromString(page(doc), 'text/html')
    const [home, shop] = [...dom.querySelectorAll<HTMLAnchorElement>('details.al-menu a')]
    expect([shop!.target, shop!.rel]).toEqual(['_blank', 'noopener noreferrer'])
    expect(home!.hasAttribute('target')).toBe(false)
  })

  describe("the collapsed nav's menu (docs/spec/auto-layout.md, Nav)", () => {
    const LIGHT = {
      ground: '#f3f6ee',
      surface: '#ffffff',
      text: '#153e41',
      muted: '#b34132',
      primary: '#153e41',
      accent: '#f3cd4c',
      accent2: '#f3cd4c',
      line: '#153e41',
    }
    const DARK = {
      ground: '#111718',
      surface: '#1f2526',
      text: '#e0eeef',
      muted: '#cab1ac',
      primary: '#6a9497',
      accent: '#f3cd4c',
      accent2: '#f3cd4c',
      line: '#303739',
    }
    /** a bar: a dark ground shape behind a row with a brand and a collapsing run of links */
    function bar(ink: string, ground: string | null) {
      const doc = site([])
      doc.pages[0]!.background = '#F3F6EE'
      const link = (id: string) => ({
        ...createText({ id, text: id, role: 'nav' }),
        color: ink,
        x: 0,
        y: 0,
        width: 80,
        height: 24,
        link: { page: doc.pages[0]!.id },
      })
      const links = setOverride(
        group('links', [link('Home'), link('About')], {
          autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 0 } }),
          x: 880,
          y: 0,
          width: 400,
          height: 24,
          layout: { width: 'fixed', height: 'hug' },
        }),
        'tablet',
        { collapse: true },
      )
      const brand = {
        ...createText({ id: 'brand', text: 'Brand' }),
        color: ink,
        x: 0,
        y: 0,
        width: 200,
        height: 24,
      }
      const row = group('row', [brand, links], {
        autoLayout: al({ justify: 'space-between', padding: { t: 0, r: 0, b: 0, l: 0 } }),
        x: 80,
        y: 40,
        width: 1280,
        height: 24,
        layout: { width: 'fill', height: 'hug' },
      })
      const bg = {
        ...createShape({ id: 'bar-bg' }),
        fill: ground ?? 'transparent',
        x: 0,
        y: 0,
        width: 1440,
        height: 104,
        layout: { absolute: true },
      }
      doc.pages[0]!.elements = [
        group('nav', ground ? [bg, row] : [row], {
          autoLayout: al({ direction: 'column', padding: { t: 40, r: 80, b: 40, l: 80 } }),
          height: 104,
        }),
      ]
      return doc
    }
    const vars = (html: string) => {
      const style = /<details class="al-menu"[^>]*style="([^"]*)"/.exec(html)?.[1] ?? ''
      return Object.fromEntries(
        [...style.matchAll(/(--menu-[a-z]+-[ld]):\s*([^;]+)/g)].map((m) => [
          m[1],
          m[2]!.trim().toLowerCase(),
        ]),
      )
    }
    const withScheme = (doc: ArtboardDocument) =>
      buildHtmlFiles(
        doc,
        'site',
        undefined,
        'en',
        'Pause',
        undefined,
        false,
        'Menu',
        schemeExport({ light: LIGHT, dark: DARK }, 'Switch'),
      ).get('index.html') as string

    it('the menu panel takes the ground its links are drawn on', () => {
      const v = vars(page(bar('#F3F6EE', '#153E41')))
      expect(v['--menu-bg-l']).toBe('#153e41')
      expect(v['--menu-fg-l']).toBe('#f3f6ee')
    })

    it("menu links under 4.5:1 on the panel take the scheme's text on its ground, in both schemes", () => {
      // the links in the page's own ground colour, drawn on a bar the menu cannot reach
      const doc = bar('#F3F6EE', null)
      const v = vars(withScheme(doc))
      for (const k of ['l', 'd'] as const)
        expect(contrastRatio(v[`--menu-fg-${k}`]!, v[`--menu-bg-${k}`]!)).toBeGreaterThanOrEqual(
          4.5,
        )
      expect(v['--menu-fg-l']).toBe(LIGHT.text)
      expect(v['--menu-bg-d']).toBe(DARK.ground)
      // the button keeps the links' own colour: it sits on the bar
      expect(v['--menu-ink-l']).toBe('#f3f6ee')
      // the scheme export leaves the menu's colours as written
      expect(withScheme(doc)).toMatch(/<details class="al-menu" data-scheme-owner="gc-kept"/)
    })

    it('a text kept for its picture follows the scheme where the picture leaves it', () => {
      const doc = site([])
      const pic = setOverride(
        {
          ...createImage({
            id: 'hero-pic',
            x: 0,
            y: 0,
            width: 1440,
            height: 600,
            src: 'data:image/png;base64,AA==',
          }),
          layout: {
            absolute: true,
            constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
          },
        },
        'phone',
        { layout: { absolute: false } },
      )
      const title = {
        ...createText({ id: 'title', x: 80, y: 200, width: 600, height: 60, text: 'Hello' }),
        color: LIGHT.text,
      }
      doc.pages[0]!.elements = [
        group('hero', [pic, title], {
          height: 600,
          autoLayout: al({ direction: 'column', padding: { t: 200, r: 80, b: 40, l: 80 } }),
        }),
      ]
      const html = withScheme(doc)
      // on the picture it keeps its colour in both schemes
      expect(html).toMatch(
        /<div data-el-id="title"[^>]*>\s*<h1 style="[^"]*color: rgb\(21, 62, 65\)/,
      )
      // where the picture is in flow, it is the page's text colour in either scheme
      const phone = html.slice(html.indexOf('@media (max-width:639.98px){'))
      expect(phone).toMatch(/\[data-el-id="title"\][^{]*\{color:var\(--gc-text\)!important/)
      expect(html.slice(0, html.indexOf('@media (max-width:639.98px){'))).not.toMatch(
        /\[data-el-id="title"\][^{]*\{color:var/,
      )
    })

    it("a text in the ground's colour takes the text colour where its picture leaves it", () => {
      const doc = site([])
      doc.pages[0]!.background = LIGHT.ground
      const pic = setOverride(
        {
          ...createImage({
            id: 'hero-pic',
            x: 0,
            y: 0,
            width: 1440,
            height: 600,
            src: 'data:image/png;base64,AA==',
          }),
          layout: {
            absolute: true,
            constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
          },
        },
        'phone',
        { hidden: true },
      )
      const title = {
        ...createText({ id: 'title', x: 80, y: 200, width: 600, height: 60, text: 'Hello' }),
        color: LIGHT.ground,
      }
      const hero = (under: CanvasElement[]) => [
        group('hero', [...under, pic, title], {
          height: 600,
          autoLayout: al({ direction: 'column', padding: { t: 200, r: 80, b: 40, l: 80 } }),
        }),
      ]
      const phone = () => {
        const html = withScheme(doc)
        return html.slice(html.indexOf('@media (max-width:639.98px){'))
      }
      const rule = /\[data-el-id="title"\][^{]*\{color:([^!]*)!important/
      doc.pages[0]!.elements = hero([])
      expect(phone()).toMatch(rule)
      expect(rule.exec(phone())![1]).toBe('var(--gc-text)')
      // on a band of its own colour, which no scheme swaps, it keeps the colour it has
      title.color = LIGHT.text
      const band = {
        ...createShape({ id: 'band', x: 0, y: 0, width: 1440, height: 600, fill: '#f2e8d5' }),
        layout: { absolute: true },
      }
      doc.pages[0]!.elements = hero([band])
      expect(phone()).not.toMatch(rule)
    })

    it('a menu without a scheme falls back to black or white on its panel', () => {
      const v = vars(page(bar('#F3F6EE', null)))
      expect(v['--menu-bg-l']).toBe('#f3f6ee')
      expect(v['--menu-fg-l']).toBe('#111111')
      expect(v['--menu-fg-d']).toBeUndefined()
    })

    it("the menu panel hangs from the nav's inline-end edge and stays inside the window", () => {
      const html = page(bar('#F3F6EE', '#153E41'))
      expect(html).toContain(
        '.al-menu nav{position:absolute;top:auto;inset-inline-start:auto;inset-inline-end:0;',
      )
      expect(html).toMatch(/\.al-menu nav\{[^}]*max-width:calc\(100vw - 32px\)[^}]*overflow-y:auto/)
      expect(html).toMatch(/\.al-menu nav a\{[^}]*min-height:44px/)
      expect(html).toContain('.al-menu nav a:focus-visible{outline:')
      // the hugging run of links is not positioned where it collapses; the row across the bar is
      expect(html).toMatch(
        /@media \(max-width:639\.98px\)\{[^@]*\[data-el-id="links"\]\{position:static!important\}/,
      )
      expect(html).not.toMatch(/\[data-el-id="row"\]\{position:static/)
    })

    it('a group filling a row beside the brand is not across the bar: the panel hangs from the row', () => {
      const doc = bar('#F3F6EE', '#153E41')
      const nav = doc.pages[0]!.elements[0] as unknown as {
        children: { id: string; children: CanvasElement[] }[]
      }
      const row = nav.children.find((c) => c.id === 'row')!
      const links = row.children.find((c) => c.id === 'links')!
      row.children = row.children.map((c) =>
        c.id === 'links'
          ? group('mid', [links], {
              autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 0 } }),
              x: 880,
              width: 400,
              height: 24,
              layout: { width: 'fill', height: 'hug' },
            })
          : c,
      )
      const html = page(doc)
      expect(html).toMatch(
        /@media \(max-width:639\.98px\)\{[^@]*\[data-el-id="mid"\]\{position:static!important\}/,
      )
      expect(html).not.toMatch(/\[data-el-id="row"\]\{position:static/)
      // the bar holding an open menu stacks above what follows it
      expect(html).toContain('.al-page [data-el-id]:has(details.al-menu[open]){z-index:40}')
    })

    it('Esc closes an open menu', () => {
      const html = page(bar('#F3F6EE', '#153E41'))
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const menu = doc.querySelector<HTMLDetailsElement>('details.al-menu')!
      menu.open = true
      new Function('document', MENU_SOURCE)(doc)
      doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(menu.open).toBe(false)
      expect(page(site([createShape({ id: 'a' })]))).not.toContain("e.key!=='Escape'")
    })
  })

  it("links never take the browser's underline or colour", () => {
    const doc = site([])
    const t = {
      ...createText({ id: 'go', text: 'Go', role: 'nav' }),
      link: { page: doc.pages[0]!.id },
    }
    doc.pages[0]!.elements = [group('row', [t], { autoLayout: al() })]
    for (const html of [
      page(doc),
      page({ ...doc, pages: [{ ...doc.pages[0]!, autoLayout: undefined }] }),
    ]) {
      expect(html).toContain(
        'a.artboard-el,a.artboard-el:visited{color:inherit;text-decoration:none}',
      )
      expect(html).toMatch(
        /<a [^>]*class="[^"]*artboard-el[^"]*"[^>]*data-el-id="go"|<a [^>]*data-el-id="go"[^>]*class="[^"]*artboard-el/,
      )
    }
  })

  it('exact layout keeps the fixed export for pages with auto layout', () => {
    const doc = site([group('row', [createShape({ id: 'a' })], { autoLayout: al() })])
    const fixed = buildHtmlFiles(doc, 'site', undefined, 'en', 'Pause', undefined, true).get(
      'index.html',
    ) as string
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
        animation: {
          effect: 'sticky-stack',
          trigger: 'scroll',
          duration: 1000,
          delay: 0,
          order: 0,
        },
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

  it('below desktop only running text hyphenates: a heading keeps its words whole', () => {
    const html = page(
      site([
        createText({ id: 'h', text: 'Where the orange peel lands', role: 'title', fontSize: 64 }),
        createText({
          id: 'b',
          text: 'Running text may hyphenate on a phone, as the page language allows.',
          role: 'body',
          fontSize: 18,
        }),
      ]),
    )
    // every text may break a word that would not fit on its own line; hyphens are for running text
    expect(html).toContain('.al-page [data-el-type="text"]{overflow-wrap:break-word}')
    expect(html).toContain(
      '.al-page [data-el-type="text"].al-run{hyphens:auto;-webkit-hyphens:auto}',
    )
    expect(html).not.toMatch(/\.al-page \[data-el-type="text"\]\{[^}]*hyphens/)
    const dom = new DOMParser().parseFromString(html, 'text/html')
    expect(dom.querySelector('[data-el-id="b"]')?.classList.contains('al-run')).toBe(true)
    expect(dom.querySelector('[data-el-id="h"]')?.classList.contains('al-run')).toBe(false)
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
      animations: [
        { effect: 'infinite-zoom', duration: 12000, delay: 0, trigger: 'loop', order: 0 },
      ],
    })
    const d = new DOMParser().parseFromString(page(site([pic])), 'text/html')
    const clip = d.querySelector<HTMLElement>('[data-el-id="pic"] [data-image-clip]')!
    expect(clip.style.overflow).toBe('hidden')
    const parts = Array.from(clip.querySelectorAll<HTMLElement>(':scope > [data-motion-part]'))
    expect(parts.map((n) => n.getAttribute('data-motion-part'))).toEqual([
      'picture',
      'copy-1',
      'copy-2',
      'copy-3',
      'copy-4',
    ])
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
    createImage({
      id: 'pic',
      width: 600,
      height: 400,
      mask: 'arch',
      borderWidth: 6,
      borderColor: '#ff0000',
      src: PNG,
      ...more,
    })
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
  const maskSvg = (v: string) =>
    decodeURIComponent(/url\("data:image\/svg\+xml,([^"]*)"\)/.exec(v)![1]!)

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

  it("a masked picture resized at a breakpoint takes that breakpoint's outline", () => {
    const html = page(site([setOverride(pic(), 'phone', { width: 300, height: 400 })]))
    const phone = html.slice(html.lastIndexOf('@media (max-width:639.98px){'))
    const rule = /\[data-el-id="pic"\] \[data-image-clip\]\{([^}]*)\}/.exec(phone)
    expect(rule).not.toBeNull()
    const svg = maskSvg(rule![1]!)
    expect(svg).toContain('viewBox="0 0 300 400"')
    // the phone's own border drawing, shown only there
    const d = parse(html)
    const borders = Array.from(
      d.querySelectorAll<SVGElement>('[data-el-id="pic"] svg[data-image-border]'),
    )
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
    const text = {
      ...createText({ id: 'last', x: 0, y: 30, width: 1440, height: 970 }),
      layout: { width: 'fill' as const },
    }
    const sec = group('sec', [text], {
      height: 1240,
      autoLayout: al({ direction: 'column', gap: 0, padding: { t: 30, r: 0, b: 0, l: 0 } }),
      layout: { width: 'fill', height: 'hug', minHeight: 1240 },
    })
    const html = page(site([sec]))
    // the top padding again below (30 of the 240 designed), on desktop only
    expect(html).toMatch(
      /data-el-id="sec"[^>]*>\s*<div style="[^"]*padding:calc\(30 \* var\(--s, 1px\)\) 0px calc\(30 \* var\(--s, 1px\)\) 0px/,
    )
  })

  it('wider than designed, a section spans the window and its content stays centred at the design width', () => {
    const ground = {
      ...createShape({ id: 'gr', x: 0, y: 0, width: 1440, height: 300 }),
      layout: {
        absolute: true,
        constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
      },
    }
    const badge = {
      ...createShape({ id: 'badge', x: 100, y: 20, width: 80, height: 80 }),
      layout: { absolute: true, constraints: { h: 'left' as const, v: 'top' as const } },
    }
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
    const scrim = {
      ...createShape({ id: 'scrim', x: 0, y: 0, width: 980, height: 500 }),
      layout: {
        absolute: true,
        constraints: { h: 'left-right' as const, v: 'top-bottom' as const },
      },
    }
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
    expect(html).toContain(
      'calc(980px + max(0px, calc(100% + calc(460 * var(--s, 1px)) - 1440px)))',
    )
    expect(html).toContain('calc(calc(100 * var(--s, 1px)) + max(0px, calc(100% - 980px)))')
  })

  it('wider than designed, a narrower child of a section with no side padding moves in with the centred content', () => {
    const band = {
      ...createShape({ id: 'band', x: 0, y: 0, width: 1440, height: 200 }),
      layout: { width: 'fill' as const },
    }
    const title = {
      ...createText({ id: 'title2', x: 120, y: 200, width: 600, height: 60 }),
      layout: { margin: { t: 0, r: 0, b: 0, l: 120 } },
    }
    const sec = group('open', [band, title], {
      height: 260,
      autoLayout: al({ direction: 'column', gap: 0, padding: { t: 0, r: 0, b: 0, l: 0 } }),
      layout: { width: 'fill', height: 'hug' },
    })
    const html = page(site([sec]))
    // the band still spans; the title's left margin takes half of what the window adds
    expect(html).toContain('calc(calc(120 * var(--s, 1px)) + max(0px, calc(50% - 720px)))')
    expect(html).toContain(
      '[data-el-id="title2"]{margin:0px 0px 0px calc(120 * var(--s, 1px))!important',
    )
  })

  describe('a phone swipe row runs to the screen edges (Mobile patterns, owner 2026-11-06)', () => {
    const card = (id: string) => ({
      ...createShape({ id, width: 400, height: 300 }),
      layout: { width: 'fill' as const },
    })
    /** page > section (phone sides 20/24) > column (start margin 6 at phone) > row (swipe at phone, start padding 4) */
    const swipeSite = (rowMore: object = {}, colMore: object = {}, lead: CanvasElement[] = []) => {
      let row = group('row', [card('c1'), card('c2'), card('c3')], {
        autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 0 } }),
        layout: { width: 'fill' },
        ...rowMore,
      })
      row = setOverride(row, 'phone', {
        autoLayout: { swipe: true, gap: 16, padding: { t: 0, r: 0, b: 0, l: 4 } },
      })
      let col = group('col', [row], {
        autoLayout: al({ direction: 'column', padding: { t: 0, r: 0, b: 0, l: 0 } }),
        layout: { width: 'fill' },
        ...colMore,
      })
      col = setOverride(col, 'phone', { layout: { margin: { t: 0, r: 0, b: 0, l: 6 } } })
      let sec = group('sec', [...lead, col], {
        autoLayout: al({ direction: 'column', padding: { t: 80, r: 120, b: 80, l: 120 } }),
        layout: { width: 'fill' },
      })
      sec = setOverride(sec, 'phone', { autoLayout: { padding: { t: 40, r: 24, b: 40, l: 20 } } })
      return site([sec])
    }
    const phoneCss = (html: string) => html.slice(html.indexOf('@media (max-width:639.98px){'))
    const desktopCss = (html: string) =>
      html.slice(0, html.indexOf('@media (max-width:1023.98px){'))

    it('a phone swipe row runs to the screen edges with the first card on the content edge', () => {
      const html = page(swipeSite())
      const phone = phoneCss(html)
      // the row's box: out past the section's padding and the column's start margin to both edges
      expect(phone).toMatch(
        /\[data-el-id="row"\]\{[^}]*align-self:stretch!important;width:auto!important;max-width:none!important;margin:0px -24px 0px -26px!important/,
      )
      // its scroller: the gutters back as padding and scroll padding (start: 20 + 6 + 4)
      expect(phone).toMatch(
        /\[data-el-id="row"\]>\.al-in\{padding:0px 24px 0px 30px!important;scroll-padding-left:30px!important;scroll-padding-right:24px!important\}/,
      )
      // desktop and tablet are untouched
      expect(desktopCss(html)).not.toMatch(/-26px|scroll-padding-left/)
      expect(
        html.slice(
          html.indexOf('@media (max-width:1023.98px){'),
          html.indexOf('@media (max-width:639.98px){'),
        ),
      ).not.toMatch(/scroll-padding-left/)
    })

    it('a right-to-left phone swipe row mirrors its bleed', () => {
      // an Arabic page: the start side is the right
      const t = {
        ...createText({ id: 't', text: 'مرحبا بكم في معرض الكتاب السنوي', width: 400 }),
        layout: { width: 'fixed' as const },
      }
      const phone = phoneCss(page(swipeSite({}, {}, [t])))
      expect(phone).toMatch(/\[data-el-id="row"\]\{[^}]*margin:0px -26px 0px -24px!important/)
      expect(phone).toMatch(
        /\[data-el-id="row"\]>\.al-in\{padding:0px 30px 0px 24px!important;scroll-padding-left:24px!important;scroll-padding-right:30px!important\}/,
      )
    })

    it('a swipe row inside a narrow box keeps its padded box', () => {
      const col = { width: 300, layout: { width: 'fixed' } }
      const phone = phoneCss(page(swipeSite({}, col)))
      expect(phone).not.toMatch(/scroll-padding-left/)
      expect(phone).toMatch(
        /\[data-el-id="row"\]>\.al-in>\[data-el-id\]\{flex:0 0 min\(80%, 320px\)/,
      )
    })
  })
})
