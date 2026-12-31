// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { AutoLayout, CanvasElement, Page } from '../types'
import { setOverride } from './breakpoints'
import { relayoutPage, resolveLayout, type MeasureText } from './resolve'

/** a text is one 20 px line per 100 px of its text's length × 10 */
const measure: MeasureText = (el, w) => Math.ceil((el.text.length * 10) / Math.max(1, w)) * 20

const base = (id: string, x: number, y: number, w: number, h: number, more: object = {}) =>
  ({ id, x, y, width: w, height: h, rotation: 0, opacity: 1, ...more }) as never
const text = (id: string, len: number, more: object = {}): CanvasElement =>
  base(id, 0, 0, 200, 20, { type: 'text', text: 'x'.repeat(len), fontSize: 16, ...more })
const box = (id: string, w: number, h: number, more: object = {}): CanvasElement =>
  base(id, 0, 0, w, h, { type: 'shape', shapeId: 'rect', ...more })
const al = (more: Partial<AutoLayout> = {}): AutoLayout => ({
  direction: 'column',
  gap: 0,
  padding: { t: 0, r: 0, b: 0, l: 0 },
  align: 'start',
  justify: 'start',
  ...more,
})
const group = (
  id: string,
  w: number,
  h: number,
  children: CanvasElement[],
  more: object = {},
): CanvasElement => base(id, 0, 0, w, h, { type: 'group', children, ...more })
const page = (elements: CanvasElement[], more: object = {}): Page =>
  ({ id: 'p', background: '#fff', elements, height: 900, autoLayout: al(), ...more }) as Page

const at = (p: Page, width: number, rtl = false) =>
  resolveLayout(p, width, measure, { designWidth: 1440, rtl }).boxes
const xywh = (b: { x: number; y: number; width: number; height: number } | undefined) =>
  b && [b.x, b.y, b.width, b.height].map((n) => Math.round(n))

describe('resolveLayout', () => {
  it('a column stacks children with gap and padding', () => {
    const g = group('g', 400, 0, [box('a', 100, 50), box('b', 100, 30)], {
      autoLayout: al({ gap: 10, padding: { t: 5, r: 5, b: 5, l: 20 } }),
      layout: { height: 'hug' },
    })
    const b = at(page([g]), 1440)
    expect(xywh(b.get('a'))).toEqual([20, 5, 100, 50])
    expect(xywh(b.get('b'))).toEqual([20, 65, 100, 30])
    expect(xywh(b.get('g'))).toEqual([0, 0, 400, 100])
  })

  it('fill children share free space by grow', () => {
    const row = group(
      'r',
      1000,
      100,
      [
        box('a', 1, 10, { layout: { width: 'fill', grow: 1 } }),
        box('b', 1, 10, { layout: { width: 'fill', grow: 3 } }),
      ],
      {
        autoLayout: al({ direction: 'row', gap: 40 }),
      },
    )
    const b = at(page([row], { autoLayout: al({ align: 'start' }) }), 1440)
    expect(xywh(b.get('a'))).toEqual([0, 0, 240, 10])
    expect(xywh(b.get('b'))).toEqual([280, 0, 720, 10])
  })

  it('a fill capped at its maximum gives the rest of the row to the other fills', () => {
    // Shuttle Index's hero at 768 px: a card at grow 1 beside a picture at grow 470 capped at 470
    const row = group(
      'r',
      600,
      100,
      [
        box('card', 1, 10, { layout: { width: 'fill' } }),
        box('pic', 1, 10, { layout: { width: 'fill', grow: 470, maxWidth: 470 } }),
      ],
      {
        autoLayout: al({ direction: 'row', gap: 30 }),
      },
    )
    const b = at(page([row], { autoLayout: al({ align: 'start' }) }), 1440)
    expect(xywh(b.get('card'))).toEqual([0, 0, 100, 10])
    expect(xywh(b.get('pic'))).toEqual([130, 0, 470, 10])
  })

  it('a fill raised to its minimum takes its room from the other fills', () => {
    const row = group(
      'r',
      1000,
      100,
      [
        box('a', 1, 10, { layout: { width: 'fill', minWidth: 400 } }),
        box('b', 1, 10, { layout: { width: 'fill', grow: 3 } }),
      ],
      {
        autoLayout: al({ direction: 'row' }),
      },
    )
    const b = at(page([row], { autoLayout: al({ align: 'start' }) }), 1440)
    expect(xywh(b.get('a'))).toEqual([0, 0, 400, 10])
    expect(xywh(b.get('b'))).toEqual([400, 0, 600, 10])
  })

  it('a filling child takes the height a column has left', () => {
    const fill = (grow?: number, more: object = {}) => ({
      layout: { height: 'fill' as const, ...(grow ? { grow } : {}), ...more },
    })
    const col = (h: number, children: CanvasElement[], layout: object = {}) => {
      const b = at(
        page([group('g', 400, h, children, { autoLayout: al({ gap: 10 }), layout })]),
        1440,
      )
      return children.map((c) => b.get(c.id)!.height).concat(b.get('g')!.height)
    }
    const a = box('a', 100, 50)
    // whatever height it had before: it shrinks as it grows
    expect(col(400, [a, box('b', 100, 900, fill())])).toEqual([50, 340, 400])
    expect(col(400, [box('b', 100, 1, fill(1)), box('c', 100, 1, fill(3))])).toEqual([
      97.5, 292.5, 400,
    ])
    // a text grows from its lines, a shape from its minimum
    expect(col(400, [a, text('t', 60, fill())])).toEqual([50, 340, 400])
    expect(col(80, [a, text('t', 60, fill())])[1]).toBe(60)
    expect(col(80, [a, box('b', 100, 1, fill(1, { minHeight: 40 }))])[1]).toBe(40)
    // a hugging column has room up to its minimum height only
    const hug = { height: 'hug' }
    expect(col(1, [a, box('b', 100, 70, fill())], { ...hug, minHeight: 300 })).toEqual([
      50, 240, 300,
    ])
    expect(col(1, [a, box('b', 100, 70, fill())], hug)).toEqual([50, 70, 130])
    expect(col(1, [a, box('b', 100, 70, fill(1, { minHeight: 0 }))], hug)).toEqual([50, 70, 130])
  })

  it('filling children share a height as CSS flex does', () => {
    const fill = (more: object = {}) => ({ height: 'fill' as const, ...more })
    const inner = (id: string, layout: object, ...kids: CanvasElement[]) =>
      group(id, 400, 1, kids, { autoLayout: al(), layout })
    const column = (...kids: CanvasElement[]) => {
      const g = inner('col', { height: 'fixed' }, ...kids)
      const b = at(page([{ ...g, height: 400 } as CanvasElement]), 1440)
      return kids.map((c) => b.get(c.id)!.height)
    }
    // a filling column's own filling picture never feeds its last height back
    const nested = inner('in', fill(), box('p', 100, 180, { layout: fill() }))
    expect(column(nested, box('q', 100, 27, { layout: fill() }))).toEqual([200, 200])
    // a minimum holds, it is not a head start
    const small = (id: string, more: object) => inner(id, fill(more), box(id + '1', 100, 20))
    expect(column(small('m', { minHeight: 120 }), small('n', {}))).toEqual([200, 200])
    expect(column(small('m', { minHeight: 300 }), small('n', {}))).toEqual([300, 100])
    // shares under 1 leave the rest
    expect(column(box('h', 100, 1, { layout: fill({ grow: 0.5 }) }))).toEqual([200])
  })

  it("a filling text pushes a card's button down to the end of its stretched row", () => {
    const card = (id: string, words: number) =>
      group(
        id,
        200,
        1,
        [text(`${id}-t`, words, { layout: { height: 'fill' } }), box(`${id}-b`, 100, 40)],
        { autoLayout: al(), layout: { height: 'hug' } },
      )
    const row = group('r', 400, 1, [card('one', 20), card('two', 100)], {
      autoLayout: al({ direction: 'row', align: 'stretch' }),
      layout: { height: 'hug' },
    })
    const b = at(page([row]), 1440)
    expect(b.get('two')!.height).toBe(140)
    expect(b.get('one-b')!.y).toBe(b.get('two-b')!.y)
  })

  it('a fixed-height row aligns its children across its own height', () => {
    const row = group('r', 400, 300, [box('a', 50, 50)], {
      autoLayout: al({ direction: 'row', align: 'center' }),
      layout: { height: 'fixed' },
    })
    const b = at(page([row]), 1440)
    expect(xywh(b.get('a'))).toEqual([0, 125, 50, 50])
  })

  it('hug groups take their content size', () => {
    const g = group('g', 300, 999, [text('t', 50)], {
      autoLayout: al(),
      layout: { width: 'fill', height: 'hug' },
    })
    const b = at(page([g]), 1440)
    // a fixed 200 px text of 500 px: three lines
    expect(b.get('g')!.height).toBe(60)
    expect(b.get('t')!.width).toBe(200)
  })

  it('wrap moves children to the next line', () => {
    const kids = ['a', 'b', 'c'].map((id) => box(id, 300, 50))
    const row = group('r', 700, 0, kids, {
      autoLayout: al({ direction: 'row', gap: 20, wrap: true, lineGap: 10 }),
      layout: { height: 'hug' },
    })
    const b = at(page([row]), 1440)
    expect(xywh(b.get('c'))).toEqual([0, 60, 300, 50])
    expect(b.get('r')!.height).toBe(110)
  })

  it('justify space-between spreads children', () => {
    const row = group('r', 1000, 50, [box('a', 100, 50), box('b', 100, 50), box('c', 100, 50)], {
      autoLayout: al({ direction: 'row', justify: 'space-between' }),
    })
    const b = at(page([row]), 1440)
    expect(b.get('b')!.x).toBe(450)
    expect(b.get('c')!.x).toBe(900)
  })

  it('align stretch fills the cross axis', () => {
    const col = group(
      'c',
      600,
      0,
      [
        group('inner', 100, 40, [], {
          autoLayout: al(),
          layout: { width: 'hug', height: 'fixed' },
        }),
      ],
      {
        autoLayout: al({ align: 'stretch' }),
        layout: { height: 'hug' },
      },
    )
    expect(at(page([col]), 1440).get('inner')!.width).toBe(600)
  })

  it('absolute children follow their constraints', () => {
    const ground = box('bg', 1440, 400, {
      layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
    })
    const badge = base('badge', 1340, 20, 80, 40, {
      type: 'shape',
      shapeId: 'rect',
      layout: { absolute: true, constraints: { h: 'right', v: 'top' } },
    }) as CanvasElement
    const sec = group('s', 1440, 400, [ground, badge, box('t', 200, 100)], {
      autoLayout: al({ padding: { t: 150, r: 0, b: 150, l: 0 } }),
      layout: { width: 'fill', height: 'hug' },
    })
    const b = at(page([sec]), 390)
    expect(xywh(b.get('bg'))).toEqual([0, 0, 390, 400])
    expect(xywh(b.get('badge'))).toEqual([290, 20, 80, 40])
  })

  it("absolute children are measured from the group's stored box at a breakpoint", () => {
    // a group with its own size at tablet: its ground still spans it (left-right from 0 to 0)
    const ground = box('bg', 1440, 88, { layout: { absolute: true } })
    const bar = group('bar', 1440, 88, [ground, box('t', 200, 40)], {
      autoLayout: al(),
      layout: { width: 'fixed', height: 'fixed' },
      responsive: { tablet: { width: 768, height: 87 } },
    })
    const b = at(page([bar]), 768)
    expect(xywh(b.get('bg'))).toEqual([0, 0, 768, 87])
  })

  it('scaled art scales by its stored width at a breakpoint', () => {
    const art = group('art', 200, 200, [box('dot', 100, 100)], {
      scaleContent: true,
      layout: { width: 'fixed', height: 'ratio' },
      responsive: { tablet: { width: 150 } },
    })
    const b = at(page([art]), 768)
    expect(b.get('dot')!.scale).toBeCloseTo(0.75)
    expect(xywh(b.get('dot'))).toEqual([0, 0, 75, 75])
  })

  describe('a hug group with no content in flow (docs/spec/auto-layout.md, Sizing)', () => {
    const ground = (id: string, type: 'image' | 'line', w: number, h: number, more: object = {}) =>
      base(id, 0, 0, w, h, {
        type,
        ...(type === 'image' ? { src: '' } : { stroke: '#000', strokeWidth: 1 }),
        layout: { absolute: true, constraints: { h: 'left-right', v: 'top-bottom' } },
        ...more,
      })
    /** a section as the converter makes it: its design height a floor that tablet drops */
    const section = (
      id: string,
      w: number,
      h: number,
      children: CanvasElement[],
      more: object = {},
    ) =>
      setOverride(
        group(id, w, h, children, {
          autoLayout: al(),
          layout: { width: 'fill', height: 'hug', minHeight: h },
          ...more,
        }),
        'tablet',
        { layout: { minHeight: 0 } },
      )

    it('a hug group of only absolute pictures keeps its design proportions', () => {
      const p = page([section('s', 1440, 960, [ground('pic', 'image', 1440, 960)])])
      expect(xywh(at(p, 1440).get('s'))).toEqual([0, 0, 1440, 960])
      expect(xywh(at(p, 672).get('s'))).toEqual([0, 0, 672, 448])
      expect(xywh(at(p, 672).get('pic'))).toEqual([0, 0, 672, 448])
      expect(xywh(at(p, 390).get('pic'))).toEqual([0, 0, 390, 260])
      // a designed floor still holds
      const floored = setOverride(
        section('f', 1440, 960, [ground('pic2', 'image', 1440, 960)]),
        'tablet',
        { layout: { minHeight: 600 } },
      )
      expect(at(page([floored]), 672).get('f')!.height).toBe(600)
    })

    it('a hug group of only absolute lines keeps its design height', () => {
      const p = page([section('r', 1440, 2, [ground('rule', 'line', 1440, 2)])])
      expect(xywh(at(p, 672).get('r'))).toEqual([0, 0, 672, 2])
      expect(xywh(at(p, 390).get('rule'))).toEqual([0, 0, 390, 2])
    })

    it('a hug group with no shown children hugs its padding', () => {
      const pic = setOverride(ground('pic', 'image', 1440, 960), 'tablet', { hidden: true })
      const s = section('s', 1440, 960, [pic], {
        autoLayout: al({ padding: { t: 10, r: 0, b: 6, l: 0 } }),
      })
      expect(at(page([s]), 672).get('s')!.height).toBe(16)
      // content in flow is hugged as before
      const t = section('t', 1440, 960, [ground('pic3', 'image', 1440, 960), text('x', 10)])
      expect(at(page([t]), 672).get('t')!.height).toBe(20)
    })
  })

  it('scaleContent scales its content', () => {
    const art = group(
      'art',
      600,
      300,
      [base('p', 300, 150, 200, 100, { type: 'shape', shapeId: 'rect' }) as CanvasElement],
      {
        scaleContent: true,
        layout: { width: 'fill', height: 'ratio' },
      },
    )
    const b = at(page([art]), 300)
    expect(xywh(b.get('art'))).toEqual([0, 0, 300, 150])
    expect(xywh(b.get('p'))).toEqual([150, 75, 100, 50])
    expect(b.get('p')!.scale).toBe(0.5)
  })

  it("scaled art's children keep their design visibility at a breakpoint", () => {
    // the canvas and the export draw scaled art as designed: a child's own override never shows
    const tape = setOverride(
      base('t', 0, 0, 100, 20, { type: 'shape', shapeId: 'rect' }) as CanvasElement,
      'tablet',
      { hidden: true },
    )
    const art = group('art', 600, 300, [tape], {
      scaleContent: true,
      layout: { width: 'fill', height: 'ratio' },
    })
    expect(at(page([art]), 800).get('t')!.hidden).toBe(false)
    expect(at(page([art]), 390).get('t')!.hidden).toBe(false)
  })

  it('phone overrides tablet overrides desktop', () => {
    let row = group('r', 1000, 0, [box('a', 100, 50), box('b', 100, 50)], {
      autoLayout: al({ direction: 'row', gap: 10 }),
      layout: { height: 'hug' },
    })
    row = setOverride(row, 'tablet', { autoLayout: { gap: 30 } })
    row = setOverride(row, 'phone', { autoLayout: { direction: 'column' } })
    expect(at(page([row]), 1440).get('b')!.x).toBe(110)
    expect(at(page([row]), 800).get('b')!.x).toBe(130)
    expect(xywh(at(page([row]), 390).get('b'))).toEqual([0, 80, 100, 50])
  })

  it('hidden children take no space', () => {
    const a = setOverride(box('a', 100, 50), 'phone', { hidden: true })
    const b = at(page([a, box('b', 100, 50)]), 390)
    expect(b.get('a')!.hidden).toBe(true)
    expect(b.get('b')!.y).toBe(0)
  })

  it('order reorders children', () => {
    const a = setOverride(box('a', 100, 50), 'phone', { order: 2 })
    const b = at(page([a, box('b', 100, 50)]), 390)
    expect(b.get('a')!.y).toBe(50)
  })

  it('rtl rows run right to left', () => {
    const row = group('r', 1000, 50, [box('a', 100, 50), box('b', 100, 50)], {
      autoLayout: al({ direction: 'row' }),
    })
    const b = at(page([row]), 1440, true)
    // the page's column starts at the right too
    expect(b.get('r')!.x).toBe(440)
    expect(b.get('a')!.x).toBe(1340)
    expect(b.get('b')!.x).toBe(1240)
  })

  it('right-to-left pages mirror every inline-direction spacing', () => {
    // the start padding and margins (`l`) are on the right of an rtl page
    const row = group(
      'r',
      1440,
      50,
      [
        box('a', 100, 50, { layout: { margin: { t: 0, r: 0, b: 0, l: 30 } } }),
        box('b', 100, 50, { layout: { margin: { t: 0, r: 0, b: 0, l: 10 } } }),
      ],
      {
        autoLayout: al({ direction: 'row', padding: { t: 0, r: 20, b: 0, l: 80 } }),
        layout: { width: 'fill' },
      },
    )
    const col = group(
      'c',
      1440,
      100,
      [box('x', 300, 50, { layout: { margin: { t: 0, r: 0, b: 0, l: 40 } } })],
      {
        autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 80 } }),
        layout: { width: 'fill' },
      },
    )
    const ltr = at(page([row, col]), 1440)
    const rtl = at(page([row, col]), 1440, true)
    for (const id of ['a', 'b', 'x']) {
      const l = ltr.get(id)!
      expect(rtl.get(id)!.x).toBe(1440 - l.x - l.width)
    }
    expect(rtl.get('a')!.x).toBe(1440 - 80 - 30 - 100)
    expect(rtl.get('x')!.x).toBe(1440 - 80 - 40 - 300)
  })

  it('a bottom bar of a right-to-left column starts at the right', () => {
    const col = group(
      'c',
      400,
      800,
      [box('t', 100, 50), box('bar', 200, 50, { layout: { pin: 'bottom' } })],
      {
        autoLayout: al({ padding: { t: 0, r: 0, b: 0, l: 10 } }),
        layout: { height: 'fixed' },
      },
    )
    const b = at(page([col]), 1440, true)
    const c = b.get('c')!
    expect(b.get('bar')!.x).toBe(c.x + 400 - 10 - 200)
    expect(b.get('t')!.x).toBe(c.x + 400 - 10 - 100)
  })

  it("relayout at the document width keeps a converted page's design boxes", () => {
    const row = group(
      'r',
      1440,
      0,
      [
        box('a', 1, 200, { layout: { width: 'fill', grow: 560, height: 'fixed' } }),
        box('b', 1, 200, { layout: { width: 'fill', grow: 560 } }),
      ],
      {
        autoLayout: al({ direction: 'row', gap: 80, padding: { t: 40, r: 120, b: 40, l: 120 } }),
        layout: { width: 'fill', height: 'hug' },
      },
    )
    const p = relayoutPage(page([row]), 1440, measure)
    const r = p.elements[0] as Extract<CanvasElement, { type: 'group' }>
    expect([r.width, r.height]).toEqual([1440, 280])
    expect(r.children.map((c) => [c.x, c.y, c.width])).toEqual([
      [120, 40, 560],
      [760, 40, 560],
    ])
    expect(p.height).toBe(280)
    // and again: stable
    expect(relayoutPage(p, 1440, measure)).toEqual(p)
  })

  it('a background covering its group stretches with it without constraints', () => {
    const bar = group(
      'bar',
      390,
      60,
      [box('bg', 390, 60, { layout: { absolute: true } }), box('t', 100, 20)],
      {
        autoLayout: al({ padding: { t: 20, r: 0, b: 20, l: 0 } }),
        layout: { width: 'fill', height: 'hug' },
      },
    )
    const b = at(page([bar]), 430)
    expect(xywh(b.get('bg'))).toEqual([0, 0, 430, 60])
  })

  it('a floating child stays where it was designed on the screen', () => {
    const fab = base('fab', 1340, 800, 60, 60, {
      type: 'shape',
      shapeId: 'circle',
      layout: { pin: 'stay', constraints: { h: 'right', v: 'bottom' } },
    }) as CanvasElement
    const { boxes } = resolveLayout(
      page([box('a', 100, 2000), fab], { height: 900 }),
      390,
      measure,
      { designWidth: 1440, viewportHeight: 844 },
    )
    expect(xywh(boxes.get('fab'))).toEqual([290, 744, 60, 60])
    expect(boxes.get('a')!.y).toBe(0)
  })

  it('order falls back to the array index, hidden siblings included', () => {
    const a = setOverride(box('a', 100, 50), 'phone', { hidden: true })
    const c = setOverride(box('c', 100, 50), 'phone', { order: 1 })
    const b = at(page([a, box('b', 100, 50), c]), 390)
    // b keeps index 1, c takes order 1 and comes after it (ties keep array order)
    expect(b.get('b')!.y).toBe(0)
    expect(b.get('c')!.y).toBe(50)
  })

  it('a text deep in hugging groups is measured once per width', () => {
    // a hugging level that measured its content before placing it, and again inside, would
    // measure the text once per level
    let calls = 0
    const counted: MeasureText = (el, w, f) => (calls++, measure(el, w, f))
    let inner: CanvasElement = text('t', 300)
    for (let i = 0; i < 6; i++)
      inner = group(`g${i}`, 400, 0, [inner], {
        autoLayout: al(),
        layout: { width: 'fill', height: 'hug' },
      })
    const b = resolveLayout(page([inner]), 1440, counted, { designWidth: 1440 }).boxes
    expect(calls).toBe(1)
    expect(xywh(b.get('g5'))?.[3]).toBe(300)
  })

  it('a page without a height takes the document height', () => {
    const p = {
      ...page([
        box('a', 100, 50, {
          y: 800,
          layout: { absolute: true, constraints: { h: 'left', v: 'bottom' } },
        }),
      ]),
      height: undefined,
      autoLayout: undefined,
    } as unknown as Page
    const { boxes } = resolveLayout(p, 1440, measure, { designWidth: 1440, designHeight: 900 })
    expect(boxes.get('a')!.y).toBe(800)
  })
})
