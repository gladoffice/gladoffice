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

  it('never drops an element, hidden ones included', () => {
    const a = text(120, 100, 600, 40)
    const ghost = text(120, 400, 600, 40, { hidden: true })
    const c = convertPage(page([a, ghost]), 1440, measure)
    expect(find(c.page.elements, ghost.id)).toMatchObject({ hidden: true, layout: { absolute: true } })
    expect(find(c.page.elements, a.id)).toBeTruthy()
  })
})
