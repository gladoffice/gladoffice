// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasElement, GroupElement, Page } from '../types'
import { convertGroup, convertPage } from './convert'
import { estimateTextHeight } from './cut'
import { resolveLayout, type MeasureText } from './resolve'

const measure: MeasureText = (el, w, s) => estimateTextHeight(el, w, s)
let n = 0
const base = (x: number, y: number, width: number, height: number, more: object = {}) =>
  ({ id: `e${++n}`, x, y, width, height, rotation: 0, opacity: 1, ...more }) as never
const text = (x: number, y: number, w: number, h: number, more: object = {}): CanvasElement =>
  base(x, y, w, h, { type: 'text', text: 'Words here', role: 'body', fontSize: 18, lineHeight: 1.2, ...more })
const pic = (x: number, y: number, w: number, h: number, more: object = {}): CanvasElement =>
  base(x, y, w, h, { type: 'image', src: '', role: 'picture', ...more })
const page = (elements: CanvasElement[], height = 900): Page =>
  ({ id: 'p', background: '#fff', elements, height }) as Page

const groups = (els: CanvasElement[]): GroupElement[] =>
  els.flatMap((e) => (e.type === 'group' ? [e, ...groups(e.children)] : []))
const find = (els: CanvasElement[], id: string): CanvasElement | undefined => {
  for (const e of els) {
    if (e.id === id) return e
    if (e.type === 'group') {
      const f = find(e.children, id)
      if (f) return f
    }
  }
}

describe('convertPage', () => {
  it('rows become a column group', () => {
    const a = text(120, 100, 600, 30)
    const b = text(120, 200, 600, 30)
    const c = convertPage(page([a, b]), 1440, measure)
    expect(c.page.autoLayout?.direction).toBe('column')
    const col = groups(c.page.elements).find((g) => g.children.some((k) => k.id === a.id))!
    expect(col.autoLayout?.direction).toBe('column')
    expect(col.children.map((k) => k.id)).toEqual([a.id, b.id])
  })

  it('columns become a row group with fill weights', () => {
    const a = text(120, 100, 560, 30)
    const p = pic(760, 100, 560, 300)
    const c = convertPage(page([a, p]), 1440, measure)
    const row = groups(c.page.elements).find((g) => g.autoLayout?.direction === 'row')!
    expect(row.children.map((k) => [k.id, k.layout?.width, k.layout?.grow])).toEqual([
      [a.id, 'fill', 560],
      [p.id, 'fill', 560],
    ])
    expect(row.autoLayout?.gap).toBe(80)
  })

  it('a canvas becomes a scaleContent group', () => {
    const a = pic(100, 100, 400, 300)
    const b = pic(300, 250, 400, 300, { rotation: 8 })
    const c = convertPage(page([a, b]), 1440, measure)
    const art = groups(c.page.elements).find((g) => g.scaleContent)!
    expect(art.children.map((k) => k.id).sort()).toEqual([a.id, b.id].sort())
    expect(art.layout?.height).toBe('ratio')
  })

  it('the converted page relayouts to its design boxes', () => {
    const els = [text(120, 100, 560, 30), text(120, 160, 560, 60), pic(760, 100, 560, 300), text(120, 500, 1200, 30)]
    const c = convertPage(page(els), 1440, measure)
    expect(c.drift).toBeLessThanOrEqual(2)
    const { boxes } = resolveLayout(c.page, 1440, measure)
    expect(boxes.get(els[2]!.id)).toMatchObject({ x: 760, y: 100, width: 560, height: 300 })
  })

  // live check 2026-11-07: the centred heading joined the middle column, which moved 112 px left
  it('a heading over columns stays a row above them', () => {
    const head = text(80, 1140, 1280, 48, { text: 'How it works', fontSize: 38, align: 'center' })
    const cols = [150, 570, 990].flatMap((x) => [
      text(x, 1240, 300, 34, { text: '2. Review automatically', fontSize: 20 }),
      text(x, 1284, 300, 52, { text: 'Transactions reconcile and categorize themselves.', fontSize: 15 }),
    ])
    const c = convertPage(page([head, ...cols], 1500), 1440, measure)
    expect(c.moved).toEqual([])
    const { boxes } = resolveLayout(c.page, 1440, measure)
    for (const el of cols) expect(boxes.get(el.id)).toMatchObject({ x: el.x, y: el.y })
  })

  it('columns stack on phone', () => {
    const a = text(120, 100, 560, 30)
    const p = pic(760, 100, 560, 300)
    const c = convertPage(page([a, p]), 1440, measure)
    const { boxes } = resolveLayout(c.page, 390, measure, { designWidth: 1440 })
    // stacked, the picture first (Mobile patterns)
    expect(boxes.get(a.id)!.y).toBeGreaterThan(boxes.get(p.id)!.y + boxes.get(p.id)!.height - 1)
    expect(boxes.get(p.id)!.x).toBe(20)
  })

  it('a row of cards becomes a swipe row on phone', () => {
    const cards = [120, 560, 1000].map((x) =>
      ({ id: `card${x}`, type: 'group', x, y: 100, width: 320, height: 300, rotation: 0, opacity: 1, role: 'item', children: [text(0, 0, 320, 40)] }) as never as CanvasElement,
    )
    const c = convertPage(page(cards), 1440, measure)
    const row = groups(c.page.elements).find((g) => g.responsive?.phone?.autoLayout?.swipe)!
    expect(row.children.map((k) => k.id)).toEqual(cards.map((k) => k.id))
    const { boxes } = resolveLayout(c.page, 390, measure, { designWidth: 1440 })
    // side by side, past the right edge
    expect(boxes.get('card560')!.y).toBe(boxes.get('card120')!.y)
    expect(boxes.get('card1000')!.x).toBeGreaterThan(390)
  })

  it("a picture set in below a section's text joins the flow below desktop", () => {
    const title = text(80, 25, 1280, 60, { role: 'title', fontSize: 48 })
    const p = pic(0, 230, 1440, 860)
    const fade = base(0, 230, 1440, 860, { type: 'shape', shape: 'rect', fill: '#00000000' }) as CanvasElement
    const sec = { id: 'sec', type: 'group', role: 'section', x: 0, y: 0, width: 1440, height: 1090, rotation: 0, opacity: 1, children: [title, p, fade] } as never as CanvasElement
    const c = convertPage(page([sec], 1090), 1440, measure)
    const desk = resolveLayout(c.page, 1440, measure).boxes
    expect(desk.get(p.id)).toMatchObject({ x: 0, y: 230, width: 1440, height: 860 })
    for (const w of [672, 390]) {
      const { boxes } = resolveLayout(c.page, w, measure, { designWidth: 1440 })
      const b = boxes.get(p.id)!
      const t = boxes.get(title.id)!
      // below the title, at its proportions
      expect(b.y).toBeGreaterThanOrEqual(t.y + t.height)
      expect(b.height).toBeCloseTo((b.width * 860) / 1440, 0)
      expect(b.width).toBeGreaterThan(w / 2)
      // its fade, a layer of it, is hidden there
      expect(boxes.get(fade.id)!.hidden).toBe(true)
    }
  })

  it('a set-in picture under a text covers its section below desktop', () => {
    const p = pic(0, 0, 1440, 800)
    const over = text(200, 300, 600, 60, { role: 'title', fontSize: 48 })
    const below = text(200, 900, 600, 30)
    const sec = { id: 'sec', type: 'group', role: 'section', x: 0, y: 0, width: 1440, height: 1000, rotation: 0, opacity: 1, children: [p, over, below] } as never as CanvasElement
    const c = convertPage(page([sec], 1000), 1440, measure)
    const desk = resolveLayout(c.page, 1440, measure).boxes
    expect(desk.get(p.id)).toMatchObject({ y: 0, width: 1440, height: 800 })
    const { boxes } = resolveLayout(c.page, 390, measure, { designWidth: 1440 })
    expect(find(c.page.elements, p.id)!.layout?.absolute).toBe(true)
    expect(boxes.get(p.id)).toMatchObject({ y: boxes.get('sec')!.y, height: boxes.get('sec')!.height })
  })

  it('running text gets phone leading and display type a phone size', () => {
    const t = text(120, 100, 600, 60, { lineHeight: 1.2 })
    const h = text(120, 300, 900, 140, { role: 'title', fontSize: 116, text: 'Big' })
    const c = convertPage(page([t, h]), 1440, measure)
    expect(find(c.page.elements, t.id)!.responsive?.phone?.lineHeight).toBe(1.5)
    expect(find(c.page.elements, h.id)!.responsive?.phone?.fontSize).toBe(60)
  })

  it('the topbar collapses below 1024', () => {
    const links = [700, 820, 940].map((x) => text(x, 30, 100, 24, { role: 'nav', link: { page: 'p' }, text: 'Link' }))
    const c = convertPage(page([text(120, 30, 200, 30, { role: 'brand', text: 'Brand' }), ...links, text(120, 400, 600, 80)]), 1440, measure)
    const bar = groups(c.page.elements).find((g) => g.responsive?.tablet?.collapse)!
    expect(bar.children.map((k) => k.id)).toEqual(links.map((l) => l.id))
    expect(find(c.page.elements, links[0]!.id)).toBeTruthy()
  })

  it('a single group turns to auto layout in place', () => {
    const a = text(20, 20, 300, 30)
    const b = text(20, 80, 300, 30)
    const g = { id: 'card', type: 'group', x: 400, y: 500, width: 340, height: 140, rotation: 0, opacity: 1, children: [a, b] } as never as GroupElement
    const out = convertGroup(g, measure)
    expect([out.x, out.y, out.id]).toEqual([400, 500, 'card'])
    expect(out.autoLayout?.direction).toBe('column')
    const ids = JSON.stringify(out)
    expect(ids).toContain(a.id)
    expect(ids).toContain(b.id)
  })

  it('a group of three boxes keeps their places within 1 px', () => {
    const boxAt = (x: number, n: number): CanvasElement[] => [
      base(x, 0, 120, 90, { type: 'shape', shapeId: 'rect', id: `bg${n}` }),
      text(x + 20, 30, 80, 24, { role: 'label', id: `t${n}`, text: 'Box' }),
    ]
    const g = {
      id: 'three',
      type: 'group',
      x: 200,
      y: 300,
      width: 400,
      height: 90,
      rotation: 0,
      opacity: 1,
      children: [...boxAt(0, 1), ...boxAt(140, 2), ...boxAt(280, 3)],
    } as never as GroupElement
    const out = convertGroup(g, measure, { designWidth: 1440 })
    expect([out.width, out.height]).toEqual([400, 90])
    const page = { id: 'p', background: '#fff', height: 900, elements: [out] } as Page
    const { boxes } = resolveLayout(page, 1440, measure, { designWidth: 1440 })
    for (const [id, x] of [['bg1', 200], ['bg2', 340], ['bg3', 480]] as const) {
      expect(Math.abs(boxes.get(id)!.x - x)).toBeLessThanOrEqual(1)
      expect(Math.abs(boxes.get(id)!.width - 120)).toBeLessThanOrEqual(1)
    }
  })

  describe('keeps backgrounds behind text', () => {
    /** ids in paint order (a group's children after it, in array order) */
    const painted = (els: CanvasElement[], out: string[] = []): string[] => {
      for (const e of els) {
        out.push(e.id)
        if (e.type === 'group') painted(e.children, out)
      }
      return out
    }
    const card = (x: number, y: number, w: number, h: number, id: string): CanvasElement =>
      base(x, y, w, h, { type: 'shape', shapeId: 'rect', deco: 'card', fill: '#317579', id })
    const group = (id: string, x: number, y: number, w: number, h: number, children: CanvasElement[], more: object = {}) =>
      ({ id, type: 'group', x, y, width: w, height: h, rotation: 0, opacity: 1, children, ...more }) as never as CanvasElement

    it('a card drawn behind part of a group stays behind its text', () => {
      // an app screen: a band of colour behind the second of three fields
      const field = (i: number) =>
        group(`field-${i}`, 0, i * 100, 342, 92, [
          text(0, 0, 342, 33, { role: 'label', id: `label-${i}` }),
          text(0, 42, 342, 45, { id: `value-${i}` }),
        ], { role: 'item' })
      const els = [
        card(0, 456, 390, 103, 'band'),
        text(24, 115, 342, 90, { role: 'title', fontSize: 32 }),
        group('fields', 24, 366, 342, 292, [field(0), field(1), field(2)], { role: 'collection' }),
      ]
      const c = convertPage(page(els, 844), 390, measure, { kind: 'app' })
      const order = painted(c.page.elements)
      expect(order.indexOf('band')).toBeLessThan(order.indexOf('label-1'))
      expect(order.indexOf('band')).toBeLessThan(order.indexOf('value-1'))
    })

    it('a scaled bar draws its card behind its labels', () => {
      // an app's bottom tab bar over a screen-wide picture: a card and the tabs on it, one box
      const tab = (i: number) =>
        group(`tabitem-${i}`, 7 + i * 96, 9, 96, 60, [text(0, 22, 96, 24, { role: 'nav', id: `tab-${i}` })], { role: 'item' })
      const els = [
        pic(0, 0, 390, 844),
        text(22, 117, 346, 90, { role: 'title', fontSize: 32 }),
        card(0, 758, 390, 86, 'bar'),
        group('navigation', 0, 758, 390, 86, [tab(0), tab(1), tab(2), tab(3)], { role: 'collection' }),
      ]
      const c = convertPage(page(els, 844), 390, measure, { kind: 'app' })
      const order = painted(c.page.elements)
      for (let i = 0; i < 4; i++) expect(order.indexOf('bar')).toBeLessThan(order.indexOf(`tab-${i}`))
    })

    it('a page-wide ground stays behind every section', () => {
      const ground = base(0, 0, 1440, 3500, { type: 'shape', shapeId: 'rect', deco: 'ground', fill: '#203B39', id: 'ground' })
      const hero = group('hero', 0, 0, 1440, 900, [text(90, 145, 790, 150, { role: 'title', fontSize: 64, id: 'hero-title' })], { role: 'section' })
      const sheet = group('sheet', 0, 900, 1440, 1000, [
        card(0, 0, 1440, 1000, 'sheet-card'),
        text(90, 75, 570, 100, { role: 'heading', fontSize: 40, id: 'sheet-title' }),
      ], { role: 'section' })
      const tail = group('tail', 0, 1900, 1440, 1600, [text(90, 100, 600, 40, { id: 'tail-text' })], { role: 'section' })
      const c = convertPage(page([ground, hero, sheet, tail], 3500), 1440, measure)
      const order = painted(c.page.elements)
      for (const id of ['hero-title', 'sheet-card', 'sheet-title', 'tail-text'])
        expect(order.indexOf('ground')).toBeLessThan(order.indexOf(id))
      const { boxes } = resolveLayout(c.page, 390, measure, { designWidth: 1440 })
      expect(boxes.get('ground')).toMatchObject({ x: 0, width: 390, hidden: false })
    })

    it('a mark drawn behind a text stays behind it', () => {
      const words = text(120, 100, 600, 40, { role: 'title', fontSize: 32, id: 'words' })
      const swash = base(100, 120, 200, 30, { type: 'shape', shapeId: 'rect', deco: 'accent', fill: '#f3c', id: 'swash' })
      const c = convertPage(page([swash, words, text(120, 400, 600, 40)]), 1440, measure)
      const order = painted(c.page.elements)
      expect(order.indexOf('swash')).toBeLessThan(order.indexOf('words'))
    })
  })

  it('never drops an element, hidden ones included', () => {
    const a = text(120, 100, 600, 40)
    const ghost = text(120, 400, 600, 40, { hidden: true })
    const c = convertPage(page([a, ghost]), 1440, measure)
    expect(find(c.page.elements, ghost.id)).toMatchObject({ hidden: true, layout: { absolute: true } })
    expect(find(c.page.elements, a.id)).toBeTruthy()
  })
})
