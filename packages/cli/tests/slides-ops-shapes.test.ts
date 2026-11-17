// SPDX-License-Identifier: Apache-2.0
// The slides shape, arrange, effect, chart, diagram, animation and comment ops through
// `slides apply`, read back from the saved deck (docs/testing/coverage/ai-design.json,
// slides-op.*).
import { describe, expect, it } from 'vitest'
import type { ChartElement, GroupElement, TextElement } from '@gladoffice/pptx-engine'
import {
  INCH,
  applyOk,
  applyOps,
  businessDeck,
  model,
  named,
  part,
  readDeck,
} from './slides-ops-helpers'

const T = 60_000
const shapeOf = async (file: string) =>
  named((await model(file)).slides[2]!.elements, 'TextBox 2') as TextElement

/** the business deck with three rectangles on its last slide (ids in `ids`) */
async function withShapes() {
  const { file } = businessDeck()
  const added = await applyOk(
    file,
    [0, 1, 2].map((i) => ({
      op: 'addElement',
      target: { slide: 4 },
      kind: 'rect',
      offset: { x: (1 + i * 2) * INCH, y: 5 * INCH, cx: INCH, cy: INCH / 2 },
      fill: '#1A73E8',
    })),
  )
  const before = (await readDeck(file)).pages[4].elements.map((e: { id: string }) => e.id)
  expect(added.records).toHaveLength(3)
  return { file, ids: before.slice(2) as string[] }
}

describe('slides ops: geometry and text body', () => {
  it(
    'setShapeGeometry, setShapeAdjust and setShapeCustomGeometry reshape a shape and keep its text',
    async () => {
      const { file } = businessDeck()
      const target = { slide: 2, el: 'e_3' }
      await applyOk(file, [
        { op: 'setShapeGeometry', target, prst: 'roundRect' },
        { op: 'setShapeAdjust', target, adjust: { adj: 30000 } },
      ])
      let shape = await shapeOf(file)
      expect(shape.presetGeometry).toBe('roundRect')
      expect(shape.adjust).toEqual({ adj: 30000 })
      expect(shape.text!.paragraphs[0]!.runs[0]!.text).toBe('Key Results')
      const { cx, cy } = shape.transform.offset
      await applyOk(file, [
        {
          op: 'setShapeCustomGeometry',
          target,
          path: {
            w: cx,
            h: cy,
            cmds: [
              { op: 'M', pts: [0, cy] },
              { op: 'L', pts: [cx / 2, 0] },
              { op: 'L', pts: [cx, cy] },
              { op: 'Z', pts: [] },
            ],
          },
        },
      ])
      shape = await shapeOf(file)
      expect(shape.customGeometry?.path).toBeTruthy()
      expect(await part(file, 'ppt/slides/slide3.xml')).toMatch(/<a:custGeom>[\s\S]*<a:moveTo>/)
      expect(shape.text!.paragraphs[0]!.runs[0]!.text).toBe('Key Results')
    },
    T,
  )

  it(
    'setTextAnchor and setTextBodyProps set the text box anchor, autofit, insets and wrap',
    async () => {
      const { file } = businessDeck()
      const target = { slide: 2, el: 'e_3' }
      await applyOk(file, [
        { op: 'setTextAnchor', target, anchor: 'bottom' },
        {
          op: 'setTextBodyProps',
          target,
          props: {
            autofit: 'shrink',
            insets: { l: 182880, r: 182880 },
            wrap: false,
            vert: 'vert270',
          },
        },
      ])
      const body = (await shapeOf(file)).text!
      expect(body.anchor).toBe('bottom')
      expect(body.autofit).toBe('shrink')
      expect(body.insets).toMatchObject({ l: 182880, r: 182880 })
      expect(body.wrap).toBe(false)
      expect(await part(file, 'ppt/slides/slide3.xml')).toMatch(/<a:bodyPr[^>]*vert="vert270"/)
    },
    T,
  )

  it(
    'setEffects sets a shadow and a glow, and null clears the shadow',
    async () => {
      const { file } = businessDeck()
      const target = { slide: 2, el: 'e_3' }
      await applyOk(file, [
        {
          op: 'setEffects',
          target,
          effects: {
            shadow: { color: '#00000066', blurRad: 50800, dist: 38100, dirDeg: 90 },
            glow: { color: '#FFC000', radius: 63500 },
          },
        },
      ])
      let shape = await shapeOf(file)
      expect(shape.shadow).toMatchObject({ blurRad: 50800, dist: 38100, dirDeg: 90 })
      expect(shape.glow).toMatchObject({ radius: 63500 })
      await applyOk(file, [{ op: 'setEffects', target, effects: { shadow: null } }])
      shape = await shapeOf(file)
      expect(shape.shadow).toBeUndefined()
      expect(shape.glow).toMatchObject({ radius: 63500 })
    },
    T,
  )
})

describe('slides ops: arrange', () => {
  it(
    'distributeElements evens the gaps between three shapes',
    async () => {
      const { file, ids } = await withShapes()
      await applyOk(file, [
        {
          op: 'setTransform',
          target: { slide: 4, el: ids[1] },
          box: { x: 2 * INCH, y: 5 * INCH, cx: INCH, cy: INCH / 2 },
        },
        { op: 'distributeElements', target: { slide: 4 }, els: ids, axis: 'horizontal' },
      ])
      const els = (await readDeck(file)).pages[4].elements
      const [a, b, c] = ids.map((id) => els.find((e: { id: string }) => e.id === id).box)
      expect(b.x - (a.x + a.cx)).toBe(c.x - (b.x + b.cx))
      expect(a.x).toBe(INCH)
      expect(c.x).toBe(5 * INCH)
    },
    T,
  )

  it(
    'groupElements groups shapes, ungroupElement dissolves the group in place',
    async () => {
      const { file, ids } = await withShapes()
      const grouped = await applyOk(file, [
        { op: 'groupElements', target: { slide: 4 }, els: ids.slice(0, 2) },
      ])
      expect(grouped.records[0].created).toHaveLength(1)
      // created ids are parse-time ids: a later batch reads the durable id again (slides_read)
      const groupId = (await readDeck(file)).pages[4].elements.find(
        (e: { type: string }) => e.type === 'group',
      ).id
      let slide = (await model(file)).slides[4]!
      const group = slide.elements.find((e) => e.type === 'group') as GroupElement
      expect(group.children).toHaveLength(2)
      expect(slide.elements).toHaveLength(4)
      await applyOk(file, [{ op: 'ungroupElement', target: { slide: 4, el: groupId } }])
      slide = (await model(file)).slides[4]!
      expect(slide.elements.some((e) => e.type === 'group')).toBe(false)
      expect(slide.elements).toHaveLength(5)
      const xs = slide.elements.filter((e) => e.type === 'shape').map((e) => e.transform.offset.x)
      expect(xs).toEqual(expect.arrayContaining([INCH, 3 * INCH, 5 * INCH]))
    },
    T,
  )

  it(
    'reorderElement moves an element to the back and to the front',
    async () => {
      const { file, ids } = await withShapes()
      await applyOk(file, [{ op: 'reorderElement', target: { slide: 4, el: ids[2] }, dir: 'back' }])
      let order = (await readDeck(file)).pages[4].elements.map((e: { id: string }) => e.id)
      expect(order[0]).toBe(ids[2])
      await applyOk(file, [
        { op: 'reorderElement', target: { slide: 4, el: ids[2] }, dir: 'front' },
      ])
      order = (await readDeck(file)).pages[4].elements.map((e: { id: string }) => e.id)
      expect(order.at(-1)).toBe(ids[2])
      const again = await applyOps(file, [
        { op: 'reorderElement', target: { slide: 4, el: ids[2] }, dir: 'front' },
      ])
      expect(again.code).not.toBe(0)
    },
    T,
  )

  it(
    'setConnectorEndpoints re-routes a line and glues its start to a shape',
    async () => {
      const { file, ids } = await withShapes()
      const added = await applyOk(file, [
        {
          op: 'addElement',
          target: { slide: 4 },
          kind: 'line',
          offset: { x: 0, y: 0, cx: INCH, cy: 0 },
        },
      ])
      const line = added.records[0].created[0]
      const lineId = (await readDeck(file)).pages[4].elements.at(-1).id
      expect(line).toBeTruthy()
      await applyOk(file, [
        {
          op: 'setConnectorEndpoints',
          target: { slide: 4, el: lineId },
          p1: { x: INCH, y: INCH },
          p2: { x: 4 * INCH, y: 3 * INCH },
          start: { targetId: ids[0], idx: 3 },
          end: null,
        },
      ])
      const box = (await readDeck(file)).pages[4].elements.find(
        (e: { id: string }) => e.id === lineId,
      ).box
      expect(box).toEqual({ x: INCH, y: INCH, cx: 3 * INCH, cy: 2 * INCH })
      expect(await part(file, 'ppt/slides/slide5.xml')).toMatch(/<a:stCxn id="\d+" idx="3"\/>/)
    },
    T,
  )
})

describe('slides ops: charts and diagrams', () => {
  it(
    'addChart inserts a native chart and setChart changes its data, title and kind',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        {
          op: 'addChart',
          target: { slide: 4 },
          kind: 'bar',
          title: 'Revenue by quarter',
          categories: ['Q1', 'Q2', 'Q3'],
          series: [{ name: 'Revenue', values: [120, 135, 150] }],
          offset: { x: INCH, y: 3 * INCH, cx: 6 * INCH, cy: 3 * INCH },
        },
      ])
      let chart = (await model(file)).slides[4]!.elements.find(
        (e) => e.type === 'chart',
      ) as ChartElement
      expect(chart.chart).toMatchObject({ kind: 'bar', categories: ['Q1', 'Q2', 'Q3'] })
      expect(chart.chart.series.map((s) => [s.name, s.values])).toEqual([
        ['Revenue', [120, 135, 150]],
      ])
      const id = (await readDeck(file)).pages[4].elements.at(-1).id
      await applyOk(file, [
        {
          op: 'setChart',
          target: { slide: 4, el: id },
          patch: {
            kind: 'line',
            categories: ['Q1', 'Q2', 'Q3', 'Q4'],
            series: [{ name: 'Revenue', values: [120, 135, 150, 170] }],
            title: 'Revenue 2026',
          },
        },
      ])
      chart = (await model(file)).slides[4]!.elements.find(
        (e) => e.type === 'chart',
      ) as ChartElement
      expect(chart.chart).toMatchObject({ kind: 'line', categories: ['Q1', 'Q2', 'Q3', 'Q4'] })
      expect(chart.chart.series[0]!.values).toEqual([120, 135, 150, 170])
      const chartXml = await part(file, 'ppt/charts/chart1.xml')
      expect(chartXml).toContain('Revenue 2026')
      expect(chartXml).toContain('<c:lineChart>')
    },
    T,
  )

  it(
    'addSmartArt builds a diagram of grouped shapes with every item text',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        {
          op: 'addSmartArt',
          target: { slide: 4 },
          layout: 'process',
          items: ['Discover', 'Design', 'Deliver'],
          offset: { x: INCH, y: 3 * INCH, cx: 8 * INCH, cy: 2 * INCH },
        },
      ])
      const els = (await model(file)).slides[4]!.elements
      const group = els.find((e) => e.type === 'group') as GroupElement
      expect(group).toBeDefined()
      const texts = group.children
        .flatMap((c) => (c as TextElement).text?.paragraphs ?? [])
        .map((p) => p.runs.map((r) => r.text).join(''))
        .filter(Boolean)
      expect(texts).toEqual(['Discover', 'Design', 'Deliver'])
    },
    T,
  )
})

describe('slides ops: animations, timing and comments', () => {
  it(
    'setAnimations replaces the timeline of a slide, addressed by element ids',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        {
          op: 'setAnimations',
          target: { slide: 0 },
          items: [
            { sourceId: 'e_2', effect: 'fade', trigger: 'onClick', durationMs: 700, delayMs: 0 },
            {
              sourceId: 'e_3',
              effect: 'flyIn',
              trigger: 'afterPrev',
              durationMs: 500,
              delayMs: 250,
            },
          ],
        },
      ])
      const anims = (await readDeck(file)).pages[0].animations
      expect(anims.map((a: { el: string; effect: string }) => [a.el, a.effect])).toEqual([
        ['e_2', 'fade'],
        ['e_3', 'flyIn'],
      ])
      expect(anims[0].durationMs).toBe(700)
      expect(anims[1].durationMs).toBe(500)
      const unknown = await applyOps(file, [
        {
          op: 'setAnimations',
          target: { slide: 0 },
          items: [
            { sourceId: 'e_99', effect: 'fade', trigger: 'onClick', durationMs: 1, delayMs: 0 },
          ],
        },
      ])
      expect(unknown.code).not.toBe(0)
      expect((await readDeck(file)).pages[0].animations).toHaveLength(2)
    },
    T,
  )

  it(
    'setAdvanceTime sets the auto-advance of a slide and null clears it',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'setAdvanceTime', target: { slide: 1 }, ms: 5000 }])
      let deck = await readDeck(file)
      expect(deck.pages[1].advanceMs).toBe(5000)
      expect(deck.pages[0].advanceMs).toBeUndefined()
      await applyOk(file, [{ op: 'setAdvanceTime', target: { slide: 1 }, ms: null }])
      deck = await readDeck(file)
      expect(deck.pages[1].advanceMs).toBeUndefined()
    },
    T,
  )

  it(
    'deleteComment removes one comment of a slide and keeps the other',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        { op: 'addComment', target: { slide: 0 }, text: 'First note', author: 'Ada' },
        { op: 'addComment', target: { slide: 0 }, text: 'Second note', author: 'Ada' },
      ])
      expect((await readDeck(file)).pages[0].comments.map((c: { text: string }) => c.text)).toEqual(
        ['First note', 'Second note'],
      )
      await applyOk(file, [{ op: 'deleteComment', target: { slide: 0 }, authorId: 0, idx: 1 }])
      expect((await readDeck(file)).pages[0].comments.map((c: { text: string }) => c.text)).toEqual(
        ['Second note'],
      )
      const gone = await applyOps(file, [
        { op: 'deleteComment', target: { slide: 0 }, authorId: 0, idx: 9 },
      ])
      expect(gone.code).not.toBe(0)
    },
    T,
  )
})
