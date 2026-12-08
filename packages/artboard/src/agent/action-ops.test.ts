// SPDX-License-Identifier: Apache-2.0
// The editor actions and fields the design ops gained for AI parity (docs/spec/agent-editors.md,
// Editor actions).
import { describe, expect, it } from 'vitest'
import { createChart } from '../chart/data'
import type {
  ArtboardDocument,
  ChartElement,
  GroupElement,
  LineElement,
  ShapeElement,
  TextElement,
} from '../types'
import { connectorEnds } from '../utils/connectors'
import { createDocument, createLine, createPage, createShape, createText } from '../utils/factory'
import { applyDesignOps, describeDesign } from './design-ops'
import { summarize } from './element-summary'

function deck(): ArtboardDocument {
  const d: ArtboardDocument = {
    ...createDocument({ name: 'D', width: 1920, height: 1080 }),
    kind: 'deck',
  }
  const box = Object.assign(createShape({ x: 100, y: 100 }), { id: 'box' })
  box.animation = { effect: 'fade', duration: 400, delay: 0, trigger: 'auto', order: 0 }
  d.pages[0]!.elements = [
    box,
    Object.assign(createText({ text: 'Title', x: 100, y: 400 }), { id: 'title' }),
    Object.assign(createChart({ type: 'column' }), { id: 'chart' }),
  ]
  return d
}
function run(ops: unknown[], doc = deck()): ArtboardDocument {
  const r = applyDesignOps(doc, ops)
  if ('failure' in r) throw new Error(r.failure.error)
  return r.doc
}
const refused = (ops: unknown[]) => {
  const r = applyDesignOps(deck(), ops)
  return 'failure' in r ? r.failure.error : 'applied'
}
const el = <T>(doc: ArtboardDocument, id: string) =>
  doc.pages[0]!.elements.find((e) => e.id === id) as T

describe('editor actions', () => {
  it('duplicateElement copies an element with its animation just above it', () => {
    const doc = run([{ op: 'duplicateElement', id: 'box', dx: 40 }])
    const [box, copy] = doc.pages[0]!.elements as ShapeElement[]
    expect(copy!.id).not.toBe('box')
    expect(copy).toMatchObject({ x: box!.x + 40, y: box!.y + 16, animation: box!.animation })
  })

  it('a duplicated glued connector keeps its ends on the shapes it joins', () => {
    const d = deck()
    const a = createShape({ id: 'a', x: 0, y: 0, width: 100, height: 100 })
    const b = createShape({ id: 'b', x: 300, y: 200, width: 100, height: 100 })
    const line = createLine({
      id: 'c',
      connector: { kind: 'elbow', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
    })
    d.pages[0]!.elements = [a, b, line]
    const doc = run([{ op: 'duplicateElement', id: 'c' }], d)
    const copy = doc.pages[0]!.elements[3] as LineElement
    expect(connectorEnds(copy)).toEqual({ start: { x: 100, y: 50 }, end: { x: 300, y: 250 } })
  })

  it('duplicateElement in a layout frame places the copy in its flow', () => {
    const d = deck()
    const item = (id: string, x: number) =>
      Object.assign(createShape({ x, y: 0, width: 100, height: 40 }), { id })
    const row = {
      ...createShape({ x: 0, y: 0 }),
      id: 'row',
      type: 'group',
      width: 400,
      height: 40,
      autoLayout: { direction: 'row', gap: 10 },
      children: [item('a', 0), item('b', 110)],
    } as unknown as GroupElement
    d.pages[0]!.elements = [row]
    const doc = run([{ op: 'duplicateElement', id: 'a' }], d)
    const xs = el<GroupElement>(doc, 'row').children.map((c) => c.x)
    expect(xs).toEqual([0, 110, 220])
  })

  it('autoAnimate gives a page entrance animations', () => {
    const doc = run([{ op: 'autoAnimate', page: 0 }])
    expect(
      el<TextElement>(doc, 'title').animation ?? el<TextElement>(doc, 'title').animations,
    ).toBeTruthy()
  })

  it('autoAnimate without a page animates every page; read shows a page camera', () => {
    const d = deck()
    d.pages.push({
      ...createPage(),
      elements: [Object.assign(createText({ text: 'Two', x: 100, y: 100 }), { id: 'two' })],
    })
    const doc = run([{ op: 'autoAnimate' }, { op: 'setCamera', page: 1, move: 'push-in' }], d)
    const two = doc.pages[1]!.elements[0]!
    expect(two.animation ?? two.animations).toBeTruthy()
    expect(describeDesign(doc).pages[1]).toMatchObject({ camera: { move: 'push-in' } })
  })

  it('setWordArt sets a gallery style and a warp, and straightens it again', () => {
    const doc = run([{ op: 'setWordArt', id: 'title', style: 1, warp: 'textArchUp' }])
    expect(el<TextElement>(doc, 'title').warp).toEqual({ preset: 'textArchUp' })
    const warpOnly = run([{ op: 'setWordArt', id: 'title', warp: 'textArchUp' }])
    expect(el<TextElement>(doc, 'title')).not.toEqual(el<TextElement>(warpOnly, 'title'))
    const straight = run([{ op: 'setWordArt', id: 'title', warp: null }], doc)
    expect(el<TextElement>(straight, 'title').warp).toBeUndefined()
    expect(refused([{ op: 'setWordArt', id: 'box', style: 0 }])).toMatch(/not text/)
  })

  it('addSmartArt inserts a layout with its labels', () => {
    const r = applyDesignOps(deck(), [
      { op: 'addSmartArt', page: 0, layout: 'basic-process', labels: ['Plan', 'Build'] },
    ])
    if ('failure' in r) throw new Error(r.failure.error)
    const group = r.doc.pages[0]!.elements.at(-1) as GroupElement
    const texts = group.children.filter((c): c is TextElement => c.type === 'text')
    expect(texts.map((t) => t.text).slice(0, 2)).toEqual(['Plan', 'Build'])
    expect(r.records[0]).toMatchObject({ page: r.doc.pages[0]!.id, created: group.id })
  })
})

describe('fields the editor sets', () => {
  it('text runs keep highlight, links and case, paragraphs their direction', () => {
    const doc = run([
      {
        op: 'setRichText',
        id: 'title',
        paragraphs: [
          {
            rtl: true,
            runs: [
              { text: 'Read ', highlight: '#ffff00' },
              { text: 'more', href: 'https://example.com', textTransform: 'uppercase' },
            ],
          },
        ],
      },
    ])
    const p = el<TextElement>(doc, 'title').paragraphs![0]!
    expect(p.rtl).toBe(true)
    expect(p.runs).toMatchObject([
      { highlight: '#ffff00' },
      { href: 'https://example.com', textTransform: 'uppercase' },
    ])
    expect(
      refused([
        {
          op: 'setRichText',
          id: 'title',
          paragraphs: [{ runs: [{ text: 'x', href: 'javascript:x' }] }],
        },
      ]),
    ).toMatch(/href/)
    const ltr = run([{ op: 'formatParagraphs', id: 'title', rtl: null }], doc)
    expect(el<TextElement>(ltr, 'title').paragraphs![0]!.rtl).toBeUndefined()
  })

  it('autofit shrinks text on overflow or lets the box follow its text', () => {
    const shrink = run([{ op: 'updateElement', id: 'title', set: { autofit: 'shrink' } }])
    expect(el<TextElement>(shrink, 'title')).toMatchObject({ autofit: 'shrink', autoHeight: false })
    const resize = run([{ op: 'updateElement', id: 'title', set: { autofit: 'resize' } }], shrink)
    expect(el<TextElement>(resize, 'title').autofit).toBeUndefined()
    expect(el<TextElement>(resize, 'title').autoHeight).toBe(true)
  })

  it('chart ops set 3-D, axis titles, a palette and combo series', () => {
    const doc = run([
      {
        op: 'setChartData',
        id: 'chart',
        threeD: true,
        axisTitles: { value: 'Sales' },
        palette: 'warm',
      },
    ])
    expect(el<ChartElement>(doc, 'chart').chart).toMatchObject({
      threeD: true,
      axisTitles: { value: 'Sales' },
      palette: 'warm',
    })
    const combo = run([
      {
        op: 'setChartData',
        id: 'chart',
        type: 'combo',
        categories: ['A', 'B'],
        series: [
          { name: 'Units', values: [1, 2], pointColors: ['#ff0000', null] },
          { name: 'Share', values: [3, 4], plot: 'line', secondary: true },
        ],
      },
    ])
    expect(el<ChartElement>(combo, 'chart').chart.series[1]).toMatchObject({
      plot: 'line',
      secondary: true,
    })
    // read gives the series back whole; a type or title edit keeps the stored combo settings
    expect(summarize(el(combo, 'chart')).chart).toMatchObject({
      series: [{ pointColors: ['#ff0000', null] }, { plot: 'line', secondary: true }],
    })
    const column = run([{ op: 'setChartData', id: 'chart', type: 'column' }], combo)
    run([{ op: 'setChartData', id: 'chart', title: 'Q1' }], column)
    expect(refused([{ op: 'setChartData', id: 'chart', type: 'line', threeD: true }])).toMatch(
      /threeD/,
    )
  })

  it('shapes take outline types, a pattern, adjustments and a texture', () => {
    const doc = run([
      { op: 'updateElement', id: 'box', set: { shapeId: 'rounded-rect', adjust: { adj: 30000 } } },
      {
        op: 'updateElement',
        id: 'box',
        set: {
          strokeCap: 'round',
          strokeJoin: 'miter',
          strokeCompound: 'dbl',
          fillPattern: { preset: 'wave', fg: '#112233', bg: '#ffffff' },
        },
      },
    ])
    expect(el<ShapeElement>(doc, 'box')).toMatchObject({
      adjust: { adj: 30000 },
      strokeCap: 'round',
      strokeJoin: 'miter',
      strokeCompound: 'dbl',
      fillPattern: { preset: 'wave' },
      fill: '#112233',
    })
    expect(refused([{ op: 'updateElement', id: 'box', set: { adjust: { nope: 1 } } }])).toMatch(
      /adjustment/,
    )
    const textured = run(
      [{ op: 'setImageFill', id: 'box', texture: { kind: 'linen', seed: 7 } }],
      doc,
    )
    const box = el<ShapeElement>(textured, 'box')
    expect(box.fillPattern).toBeUndefined()
    expect(box.fillImage).toMatchObject({ mode: 'tile', texture: { kind: 'linen', seed: 7 } })
    expect(box.fillImage!.src).toMatch(/^data:image\/png;base64,/)
  })

  it('setBackground takes a texture over the page fill', () => {
    const doc = run([{ op: 'setBackground', page: 0, fill: '#f4efe6', texture: { kind: 'paper' } }])
    expect(doc.pages[0]!.backgroundImage).toMatchObject({
      texture: { kind: 'paper', base: '#f4efe6' },
    })
  })
})
