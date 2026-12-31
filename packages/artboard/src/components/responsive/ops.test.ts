// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { AutoLayout, CanvasElement, GroupElement, Page } from '../../types'
import type { MeasureText } from '../../layout/resolve'
import { pagePlacement } from '../../utils/transform'
import { effectiveElement, overrideAt } from '../../layout/breakpoints'
import { sanitizeLayout } from '../../layout/sanitize'
import { storedMeasure } from './measure'
import {
  ctaBarOf,
  focalFromClick,
  moveInFlowTo,
  moveOutOfFrame,
  placeAbsoluteAt,
  overriddenFields,
  setCtaBar,
  pinOf,
  pinPatch,
  relayoutChanged,
  reorder,
  resetElement,
  resetField,
  setAutoLayout,
  setHiddenAt,
  switchValue,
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
  it('turning auto layout on converts the group: its row stays a row at desktop', () => {
    const g = group('g', [box('b', 140, 20), box('a', 20, 20), box('c', 260, 20)], {
      width: 400,
      height: 90,
    })
    const before = page([g])
    const p = setAutoLayout(before, 'g', true, measure)
    expect((find(p, 'g') as GroupElement).autoLayout).toBeDefined()
    // relaid at the document's width (as the store does after every change)
    const laid = relayoutChanged(p, 1440, measure)
    const at = (id: string) => pagePlacement(laid, id)!
    expect(at('a').y).toBe(at('b').y)
    expect(at('b').y).toBe(at('c').y)
    expect(at('a').x).toBeLessThan(at('b').x)
    expect(at('b').x).toBeLessThan(at('c').x)
    // (the converter's own drift from the design boxes is the engine's: convert.test.ts)
    expect(Math.abs(at('a').x - pagePlacement(before, 'a')!.x)).toBeLessThanOrEqual(2)
  })

  it('a stack of children becomes a column', () => {
    const g = group('g', [box('a', 50, 0, 100, 40), box('b', 25, 60, 150, 40)], {
      width: 200,
      height: 100,
    })
    const out = find(setAutoLayout(page([g]), 'g', true, measure), 'g') as GroupElement
    expect(out.autoLayout?.direction).toBe('column')
  })

  it('turning auto layout off keeps the stored boxes', () => {
    const p = row()
    const off = setAutoLayout(p, 'g', false, measure)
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

  it('relayout settles boxes that keep their stored proportions at a fill width', () => {
    // seven tall fill bars share 100 px (14.2857… each, stored rounded to the hundredth); a
    // proportion read back from the rounded width moved the height on every pass, without end
    const bars = [1, 2, 3, 4, 5, 6, 7].map((i) =>
      box(`bar${i}`, 0, 0, 14.29, 500, { layout: { width: 'fill', height: 'ratio' } }),
    )
    const p = page([
      group('g', bars, {
        width: 100,
        autoLayout: al({ gap: 0 }),
        layout: { width: 'fixed', height: 'hug' },
      }),
    ])
    const once = relayoutChanged(p, 1440, measure)
    expect(relayoutChanged(once, 1440, measure)).toBe(once)
    expect(find(once, 'bar1').height).toBeCloseTo(500, 1)
  })

  it('a filling text shares a height by its lines, not by the share it had, so a second relayout changes nothing', () => {
    const fill = { height: 'fill' as const }
    const words = (h: number) =>
      base('t', 0, 0, 200, h, {
        type: 'text',
        text: 'Words',
        fontSize: 16,
        fontFamily: 'Inter',
        lineHeight: 1.25,
        layout: fill,
      }) as CanvasElement
    const column = (textHeight: number) =>
      page([
        group('g', [words(textHeight), box('pic', 0, 0, 200, 100, { layout: fill })], {
          width: 200,
          height: 400,
          autoLayout: al({ direction: 'column', gap: 0 }),
        }),
      ])
    for (const had of [20, 210, 390]) {
      const once = relayoutChanged(column(had), 1440, storedMeasure)
      expect([find(once, 't').height, find(once, 'pic').height]).toEqual([210, 190])
      expect(relayoutChanged(once, 1440, storedMeasure)).toBe(once)
    }
  })

  it('a filling picture beside a filling text in a stretched card keeps its height from relayout to relayout', () => {
    const fill = { height: 'fill' as const }
    const words = base('t', 0, 0, 200, 20, {
      type: 'text',
      text: 'Words',
      fontSize: 16,
      fontFamily: 'Inter',
      lineHeight: 1.25,
      layout: fill,
    }) as CanvasElement
    const card = group('card', [box('pic', 0, 0, 200, 70, { layout: fill }), words], {
      width: 200,
      autoLayout: al({ direction: 'column', gap: 0 }),
      layout: { height: 'hug' },
    })
    const p = page([
      group('row', [card, box('tall', 210, 0, 100, 300)], {
        autoLayout: al({ align: 'stretch' }),
        layout: { height: 'hug' },
      }),
    ])
    const once = relayoutChanged(p, 1440, storedMeasure)
    expect([find(once, 'pic').height, find(once, 't').height]).toEqual([70, 230])
    expect(relayoutChanged(once, 1440, storedMeasure)).toBe(once)
  })
})

describe('fixed when scrolling', () => {
  it('pinning is a layout field, overridable per breakpoint', () => {
    let p = writeAt(row(), 'a', 'desktop', { layout: pinPatch('top', 'desktop') })
    expect(pinOf(find(p, 'a'))).toBe('top')
    p = writeAt(p, 'a', 'phone', { layout: pinPatch('bottom', 'phone') })
    expect(find(p, 'a').responsive).toEqual({ phone: { layout: { pin: 'bottom' } } })
    // Off at a breakpoint turns off what it would inherit
    p = writeAt(p, 'a', 'phone', { layout: pinPatch(null, 'phone') })
    expect(pinOf(effectiveElement(find(p, 'a'), 'phone'))).toBeUndefined()
    expect(pinOf(effectiveElement(find(p, 'a'), 'tablet'))).toBe('top')
    const kept = structuredClone(find(p, 'a'))
    sanitizeLayout(kept as never, 'element')
    expect(kept).toEqual(find(p, 'a'))
    p = writeAt(p, 'a', 'desktop', { layout: pinPatch(null, 'desktop') })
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
    let p = writeAt(row(), 'g', 'phone', { autoLayout: { swipe: true } })
    p = writeAt(p, 'g', 'phone', { accordion: true })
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

describe('relayout of an app and of scaled art', () => {
  const column = (more: Partial<AutoLayout> = {}): AutoLayout =>
    al({ direction: 'column', gap: 0, ...more })
  it('an app is relaid out at its own base, never with its tablet overrides', () => {
    const kid = (id: string, y: number) => box(id, 0, y, 390, 50, { layout: { width: 'fill' } })
    const p: Page = {
      id: 'p',
      background: '#fff',
      height: 844,
      elements: [],
      autoLayout: column(),
      responsive: { tablet: { autoLayout: { direction: 'row' } } },
    } as never
    p.elements = [kid('a', 0), kid('b', 50)]
    const laid = relayoutChanged(p, 390, measure, { kind: 'app', designHeight: 844 })
    expect([find(laid, 'a').width, find(laid, 'b').width]).toEqual([390, 390])
    expect([find(laid, 'a').y, find(laid, 'b').y]).toEqual([0, 50])
  })

  it('a filling picture of an app screen has the height its bars leave, and shrinks with it', () => {
    const fill = { width: 'fill', height: 'fill' }
    const screen = (header: number): Page =>
      ({
        ...page([
          box('head', 0, 0, 390, header),
          box('pic', 0, 0, 390, 300, { layout: fill }),
          box('bar', 0, 0, 390, 60, { layout: { pin: 'bottom' } }),
        ]),
        height: 844,
        autoLayout: column(),
      }) as Page
    const relaid = (p: Page) => relayoutChanged(p, 390, measure, { kind: 'app', designHeight: 844 })
    const laid = relaid(screen(64))
    expect([find(laid, 'pic').height, find(laid, 'bar').y, laid.height]).toEqual([720, 784, 844])
    expect(relaid(laid)).toBe(laid)
    // a screen its content made longer is as short as before once the content is
    const long = relaid(screen(900))
    expect([find(long, 'pic').height, long.height]).toEqual([0, 960])
    expect(relaid(writeAt(long, 'head', 'desktop', { height: 64 })).height).toBe(844)
  })

  it('a scaled-art group set to Fill keeps its art at its new size', () => {
    const art = group('art', [box('k', 0, 0, 300, 100)], {
      width: 300,
      height: 100,
      scaleContent: true,
      layout: { width: 'fill' },
    })
    const p = {
      ...page([group('row', [art], { width: 600, height: 200, autoLayout: column() })]),
    } as Page
    const laid = relayoutChanged(p, 1440, measure)
    const g = find(laid, 'art') as GroupElement
    expect(g.width).toBe(600)
    // the art is drawn at the group's new size: the child scaled with it
    expect([find(laid, 'k').width, find(laid, 'k').height]).toEqual([600, 200])
  })
})

describe('switches turned off below desktop', () => {
  it('off at phone turns off what tablet turned on', () => {
    let p = writeAt(row(), 'g', 'tablet', { autoLayout: { swipe: switchValue(true, 'tablet') } })
    p = writeAt(p, 'g', 'phone', { autoLayout: { swipe: switchValue(false, 'phone') } })
    p = writeAt(p, 'g', 'tablet', { accordion: switchValue(true, 'tablet') })
    p = writeAt(p, 'g', 'phone', { accordion: switchValue(false, 'phone') })
    p = writeAt(p, 'a', 'desktop', { layout: { absolute: switchValue(true, 'desktop') } })
    p = writeAt(p, 'a', 'phone', { layout: { absolute: switchValue(false, 'phone') } })
    const g = find(p, 'g')
    expect(effectiveElement(g, 'phone')).toMatchObject({ autoLayout: { swipe: false } })
    expect(overrideAt(g.responsive, 'phone').accordion).toBe(false)
    expect(effectiveElement(find(p, 'a'), 'phone').layout?.absolute).toBe(false)
    // off at desktop is no field at all
    expect(
      find(writeAt(p, 'a', 'desktop', { layout: { absolute: switchValue(false, 'desktop') } }), 'a')
        .layout?.absolute,
    ).toBeUndefined()
  })
})

describe('a page that hugs its content', () => {
  it('keeps a stretched background still on a second relayout when its height is not whole pixels', () => {
    // 3 boxes of 33.3: the page hugs 99.9 px and stores 100
    const p: Page = {
      ...page([
        box('bg', 0, 0, 1440, 900, {
          layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
        }),
        box('a', 0, 0, 1440, 33.3),
        box('b', 0, 0, 1440, 33.3),
        box('c', 0, 0, 1440, 33.3),
      ]),
      autoLayout: al({ direction: 'column', gap: 0 }),
    }
    const once = relayoutChanged(p, 1440, measure)
    expect(once.height).toBe(100)
    expect(find(once, 'bg').height).toBe(100)
    expect(relayoutChanged(once, 1440, measure)).toBe(once)
  })
})

describe('drag to reorder', () => {
  const ids = (p: Page, id: string) => (find(p, id) as GroupElement).children.map((c) => c.id)

  it('dropping at an index reorders at desktop and writes order at a breakpoint', () => {
    expect(ids(moveInFlowTo(row(), 'c', 0, 'desktop'), 'g')).toEqual(['c', 'a', 'b'])
    expect(ids(moveInFlowTo(row(), 'a', 2, 'desktop'), 'g')).toEqual(['b', 'c', 'a'])
    const p = moveInFlowTo(row(), 'c', 0, 'phone')
    // the list keeps its order; phone's order puts c first
    expect(ids(p, 'g')).toEqual(['a', 'b', 'c'])
    expect(overrideAt(find(p, 'c').responsive, 'phone').order).toBe(0)
    expect(overrideAt(find(p, 'a').responsive, 'phone').order).toBe(1)
    expect(overrideAt(find(p, 'b').responsive, 'phone').order).toBe(2)
  })

  it('a drop on its own place changes nothing', () => {
    const p = row()
    expect(moveInFlowTo(p, 'b', 1, 'desktop')).toBe(p)
    expect(moveInFlowTo(p, 'b', 1, 'tablet')).toBe(p)
  })

  it('ignoring auto layout places the child absolute at the drop point', () => {
    const p = placeAbsoluteAt(row(), 'b', 'desktop', { x: 40, y: 30, width: 100, height: 50 })
    const b = find(p, 'b')
    expect(b.layout?.absolute).toBe(true)
    expect([b.x, b.y]).toEqual([40, 30])
    const q = placeAbsoluteAt(row(), 'b', 'tablet', { x: 5, y: 6, width: 100, height: 70 })
    const t = find(q, 'b')
    expect(t.layout).toBeUndefined()
    expect(t.responsive?.tablet).toEqual({ layout: { absolute: true }, x: 5, y: 6, height: 70 })
  })

  it("moving out of a frame goes into the parent's flow or absolute at the drop point", () => {
    // a column page section holding the row g and a box d after it
    const nested = (outer?: AutoLayout) =>
      page([
        group(
          'o',
          [
            group(
              'g',
              [
                box('a', 0, 0, 100, 50, { layout: { grow: 2 } }),
                box('b', 110, 0),
                box('c', 220, 0),
              ],
              {
                autoLayout: al(),
                responsive: { phone: { order: 1 } },
              },
            ),
            box('d', 0, 120),
          ],
          { ...(outer ? { autoLayout: outer } : {}), x: 100, y: 100 },
        ),
      ])
    const flow = moveOutOfFrame(nested(al({ direction: 'column' })), 'a', { index: 1 })
    expect(ids(flow, 'o')).toEqual(['g', 'a', 'd'])
    expect(ids(flow, 'g')).toEqual(['b', 'c'])
    expect(find(flow, 'a').layout).toBeUndefined()
    const end = moveOutOfFrame(nested(al({ direction: 'column' })), 'a', { index: 9 })
    expect(ids(end, 'o')).toEqual(['g', 'd', 'a'])
    const free = moveOutOfFrame(nested(), 'b', { box: { x: 300, y: 250, width: 100, height: 50 } })
    expect(ids(free, 'o')).toEqual(['g', 'b', 'd'])
    const b = find(free, 'b')
    expect([b.x, b.y]).toEqual([300, 250])
    expect(b.layout).toBeUndefined()
    // out of a page's own group: onto the page, just above the group
    const top = moveOutOfFrame(row(), 'a', { box: { x: 5, y: 600, width: 100, height: 50 } })
    expect(top.elements.map((e) => e.id)).toEqual(['g', 'a'])
    // nothing is above the page
    const p = row()
    expect(moveOutOfFrame(p, 'g', { index: 0 })).toBe(p)
  })
})
