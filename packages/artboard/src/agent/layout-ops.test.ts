// SPDX-License-Identifier: Apache-2.0
// The auto layout, sizing, constraint and breakpoint ops of design_apply (docs/spec/agent-
// editors.md, Design and Slides › Auto layout, sizing, constraints and breakpoints): what the
// Layout popover writes, by the agent, checked in the document and in the resolved layout.
import { describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import type { ArtboardDocument, AutoLayout, CanvasElement, GroupElement, Page } from '../types'
import { createDocument, createImage, createShape, createText } from '../utils/factory'
import { resolveLayout, type MeasureText, type Resolved } from '../layout/resolve'
import { serializeDoc } from '../export/gladoffice-file'
import { editor } from '../store/editorStore.svelte'
import { applyDesignOps, describeDesign } from './design-ops'
import { createArtboardAgentSurface } from './surface'

const measure: MeasureText = (el) => el.height

const al = (more: Partial<AutoLayout> = {}): AutoLayout => ({
  direction: 'column',
  gap: 0,
  padding: { t: 0, r: 0, b: 0, l: 0 },
  align: 'start',
  justify: 'start',
  ...more,
})
const shape = (id: string, x: number, w = 300, h = 200, more: object = {}) =>
  Object.assign(createShape({ x, y: 0, width: w, height: h, fill: '#4472c4' }), { id, ...more })
const group = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  children: CanvasElement[],
  more: object = {},
): GroupElement => ({
  id,
  type: 'group',
  x,
  y,
  width: w,
  height: h,
  rotation: 0,
  opacity: 1,
  children,
  ...more,
})

/**
 * A website page laid out as write_design leaves it: a column page holding a nav row and a
 * section (a column, padding 40, gap 24) with a heading and a row of three 300 × 200 cards.
 */
function site(kind: ArtboardDocument['kind'] = 'site'): ArtboardDocument {
  const doc = createDocument({ name: 'Studio', width: 1440, height: 1024 })
  doc.kind = kind
  const heading = Object.assign(
    createText({ text: 'Our work', x: 40, y: 40, width: 600, height: 60, fontSize: 48 }),
    { id: 'h', layout: { height: 'fixed' as const } },
  )
  const link = Object.assign(createText({ text: 'Book now', x: 0, y: 0, width: 120, height: 24 }), {
    id: 'cta',
    link: { url: 'https://example.com/book' },
    layout: { height: 'fixed' as const },
  })
  const nav = group('nav', 0, 0, 1440, 64, [link, shape('logo', 140, 40, 24)], {
    autoLayout: al({ direction: 'row', gap: 16, padding: { t: 20, r: 40, b: 20, l: 40 } }),
    layout: { width: 'fill' },
  })
  const cards = group(
    'cards',
    40,
    124,
    1360,
    200,
    [shape('c1', 0), shape('c2', 320), shape('c3', 640)],
    {
      autoLayout: al({ direction: 'row', gap: 20 }),
      layout: { width: 'fill' },
    },
  )
  // a picture as the converter leaves it: its height follows its width
  const pic = Object.assign(createImage({ src: '', x: 40, y: 348, width: 400, height: 300 }), {
    id: 'pic',
    layout: { height: 'ratio' as const },
  })
  const sec = group('sec', 0, 64, 1440, 688, [heading, cards, pic], {
    role: 'section',
    autoLayout: al({ gap: 24, padding: { t: 40, r: 40, b: 40, l: 40 } }),
    layout: { width: 'fill', height: 'hug' },
  })
  const free = group('free', 0, 752, 1440, 200, [
    shape('f1', 100, 200, 100),
    shape('f2', 400, 200, 100),
  ])
  doc.pages[0]!.elements = [nav, sec, free]
  doc.pages[0]!.autoLayout = al()
  doc.pages[0]!.height = 952
  return doc
}

function run(doc: ArtboardDocument, ops: unknown[]): ArtboardDocument {
  const r = applyDesignOps(doc, ops)
  if ('failure' in r) throw new Error(r.failure.error)
  return r.doc
}
function failure(doc: ArtboardDocument, ops: unknown[]): string {
  const r = applyDesignOps(doc, ops)
  if (!('failure' in r)) throw new Error('the batch was applied')
  return r.failure.error
}
const find = (doc: ArtboardDocument | Page, id: string): CanvasElement => {
  const walk = (list: CanvasElement[]): CanvasElement | undefined => {
    for (const el of list) {
      if (el.id === id) return el
      if (el.type === 'group') {
        const hit = walk(el.children)
        if (hit) return hit
      }
    }
  }
  const pages = 'pages' in doc ? doc.pages : [doc]
  for (const p of pages) {
    const hit = walk(p.elements)
    if (hit) return hit
  }
  throw new Error(`no ${id}`)
}
/** the boxes at a viewport width */
const at = (doc: ArtboardDocument, width: number) =>
  resolveLayout(doc.pages[0]!, width, measure, { designWidth: doc.width, kind: 'site' }).boxes
const box = (b: Map<string, Resolved>, id: string) => {
  const r = b.get(id)!
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    w: Math.round(r.width),
    h: Math.round(r.height),
    hidden: r.hidden,
  }
}

describe('layout ops', () => {
  it('setAutoLayout writes direction, gap, padding, wrap and alignment at each width', () => {
    const doc = run(site(), [
      { op: 'setAutoLayout', id: 'cards', gap: 40, padding: 10, justify: 'center', align: 'end' },
      { op: 'setAutoLayout', id: 'cards', at: 'tablet', wrap: true },
      { op: 'setAutoLayout', id: 'cards', at: 'phone', direction: 'column', gap: 12, wrap: false },
    ])
    const cards = find(doc, 'cards') as GroupElement
    expect(cards.autoLayout).toMatchObject({
      direction: 'row',
      gap: 40,
      padding: { t: 10, r: 10, b: 10, l: 10 },
      justify: 'center',
      align: 'end',
    })
    expect(cards.responsive).toEqual({
      tablet: { autoLayout: { wrap: true } },
      phone: { autoLayout: { direction: 'column', gap: 12, wrap: false } },
    })
    // 1440: one centred row, 40 apart; the stored design is the layout's
    const d = at(doc, 1440)
    expect(box(d, 'c2').x - box(d, 'c1').x).toBe(340)
    expect(box(d, 'c1').x).toBe(Math.round(40 + 10 + (1340 - 980) / 2))
    expect(find(doc, 'c1').x).toBe(box(d, 'c1').x - box(d, 'cards').x)
    // 768: the row wraps, the third card on a line of its own
    const t = at(doc, 768)
    expect(box(t, 'c3').y).toBeGreaterThan(box(t, 'c1').y)
    // 390: a column, 12 apart
    const p = at(doc, 390)
    expect(box(p, 'c2').x).toBe(box(p, 'c1').x)
    expect(box(p, 'c2').y - box(p, 'c1').y).toBe(box(p, 'c1').h + 12)
  })

  it('setAutoLayout turns auto layout on and off as the switch does', () => {
    const doc = run(site(), [
      { op: 'setAutoLayout', id: 'free', on: true },
      { op: 'setAutoLayout', id: 'cards', on: false },
    ])
    expect((find(doc, 'free') as GroupElement).autoLayout).toBeDefined()
    expect((find(doc, 'cards') as GroupElement).autoLayout).toBeUndefined()
    // nothing moves on the page at the design width (the converter may wrap children in rows)
    const was = at(site(), 1440)
    const now = at(doc, 1440)
    for (const id of ['f1', 'f2', 'c1', 'c2', 'c3']) expect(box(now, id), id).toEqual(box(was, id))
    expect(failure(site(), [{ op: 'setAutoLayout', id: 'free', at: 'tablet', on: true }])).toMatch(
      /at the design width/,
    )
    expect(failure(site(), [{ op: 'setAutoLayout', id: 'free', gap: 10 }])).toMatch(
      /no auto layout: turn it on with on: true/,
    )
    expect(failure(site(), [{ op: 'setAutoLayout', id: 'c1', gap: 10 }])).toMatch(
      /"c1" is a shape, not a group/,
    )
    expect(failure(site(), [{ op: 'setAutoLayout', id: 'sec', wrap: true }])).toMatch(/row/)
  })

  it('setSizing makes a child fill, hug or keep its size with grow, min and max', () => {
    const doc = run(site(), [
      { op: 'setSizing', id: 'c1', width: 'fill', grow: 2 },
      { op: 'setSizing', id: 'c2', width: 'fill', grow: 1, maxWidth: 200 },
      { op: 'setSizing', id: 'cards', height: 'hug' },
      { op: 'setSizing', id: 'c1', at: 'phone', width: 'fixed', minWidth: null },
      { op: 'setSizing', id: 'h', margin: { t: 0, r: 0, b: 8, l: 0 } },
    ])
    expect(find(doc, 'c1').layout).toEqual({ width: 'fill', grow: 2 })
    expect(find(doc, 'c2').layout).toEqual({ width: 'fill', grow: 1, maxWidth: 200 })
    expect(find(doc, 'c1').responsive).toEqual({ phone: { layout: { width: 'fixed' } } })
    expect(find(doc, 'h').layout?.margin).toEqual({ t: 0, r: 0, b: 8, l: 0 })
    // 1440: 1360 less the fixed card and two gaps; the capped fill gives the rest to the other
    const d = at(doc, 1440)
    expect(box(d, 'c2').w).toBe(200)
    expect(box(d, 'c1').w).toBe(1360 - 300 - 40 - 200)
    expect(find(doc, 'c1').width).toBe(box(d, 'c1').w)
    // 768: a narrower row, 348 px to share 2 : 1, under the cap
    const t = at(doc, 768)
    expect(box(t, 'c2').w).toBe(116)
    expect(box(t, 'c1').w).toBe(232)
    // 390: fixed there, the first card takes its stored width (820), capped at its row
    const p = at(doc, 390)
    expect(box(p, 'c1').w).toBe(Math.min(find(doc, 'c1').width, box(p, 'cards').w))
    expect(box(p, 'c1').w).toBe(390 - 80)
    // refused with the reason
    expect(failure(site(), [{ op: 'setSizing', id: 'c1', width: 'hug' }])).toMatch(
      /only a text or a group can hug/,
    )
    expect(failure(site(), [{ op: 'setSizing', id: 'h', height: 'ratio' }])).toMatch(
      /a text has no ratio height/,
    )
    expect(failure(site(), [{ op: 'setSizing', id: 'c1', minWidth: 300, maxWidth: 100 }])).toMatch(
      /minWidth 300 is above maxWidth 100/,
    )
    expect(failure(site(), [{ op: 'setSizing', id: 'f1', width: 'fill' }])).toMatch(
      /not laid out by auto layout.*setConstraints/,
    )
    expect(failure(site(), [{ op: 'setSizing', id: 'c1', grow: 0 }])).toMatch(/grow/)
  })

  it('setConstraints takes a child out of the flow and pins it', () => {
    const doc = run(site(), [
      { op: 'setConstraints', id: 'c3', absolute: true, h: 'right', v: 'bottom' },
      { op: 'setConstraints', id: 'f1', h: 'scale' },
      { op: 'setConstraints', id: 'nav', pin: 'top' },
      { op: 'setConstraints', id: 'c2', at: 'phone', absolute: true },
    ])
    expect(find(doc, 'c3').layout).toEqual({
      absolute: true,
      constraints: { h: 'right', v: 'bottom' },
    })
    expect(find(doc, 'f1').layout).toEqual({ constraints: { h: 'scale', v: 'top' } })
    expect(find(doc, 'nav').layout).toEqual({ width: 'fill', pin: 'top' })
    expect(find(doc, 'c2').responsive).toEqual({ phone: { layout: { absolute: true } } })
    // the third card keeps its distance from the row's right edge at every width
    const right = (b: Map<string, Resolved>) =>
      box(b, 'cards').x + box(b, 'cards').w - (box(b, 'c3').x + box(b, 'c3').w)
    const stored = 1360 - (640 + 300)
    expect(right(at(doc, 1440))).toBe(stored)
    expect(right(at(doc, 768))).toBe(stored)
    // only two cards flow now: the second follows the first
    const d = at(doc, 1440)
    expect(box(d, 'c2').x - box(d, 'c1').x).toBe(320)
    // 390: the second card is out of the flow too
    expect(box(at(doc, 390), 'c2').hidden).toBe(false)
    expect(failure(site(), [{ op: 'setConstraints', id: 'c1', h: 'right' }])).toMatch(
      /laid out by its parent's auto layout: give absolute: true/,
    )
    expect(failure(site(), [{ op: 'setConstraints', id: 'f1', absolute: true }])).toMatch(
      /only a child of an auto layout/,
    )
    const off = run(doc, [{ op: 'setConstraints', id: 'nav', pin: null }])
    expect(find(off, 'nav').layout).toEqual({ width: 'fill' })
  })

  it('setBreakpoint hides, reorders and resizes at tablet and phone', () => {
    const doc = run(site(), [
      { op: 'setBreakpoint', id: 'c2', at: 'phone', hidden: true },
      { op: 'setBreakpoint', id: 'c3', at: 'tablet', index: 0 },
      { op: 'setBreakpoint', id: 'c1', at: 'tablet', width: 150 },
      { op: 'setBreakpoint', id: 'h', at: 'phone', fontSize: 32, align: 'center', lineHeight: 1.3 },
    ])
    // moving c3 first at tablet writes the order of the siblings whose place changed
    expect(find(doc, 'c2').responsive).toEqual({ tablet: { order: 2 }, phone: { hidden: true } })
    expect(find(doc, 'c1').responsive?.tablet).toMatchObject({ width: 150 })
    expect(find(doc, 'h').responsive).toEqual({
      phone: { fontSize: 32, align: 'center', lineHeight: 1.3 },
    })
    const d = at(doc, 1440)
    expect(box(d, 'c1').x).toBeLessThan(box(d, 'c2').x)
    expect(box(d, 'c2').x).toBeLessThan(box(d, 'c3').x)
    const t = at(doc, 768)
    expect(box(t, 'c3').x).toBeLessThan(box(t, 'c1').x)
    expect(box(t, 'c1').w).toBe(150)
    const p = at(doc, 390)
    expect(box(p, 'c2').hidden).toBe(true)
    expect(box(p, 'c3').x).toBeLessThan(box(p, 'c1').x)
    // refused with the reason
    expect(failure(site(), [{ op: 'setBreakpoint', id: 'c1', at: 'tablet', x: 10 }])).toMatch(
      /x and y place an element taken out of the flow/,
    )
    const filled = run(site(), [{ op: 'setSizing', id: 'c1', width: 'fill' }])
    expect(failure(filled, [{ op: 'setBreakpoint', id: 'c1', at: 'tablet', width: 100 }])).toMatch(
      /width fill: a px width needs fixed sizing/,
    )
    expect(
      failure(site(), [{ op: 'setBreakpoint', id: 'c1', at: 'tablet', fontSize: 20 }]),
    ).toMatch(/fontSize: only a text/)
    expect(failure(site(), [{ op: 'setBreakpoint', id: 'c1', at: 'tablet', index: 9 }])).toMatch(
      /index 9: 0..2/,
    )
    expect(
      failure(site(), [{ op: 'setBreakpoint', id: 'c1', at: 'desktop', hidden: true }]),
    ).toMatch(/at/)
  })

  it('setBreakpoint writes the mobile patterns where they apply', () => {
    const doc = run(site(), [
      { op: 'setBreakpoint', id: 'nav', at: 'tablet', collapse: true },
      { op: 'setBreakpoint', id: 'nav', at: 'phone', collapse: false },
      { op: 'setBreakpoint', id: 'sec', at: 'phone', accordion: true },
      { op: 'setBreakpoint', id: 'cards', at: 'phone', swipe: true },
      { op: 'setBreakpoint', id: 'pic', at: 'phone', ratio: 1 },
      { op: 'setBreakpoint', id: 'cta', at: 'phone', stickyCta: true },
    ])
    expect(find(doc, 'nav').responsive).toEqual({
      tablet: { collapse: true },
      phone: { collapse: false },
    })
    expect(find(doc, 'sec').responsive).toEqual({ phone: { accordion: true } })
    expect(find(doc, 'cards').responsive).toEqual({ phone: { autoLayout: { swipe: true } } })
    expect(find(doc, 'pic').responsive).toEqual({ phone: { layout: { ratio: 1 } } })
    expect(doc.pages[0]!.responsive).toEqual({ phone: { ctaBar: 'cta' } })
    // 390: a swipe row runs past the screen's edge, a square picture
    const p = at(doc, 390)
    expect(box(p, 'c3').x + box(p, 'c3').w).toBeGreaterThan(390)
    expect(box(p, 'pic').w).toBe(box(p, 'pic').h)
    // its own ratio again, though the design or the tablet has one
    const own = run(doc, [{ op: 'setBreakpoint', id: 'pic', at: 'phone', ratio: null }])
    expect(find(own, 'pic').responsive).toEqual({ phone: { layout: { ratio: 0 } } })
    const off = run(doc, [{ op: 'setBreakpoint', id: 'cta', at: 'phone', stickyCta: false }])
    expect(off.pages[0]!.responsive).toBeUndefined()
    // each only where the popover offers it
    const no = (op: object) => failure(site(), [{ op: 'setBreakpoint', ...op }])
    expect(no({ id: 'cards', at: 'phone', accordion: true })).toMatch(/accordion: only a column/)
    expect(no({ id: 'sec', at: 'phone', swipe: true })).toMatch(/swipe: only a row/)
    expect(no({ id: 'c1', at: 'phone', collapse: true })).toMatch(
      /collapse: only a group with auto layout/,
    )
    expect(no({ id: 'c1', at: 'phone', ratio: 1 })).toMatch(/ratio: only a picture/)
    expect(no({ id: 'h', at: 'phone', stickyCta: true })).toMatch(
      /stickyCta: only an element with a link/,
    )
    expect(no({ id: 'cta', at: 'tablet', stickyCta: true })).toMatch(/stickyCta: only at phone/)
  })

  it('setBreakpoint reset removes a whole override or some fields', () => {
    const doc = run(site(), [
      { op: 'setBreakpoint', id: 'h', at: 'tablet', fontSize: 36, align: 'center' },
      { op: 'setSizing', id: 'c1', at: 'tablet', width: 'fill' },
      { op: 'setBreakpoint', id: 'c1', at: 'tablet', hidden: true },
    ])
    const some = run(doc, [{ op: 'setBreakpoint', id: 'h', at: 'tablet', reset: ['fontSize'] }])
    expect(find(some, 'h').responsive).toEqual({ tablet: { align: 'center' } })
    const sub = run(doc, [{ op: 'setBreakpoint', id: 'c1', at: 'tablet', reset: ['layout.width'] }])
    expect(find(sub, 'c1').responsive).toEqual({ tablet: { hidden: true } })
    const all = run(doc, [{ op: 'setBreakpoint', id: 'c1', at: 'tablet', reset: true }])
    expect(find(all, 'c1').responsive).toBeUndefined()
    expect(
      failure(doc, [{ op: 'setBreakpoint', id: 'h', at: 'tablet', reset: ['colour'] }]),
    ).toMatch(/reset: "colour" is not a breakpoint field/)
  })

  it('makePageResponsive converts a website page', () => {
    const doc = site()
    doc.pages.push({
      id: 'p2',
      background: '#ffffff',
      height: 900,
      elements: [
        Object.assign(
          createText({ text: 'About us', x: 100, y: 100, width: 600, height: 60, fontSize: 48 }),
          { id: 't2' },
        ),
        shape('s2', 100, 600, 300, { y: 200 }),
      ],
    })
    const out = run(doc, [{ op: 'makePageResponsive', page: 1 }])
    expect(out.pages[1]!.autoLayout).toBeDefined()
    expect(failure(out, [{ op: 'makePageResponsive', page: 1 }])).toMatch(/already laid out/)
    expect(failure(site('app'), [{ op: 'makePageResponsive', page: 0 }])).toMatch(/websites only/)
  })

  it('a page of texts added without a height can be made responsive; a refusal names the element', () => {
    const page = (height?: number) => {
      const text = { type: 'text', x: 80, width: 900, lineHeight: 1.5, height }
      const bar = { type: 'shape', x: 0, y: 720, width: 1440, height: 180, fill: '#1D2B36' }
      const lines = 'Coupure Links 120\nMonday to Friday'
      return [
        { op: 'addPage' },
        { ...text, id: 'mail', y: 580, fontSize: 22, text: 'hello@example.com' },
        { ...bar, id: 'bar' },
        { ...text, id: 'foot', y: 770, fontSize: 18, text: lines },
      ].map((e) => ('op' in e ? e : { op: 'addElement', page: 1, element: e }))
    }
    const responsive = { op: 'makePageResponsive', page: 1 }
    const out = run(site(), [...page(), responsive])
    expect(out.pages[1]!.autoLayout).toBeDefined()
    expect(find(out, 'mail').height).toBe(33)
    expect(failure(site(), [...page(50), responsive])).toMatch(/\(element "foot" by 17 px\)/)
  })

  it('layout ops refuse what the Layout popover does not offer, with the reason', () => {
    for (const kind of ['design', 'deck'] as const)
      expect(failure(site(kind), [{ op: 'setSizing', id: 'c1', width: 'fill' }])).toMatch(
        /websites and apps/,
      )
    // an app's design is its phone: it has a tablet, no phone
    expect(
      failure(site('app'), [{ op: 'setBreakpoint', id: 'c1', at: 'phone', hidden: true }]),
    ).toMatch(/an app has no phone breakpoint/)
    expect(
      run(site('app'), [{ op: 'setBreakpoint', id: 'c1', at: 'tablet', hidden: true }]),
    ).toBeDefined()
    expect(failure(site(), [{ op: 'setSizing', id: 'nope', width: 'fill' }])).toMatch(
      /no element "nope"/,
    )
  })

  it('layout ops relay out the stored design in the CLI as in the app', () => {
    const doc = run(site(), [{ op: 'setAutoLayout', id: 'sec', gap: 50 }])
    const b = at(doc, 1440)
    for (const id of ['h', 'cards', 'pic']) {
      const el = find(doc, id)
      expect([el.y, el.height], id).toEqual([box(b, id).y - box(b, 'sec').y, box(b, id).h])
    }
    expect(find(doc, 'cards').y).toBe(40 + 60 + 50)
    // design read shows what the ops wrote
    const read = describeDesign(doc).pages[0]!
    expect(read.autoLayout).toMatchObject({ direction: 'column' })
    const sec = read.elements.find((e) => e.id === 'sec')!
    expect(sec.autoLayout).toMatchObject({ gap: 50 })
    expect(sec.layout).toEqual({ width: 'fill', height: 'hug' })
  })

  it('each layout op is one undo step', async () => {
    editor.loadDoc(site())
    const agent = createArtboardAgentSurface()
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    const before = serializeDoc(editor.doc)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'layout', attachmentIds: [] }))
    const result = value(
      await agent.execute({
        runId: 'layout',
        call: {
          id: 'c1',
          name: 'design_apply',
          input: {
            ops: [
              { op: 'setAutoLayout', id: 'cards', gap: 32 },
              { op: 'setSizing', id: 'c1', width: 'fill' },
              { op: 'setConstraints', id: 'nav', pin: 'top' },
              { op: 'setBreakpoint', id: 'c2', at: 'phone', hidden: true },
            ],
          },
        },
      }),
    )
    value(await agent.endRun({ runId: 'layout' }))
    expect(result.isError, result.output).toBeFalsy()
    expect((find(editor.doc, 'cards') as GroupElement).autoLayout?.gap).toBe(32)
    expect(find(editor.doc, 'c2').responsive).toEqual({ phone: { hidden: true } })
    expect(value(await agent.undoRun({ runId: 'layout' }))).toBe('undone')
    expect(serializeDoc(editor.doc)).toBe(before)
  })
})
