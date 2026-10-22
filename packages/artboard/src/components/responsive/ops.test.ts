// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { AutoLayout, CanvasElement, GroupElement, Page } from '../../types'
import type { MeasureText } from '../../layout/resolve'
import {
  ctaBarOf,
  focalFromClick,
  overriddenFields,
  setCtaBar,
  type PatternOverride,
  pinOf,
  pinPatch,
  relayoutChanged,
  reorder,
  resetElement,
  resetField,
  setAutoLayout,
  setHiddenAt,
  writeAt,
} from './ops'

const measure: MeasureText = (el) => el.height

const base = (id: string, x: number, y: number, w: number, h: number, more: object = {}) =>
  ({ id, x, y, width: w, height: h, rotation: 0, opacity: 1, ...more }) as never
const box = (id: string, x = 0, y = 0, w = 100, h = 50, more: object = {}): CanvasElement =>
  base(id, x, y, w, h, { type: 'shape', shapeId: 'rect', ...more })
const al = (more: Partial<AutoLayout> = {}): AutoLayout => ({
  direction: 'row',
  gap: 10,
  padding: { t: 0, r: 0, b: 0, l: 0 },
  align: 'start',
  justify: 'start',
  ...more,
})
const group = (id: string, children: CanvasElement[], more: object = {}): GroupElement =>
  base(id, 0, 0, 500, 100, { type: 'group', children, ...more })
const page = (elements: CanvasElement[]): Page =>
  ({ id: 'p', background: '#fff', elements, height: 900 }) as Page
const find = (p: Page, id: string): CanvasElement => {
  const visit = (els: CanvasElement[]): CanvasElement | undefined => {
    for (const el of els) {
      if (el.id === id) return el
      if (el.type === 'group') {
        const hit = visit(el.children)
        if (hit) return hit
      }
    }
  }
  return visit(p.elements)!
}

const row = () =>
  page([group('g', [box('a', 0, 0), box('b', 110, 0), box('c', 220, 0)], { autoLayout: al() })])

describe('breakpoint writes', () => {
  it('a desktop change writes the element’s own fields', () => {
    const p = writeAt(row(), 'g', 'desktop', { autoLayout: { gap: 24 }, layout: { width: 'fill' } })
    const g = find(p, 'g') as GroupElement
    expect(g.autoLayout?.gap).toBe(24)
    expect(g.layout?.width).toBe('fill')
    expect(g.responsive).toBeUndefined()
  })

  it('a tablet change writes only the changed fields through setOverride', () => {
    const p = writeAt(row(), 'g', 'tablet', { autoLayout: { gap: 24, direction: 'row' } })
    const g = find(p, 'g') as GroupElement
    expect(g.autoLayout?.gap).toBe(10)
    // direction equals the inherited one: not written
    expect(g.responsive).toEqual({ tablet: { autoLayout: { gap: 24 } } })
  })

  it('resetting a field removes just that override', () => {
    let p = writeAt(row(), 'g', 'phone', {
      autoLayout: { gap: 4, direction: 'column' },
      width: 300,
    })
    p = resetField(p, 'g', 'phone', 'autoLayout.gap')
    expect(find(p, 'g').responsive).toEqual({
      phone: { autoLayout: { direction: 'column' }, width: 300 },
    })
    p = resetField(p, 'g', 'phone', 'width')
    p = resetField(p, 'g', 'phone', 'autoLayout.direction')
    expect(find(p, 'g').responsive).toBeUndefined()
  })

  it('resetting an element removes its whole override at the breakpoint', () => {
    let p = writeAt(row(), 'a', 'tablet', { width: 80 })
    p = writeAt(p, 'a', 'phone', { width: 60 })
    p = resetElement(p, 'a', 'phone')
    expect(find(p, 'a').responsive).toEqual({ tablet: { width: 80 } })
    p = resetElement(p, 'a', 'tablet')
    expect(find(p, 'a').responsive).toBeUndefined()
  })

  it('hiding at a breakpoint writes hidden into its override', () => {
    const p = setHiddenAt(row(), 'b', 'phone', true)
    expect(find(p, 'b').hidden).toBeUndefined()
    expect(find(p, 'b').responsive).toEqual({ phone: { hidden: true } })
    expect(find(setHiddenAt(p, 'b', 'phone', false), 'b').responsive).toBeUndefined()
  })

  it('overridden fields are listed per breakpoint', () => {
    let p = writeAt(row(), 'g', 'tablet', { autoLayout: { gap: 2 }, layout: { width: 'fill' } })
    p = writeAt(p, 'g', 'phone', { hidden: true })
    expect([...overriddenFields(find(p, 'g'), 'tablet')].sort()).toEqual([
      'autoLayout.gap',
      'layout.width',
    ])
    expect([...overriddenFields(find(p, 'g'), 'phone')]).toEqual(['hidden'])
  })

  it('a page’s own auto layout is written like an element’s', () => {
    const p = { ...row(), autoLayout: al({ direction: 'column', gap: 0 }) }
    const out = writeAt(p, null, 'phone', { autoLayout: { gap: 8 } })
    expect(out.responsive).toEqual({ phone: { autoLayout: { gap: 8 } } })
    expect(resetField(out, null, 'phone', 'autoLayout.gap').responsive).toBeUndefined()
  })
})

describe('reorder', () => {
  it('reordering at a breakpoint writes order for the moved siblings only', () => {
    const p = reorder(row(), 'c', -1, 'tablet')
    expect(find(p, 'a').responsive).toBeUndefined()
    expect(find(p, 'c').responsive).toEqual({ tablet: { order: 1 } })
    expect(find(p, 'b').responsive).toEqual({ tablet: { order: 2 } })
    // the array (desktop order and layers) is untouched
    expect((find(p, 'g') as GroupElement).children.map((c) => c.id)).toEqual(['a', 'b', 'c'])
    // moving it back drops the orders again
    const back = reorder(p, 'c', 1, 'tablet')
    expect(find(back, 'b').responsive).toBeUndefined()
    expect(find(back, 'c').responsive).toBeUndefined()
  })

  it('phone inherits tablet’s order and writes only what differs from it', () => {
    const p = reorder(row(), 'c', -2, 'tablet') // c a b
    const q = reorder(p, 'b', -1, 'phone') // c b a
    expect(find(q, 'c').responsive?.phone).toBeUndefined()
    expect(find(q, 'b').responsive?.phone).toEqual({ order: 1 })
    expect(find(q, 'a').responsive?.phone).toEqual({ order: 2 })
  })

  it('reordering skips siblings hidden at the breakpoint and stops at the ends', () => {
    const p = setHiddenAt(row(), 'b', 'phone', true)
    const q = reorder(p, 'c', -1, 'phone')
    expect(find(q, 'c').responsive).toEqual({ phone: { order: 0 } })
    expect(reorder(q, 'c', -1, 'phone')).toBe(q)
  })

  it('reordering at desktop moves the element in its group', () => {
    const p = reorder(row(), 'a', 1, 'desktop')
    expect((find(p, 'g') as GroupElement).children.map((c) => c.id)).toEqual(['b', 'a', 'c'])
    expect(find(p, 'a').responsive).toBeUndefined()
  })
})

describe('auto layout on and off', () => {
  it('turning auto layout on infers direction, gap and padding and keeps the design boxes', () => {
    const g = group('g', [box('b', 140, 20), box('a', 20, 20), box('c', 260, 20)], {
      width: 400,
      height: 90,
    })
    const p = setAutoLayout(page([g]), 'g', true)
    const out = find(p, 'g') as GroupElement
    expect(out.autoLayout).toEqual({
      direction: 'row',
      gap: 20,
      padding: { t: 20, r: 40, b: 20, l: 20 },
      align: 'start',
      justify: 'start',
    })
    expect(out.children.map((c) => c.id)).toEqual(['a', 'b', 'c'])
    const laid = relayoutChanged(p, 1440, measure)
    for (const [id, x] of [
      ['a', 20],
      ['b', 140],
      ['c', 260],
    ] as const) {
      expect(find(laid, id).x).toBe(x)
      expect(find(laid, id).y).toBe(20)
    }
    expect(find(laid, 'g').height).toBe(90)
  })

  it('a stack of children becomes a centred column', () => {
    const g = group('g', [box('a', 50, 0, 100, 40), box('b', 25, 60, 150, 40)], {
      width: 200,
      height: 100,
    })
    const out = find(setAutoLayout(page([g]), 'g', true), 'g') as GroupElement
    expect(out.autoLayout?.direction).toBe('column')
    expect(out.autoLayout?.gap).toBe(20)
    expect(out.autoLayout?.align).toBe('center')
  })

  it('turning auto layout off keeps the stored boxes', () => {
    const p = row()
    const off = setAutoLayout(p, 'g', false)
    const g = find(off, 'g') as GroupElement
    expect(g.autoLayout).toBeUndefined()
    expect(g.children).toBe((find(p, 'g') as GroupElement).children)
  })
})

describe('relayout', () => {
  it('relayout after a change leaves untouched elements as they were', () => {
    const other = box('z', 900, 500)
    const p = page([group('g', [box('a', 0, 0), box('b', 110, 0)], { autoLayout: al() }), other])
    expect(relayoutChanged(p, 1440, measure)).toBe(p)
    const wider = writeAt(p, 'g', 'desktop', { autoLayout: { gap: 30 } })
    const laid = relayoutChanged(wider, 1440, measure)
    expect(find(laid, 'b').x).toBe(130)
    expect(find(laid, 'a')).toBe(find(wider, 'a'))
    expect(laid.elements[1]).toBe(other)
  })
})

describe('fixed when scrolling', () => {
  it('pinning is a layout field, overridable per breakpoint', () => {
    let p = writeAt(row(), 'a', 'desktop', { layout: pinPatch('top') })
    expect(pinOf(find(p, 'a'))).toBe('top')
    p = writeAt(p, 'a', 'phone', { layout: pinPatch('bottom') })
    expect(find(p, 'a').responsive).toEqual({ phone: { layout: { pin: 'bottom' } } })
    p = writeAt(p, 'a', 'desktop', { layout: pinPatch(null) })
    expect(find(p, 'a').layout).toBeUndefined()
  })
})

describe('mobile patterns', () => {
  it('a sticky call to action is the page’s phone override', () => {
    const p = setCtaBar(row(), 'b')
    expect(ctaBarOf(p)).toBe('b')
    expect(p.responsive).toEqual({ phone: { ctaBar: 'b' } })
    expect(setCtaBar(p, null).responsive).toBeUndefined()
  })

  it('swipe, accordion and line height are written at a breakpoint only', () => {
    let p = writeAt(row(), 'g', 'phone', { autoLayout: { swipe: true } } as PatternOverride)
    p = writeAt(p, 'g', 'phone', { accordion: true } as PatternOverride)
    expect(find(p, 'g').responsive).toEqual({
      phone: { autoLayout: { swipe: true }, accordion: true },
    })
    expect([...overriddenFields(find(p, 'g'), 'phone')].sort()).toEqual([
      'accordion',
      'autoLayout.swipe',
    ])
  })

  it('a click on a picture sets its focal point', () => {
    // no known aspect: the click's fractions
    expect(focalFromClick({ width: 200, height: 100, cropX: 0.5, cropY: 0.5 }, 0.25, 0.8)).toEqual({
      cropX: 0.25,
      cropY: 0.8,
    })
    // a square picture covering a 200 × 100 box shows its middle half: a click at the top
    // of the box is a quarter of the way down the picture
    expect(
      focalFromClick({ width: 200, height: 100, cropX: 0.5, cropY: 0.5, naturalAspect: 1 }, 0.5, 0),
    ).toEqual({ cropX: 0.5, cropY: 0.25 })
  })
})
