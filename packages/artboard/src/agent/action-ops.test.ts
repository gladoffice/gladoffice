// SPDX-License-Identifier: Apache-2.0
// The editor actions and fields the design ops gained for AI parity (docs/spec/agent-editors.md,
// Editor actions).
import { describe, expect, it } from 'vitest'
import { createChart } from '../chart/data'
import type {
  ArtboardDocument,
  CanvasElement,
  ChartElement,
  FormControlElement,
  GroupElement,
  LineElement,
  ShapeElement,
  TextElement,
} from '../types'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { connectorEnds } from '../utils/connectors'
import {
  cloneElements,
  createDocument,
  createFormControl,
  createGroup,
  createLine,
  createPage,
  createShape,
  createText,
} from '../utils/factory'
import { applyDesignOps, describeDesign } from './design-ops'
import { summarize } from './element-summary'
import { fontFamilies } from './validate'
import { dropVideoOps, registerVideoOps } from './video-ops'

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

const column = {
  direction: 'column',
  gap: 0,
  padding: { t: 0, r: 0, b: 0, l: 0 },
  align: 'start',
  justify: 'start',
} as const
const section = (id: string, y: number, height: number): GroupElement =>
  createGroup({
    id,
    role: 'section',
    ...(id === 'footer' ? { section: 'footer' } : {}),
    x: 0,
    y,
    width: 1440,
    height,
    autoLayout: column,
    layout: { width: 'fill', height: 'hug', minHeight: height },
  })
/** a website page laid out in a column: hero, body and footer bands */
function laidOutSite(): ArtboardDocument {
  const d = createDocument({ name: 'Site', width: 1440, height: 900 })
  d.kind = 'site'
  d.pages[0]!.height = 1400
  d.pages[0]!.autoLayout = column
  d.pages[0]!.elements = [
    section('hero', 0, 600),
    section('body', 600, 500),
    section('footer', 1100, 300),
  ]
  return d
}

describe('editor actions', () => {
  it('resize to the current height keeps text growing', () => {
    const d = deck()
    const { height } = el<TextElement>(d, 'title')
    expect(run([{ op: 'resize', id: 'title', height }], d)).toEqual(d)
  })

  it('move to the current position leaves layout margins alone', () => {
    const d = deck()
    const child = createShape({ id: 'child', x: 0, y: 0 })
    d.pages[0]!.elements = [createGroup({ children: [child], autoLayout: column })]
    expect(run([{ op: 'move', id: 'child', dx: 0 }], d)).toEqual(run([], d))
  })

  it('addPage keeps an in-page link within the duplicate', () => {
    const d = deck()
    el<TextElement>(d, 'title').link = { page: d.pages[0]!.id, element: 'box' }
    const copy = run([{ op: 'addPage', duplicate: 0 }], d).pages[1]!
    expect(copy.elements[1]!.link).toEqual({ page: copy.id, element: copy.elements[0]!.id })
  })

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

  it('recolorDesign maps the design onto a palette and sets every text font', () => {
    const before = el<ShapeElement>(deck(), 'box').fill
    const font = fontFamilies()[0]!
    const r = applyDesignOps(deck(), [
      { op: 'recolorDesign', palette: ['#102030', '#f4efe6', '#d0451b'], font },
    ])
    if ('failure' in r) throw new Error(r.failure.error)
    expect(r.records[0]).toMatchObject({ op: 'recolorDesign', fonts: 1 })
    expect(r.records[0]!.changed).toBeGreaterThan(0)
    expect(el<ShapeElement>(r.doc, 'box').fill).not.toEqual(before)
    expect(el<TextElement>(r.doc, 'title').fontFamily).toBe(font)
    expect(
      refused([{ op: 'recolorDesign', palette: ['#000000', '#ffffff'], font: 'No Such' }]),
    ).toMatch(/not a self-hosted font family/)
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

  it('addSmartArt with an empty label list gives the sample, and more than 500 labels are refused with the limit', () => {
    const add = (labels?: string[]) =>
      applyDesignOps(deck(), [{ op: 'addSmartArt', page: 0, layout: 'basic-process', labels }])
    const outline = (r: ReturnType<typeof add>) => {
      if ('failure' in r) throw new Error(r.failure.error)
      return (r.doc.pages[0]!.elements.at(-1) as GroupElement).diagram!.nodes.map((n) => n.text)
    }
    expect(outline(add([]))).toEqual(outline(add()))
    expect(outline(add(Array(500).fill('x')))).toHaveLength(500)
    expect(add(Array(501).fill('x'))).toMatchObject({
      failure: { error: expect.stringContaining('at most 500 labels') },
    })
  })

  it('addSmartArt and editSmartArt round-trip through the design ops', () => {
    const r = applyDesignOps(deck(), [
      {
        op: 'addSmartArt',
        page: 0,
        layout: 'org-chart',
        labels: ['CEO', 'CTO', 'CFO'],
        levels: [0, 1, 1],
      },
    ])
    if ('failure' in r) throw new Error(r.failure.error)
    const id = r.records[0]!.created as string
    // each node once, with its text box
    const { texts, ...rest } = r.records[0] as unknown as { texts: Record<string, string> }
    expect(Object.keys(texts)).toEqual(['n1', 'n2', 'n3'])
    expect(Object.keys(rest)).toEqual(['op', 'page', 'created'])
    const e = applyDesignOps(r.doc, [
      { op: 'editSmartArt', id, action: 'add', node: 'n2', child: true, text: 'Dev' },
      { op: 'editSmartArt', id, action: 'moveDown', node: 'n2' },
      { op: 'editSmartArt', id, action: 'setText', node: 'n1', text: 'Board' },
      { op: 'editSmartArt', id, action: 'setLayout', layout: 'radial' },
    ])
    if ('failure' in e) throw new Error(e.failure.error)
    const group = e.doc.pages[0]!.elements.at(-1) as GroupElement
    expect(group.diagram!.nodes.map((n) => [n.text, n.level])).toEqual([
      ['Board', 0],
      ['CFO', 1],
      ['CTO', 1],
      ['Dev', 2],
    ])
    expect(group.name).toBe('Basic Radial')
    expect(e.records[0]).toMatchObject({ node: 'n4' })
    const bad = applyDesignOps(e.doc, [{ op: 'editSmartArt', id, action: 'promote', node: 'n1' }])
    expect('failure' in bad && bad.failure.error).toMatch(/cannot be promoted/)
    const pictured = applyDesignOps(e.doc, [
      { op: 'editSmartArt', id, action: 'setPicture', node: 'n1', picture: PNG },
    ])
    if ('failure' in pictured) throw new Error(pictured.failure.error)
    const withPicture = pictured.doc.pages[0]!.elements.at(-1) as GroupElement
    expect(withPicture.diagram!.nodes[0]!.picture).toBe(PNG)
    expect(withPicture.children.some((c) => c.type === 'image' && c.src === PNG)).toBe(true)
    const remote = applyDesignOps(e.doc, [
      { op: 'editSmartArt', id, action: 'setPicture', node: 'n1', picture: 'https://x.test/a.png' },
    ])
    expect('failure' in remote).toBe(true)
    const cleared = applyDesignOps(pictured.doc, [
      { op: 'editSmartArt', id, action: 'setPicture', node: 'n1', picture: null },
    ])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect((cleared.doc.pages[0]!.elements.at(-1) as GroupElement).diagram!.nodes[0]!.picture).toBe(
      undefined,
    )
  })
})

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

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
    // the text goes along to the side it starts at, unless the op says where it stands
    const turned = (align?: 'left') => {
      const op = { op: 'formatParagraphs', id: 'title', rtl: true, align }
      const title = el<TextElement>(run([op], ltr), 'title')
      return title.paragraphs![0]!.align ?? title.align
    }
    expect([turned(), turned('left')]).toEqual(['right', 'left'])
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
        dataLabelFmt: '0%',
        valAxisFmt: '0.0%',
        palette: 'warm',
      },
    ])
    expect(el<ChartElement>(doc, 'chart').chart).toMatchObject({
      threeD: true,
      axisTitles: { value: 'Sales' },
      dataLabelFmt: '0%',
      valAxisFmt: '0.0%',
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

// gaps found by the parity-design review (TODO, Design ops; ../tmp/reviews/parity-design-r1..r3)
describe('ops leave the design as the editor would', () => {
  const pair = (children: CanvasElement[]) =>
    createGroup({ id: 'pair', x: 0, y: 0, width: 400, height: 200, children })

  it("a duplicated group's linked keyframes follow the copies", () => {
    const d = deck()
    const gearA = createShape({ id: 'gearA', x: 0, y: 0 })
    const gearB = createShape({ id: 'gearB', x: 200, y: 0 })
    gearB.animation = {
      effect: 'keyframes',
      duration: 1000,
      delay: 0,
      trigger: 'auto',
      order: 0,
      params: { link: JSON.stringify({ rotate: { from: 'gearA.rotate', ratio: -1 } }) },
    }
    d.pages[0]!.elements = [pair([gearA, gearB])]
    const r = applyDesignOps(d, [{ op: 'duplicateElement', id: 'pair' }])
    if ('failure' in r) throw new Error(r.failure.error)
    const copies = r.records[0]!.copies!
    const copyB = (r.doc.pages[0]!.elements[1] as GroupElement).children[1]!
    expect(JSON.parse(String(copyB.animation!.params!.link))).toEqual({
      rotate: { from: `${copies.gearA}.rotate`, ratio: -1 },
    })
    // two elements copied together (Duplicate, paste of a selection) follow each other too
    const [a2, b2] = cloneElements([gearA, gearB])
    expect(String(b2!.animation!.params!.link)).toContain(`"${a2!.id}.rotate"`)
  })

  it("a duplicated calculator's result reads the copied inputs", () => {
    const d = deck()
    const qty = createFormControl('number', { id: 'qty', fieldName: 'qty', value: '2' })
    const total = Object.assign(createText({ id: 'total', text: '20' }), {
      calc: { formula: 'qty * 10 + round(qty)', decimals: 2, prefix: '', suffix: '' },
    })
    d.pages[0]!.elements = [pair([qty, total])]
    const doc = run([{ op: 'duplicateElement', id: 'pair' }], d)
    const [input, result] = (doc.pages[0]!.elements[1] as GroupElement).children as [
      FormControlElement,
      TextElement,
    ]
    expect(input.fieldName).toBe('input1')
    expect(result.calc!.formula).toBe('input1 * 10 + round(input1)')
    const original = (doc.pages[0]!.elements[0] as GroupElement).children[1] as TextElement
    expect(original.calc!.formula).toBe('qty * 10 + round(qty)')
    // an input may be named like a function: the call keeps its name
    const round = createFormControl('number', { id: 'r', fieldName: 'round' })
    const call = Object.assign(createText({ id: 'call' }), {
      calc: { formula: 'round(round)', decimals: 0, prefix: '', suffix: '' },
    })
    d.pages[0]!.elements = [pair([round, call])]
    const copy = (
      run([{ op: 'duplicateElement', id: 'pair' }], d).pages[0]!.elements[1] as GroupElement
    ).children[1] as TextElement
    expect(copy.calc!.formula).toBe('round(input1)')
  })

  it('a move of a joined shape routes its connector', () => {
    const d = deck()
    const a = createShape({ id: 'a', x: 0, y: 0, width: 100, height: 100 })
    const b = createShape({ id: 'b', x: 300, y: 200, width: 100, height: 100 })
    const line = createLine({
      id: 'c',
      connector: { kind: 'straight', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
    })
    d.pages[0]!.elements = [a, b, line]
    const doc = run([{ op: 'move', id: 'b', dx: 100 }], d)
    expect(connectorEnds(el<LineElement>(doc, 'c'))).toEqual({
      start: { x: 100, y: 50 },
      end: { x: 400, y: 250 },
    })
    // the next op of the batch reads the routed end
    const later = run(
      [
        { op: 'move', id: 'b', dx: 100 },
        { op: 'updateElement', id: 'c', set: { y2: 300 } },
      ],
      d,
    )
    expect(connectorEnds(el<LineElement>(later, 'c')).end).toEqual({ x: 400, y: 300 })
  })

  it('a longer video keeps its looped music to the end, in the CLI as in the app', () => {
    const d: ArtboardDocument = { ...deck(), kind: 'video' }
    d.pages[0]!.advanceAfter = 5000
    d.audio = [
      { id: 'm', track: 'music', src: '', name: 'Tune', start: 0, duration: 5000, loop: true },
    ]
    registerVideoOps()
    try {
      const doc = run([{ op: 'setSceneLength', page: 0, length: 8000 }], d)
      expect(doc.audio![0]!.duration).toBe(8000)
      // a trim later in the same batch stays, as in two batches
      const trimmed = run(
        [
          { op: 'setSceneLength', page: 0, length: 8000 },
          { op: 'setAudioClip', id: 'm', duration: 2000 },
        ],
        d,
      )
      expect(trimmed.audio![0]!.duration).toBe(2000)
    } finally {
      dropVideoOps()
    }
  })

  it('setRichText takes back the marker an imported numbered paragraph reads with', () => {
    const marker = { text: '1.', x: 0, indent: 24, width: 12, height: 20, numType: 'arabicPeriod' }
    const doc = run([
      { op: 'setRichText', id: 'title', paragraphs: [{ marker, runs: [{ text: 'First' }] }] },
    ])
    expect(el<TextElement>(doc, 'title').paragraphs![0]!.marker).toMatchObject(marker)
    expect(
      refused([
        {
          op: 'setRichText',
          id: 'title',
          paragraphs: [
            { marker: { ...marker, image: 'data:image/webp;base64,AA' }, runs: [{ text: 'x' }] },
          ],
        },
      ]),
    ).toMatch(/image/)
  })

  it('design read tells autofit resize from none', () => {
    const none = run([{ op: 'updateElement', id: 'title', set: { autofit: 'none' } }])
    expect(summarize(el(none, 'title')).autofit).toBe('none')
    const resize = run([{ op: 'updateElement', id: 'title', set: { autofit: 'resize' } }], none)
    expect(summarize(el(resize, 'title')).autofit).toBeUndefined()
  })

  it('addSmartArt on a laid-out website page joins the section it is placed in', () => {
    const d = laidOutSite()
    const r = applyDesignOps(d, [
      {
        op: 'addSmartArt',
        page: 0,
        layout: 'basic-process',
        x: 900,
        y: 650,
        width: 300,
        height: 80,
      },
    ])
    if ('failure' in r) throw new Error(r.failure.error)
    const elements = r.doc.pages[0]!.elements
    expect(elements.map((e) => e.id)).toEqual(['hero', 'body', 'footer'])
    const art = (elements[1] as GroupElement).children.find((c) => c.id === r.records[0]!.created)
    expect([art?.x, art?.y, art?.layout?.absolute]).toEqual([900, 50, true])
    // a table too; side by side columns: the one around it in both directions (a batch lays
    // the page out first, so the columns sit side by side in a wrapping row)
    const fixed = (g: GroupElement) => ({ ...g, layout: { ...g.layout, width: 'fixed' as const } })
    const side = { ...section('side', 600, 500), width: 400 }
    const main = { ...section('main', 600, 500), x: 400, width: 1040 }
    d.pages[0]!.elements = [section('hero', 0, 600), side, main, section('footer', 1100, 300)].map(
      fixed,
    )
    d.pages[0]!.autoLayout = { ...column, direction: 'row', wrap: true }
    const t = run([{ op: 'addTable', page: 0, rows: 2, cols: 2, x: 900, y: 650, width: 300 }], d)
    const [, sideAfter, mainAfter] = t.pages[0]!.elements as GroupElement[]
    expect(t.pages[0]!.elements).toHaveLength(4)
    expect(sideAfter!.children).toHaveLength(0)
    expect(mainAfter!.children.map((c) => c.type)).toEqual(['table'])
    // a group of elements already there stays a block of its own
    const grouped = run([{ op: 'groupElements', ids: ['main', 'footer'], id: 'pair' }], d)
    expect(grouped.pages[0]!.elements.map((e) => e.id)).toContain('pair')
  })

  it("an add… op's own index keeps its element where the op put it, after the footer too", () => {
    const doc = run(
      [{ op: 'addFormControl', page: 0, control: 'text', id: 'q', index: 3, label: 'Search' }],
      laidOutSite(),
    )
    expect(doc.pages[0]!.elements.map((e) => e.id)).toEqual(['hero', 'body', 'footer', 'q'])
  })

  it('an indexed insertion on a laid-out page is laid out in the CLI', () => {
    const r = applyDesignOps(laidOutSite(), [
      { op: 'addSmartArt', page: 0, layout: 'basic-process', index: 0, y: 650, width: 300 },
    ])
    if ('failure' in r) throw new Error(r.failure.error)
    const [art, hero] = r.doc.pages[0]!.elements
    expect([art!.id, art!.y, hero!.y]).toEqual([r.records[0]!.created, 0, art!.height])
  })

  it('a new element and its copy in one batch join the section together', () => {
    const doc = run(
      [
        {
          op: 'addElement',
          page: 0,
          element: { type: 'shape', id: 'badge', x: 100, y: 650, width: 80, height: 40 },
        },
        { op: 'duplicateElement', id: 'badge' },
      ],
      laidOutSite(),
    )
    const [, body] = doc.pages[0]!.elements as GroupElement[]
    expect(doc.pages[0]!.elements.map((e) => e.id)).toEqual(['hero', 'body', 'footer'])
    expect(body!.children).toHaveLength(2)
  })

  it('a new element a later op moves joins the section it was moved into', () => {
    const doc = run(
      [
        {
          op: 'addElement',
          page: 0,
          element: { type: 'shape', id: 'badge', x: 100, y: 200, width: 80, height: 40 },
        },
        { op: 'updateElement', id: 'badge', set: { y: 650 } },
      ],
      laidOutSite(),
    )
    const [hero, body] = doc.pages[0]!.elements as GroupElement[]
    expect([hero!.children.length, body!.children.map((c) => c.id)]).toEqual([0, ['badge']])
  })

  it('an authored footer band stays a band of the page', () => {
    const d = laidOutSite()
    d.pages[0]!.elements.pop()
    const band = { type: 'group', id: 'foot', role: 'section', section: 'footer', children: [] }
    const doc = run(
      [
        {
          op: 'addElement',
          page: 0,
          element: { ...band, x: 0, y: 1100, width: 1440, height: 300 },
        },
      ],
      d,
    )
    expect(doc.pages[0]!.elements.map((e) => [e.id, e.section])).toEqual([
      ['hero', undefined],
      ['body', undefined],
      ['foot', 'footer'],
    ])
  })
})

describe('copies keep their links', () => {
  const follower = (link: string) =>
    Object.assign(createShape({ id: 'f', x: 200, y: 0 }), {
      animation: {
        effect: 'keyframes',
        duration: 1000,
        delay: 0,
        trigger: 'auto',
        order: 0,
        params: { link },
      },
    }) as ShapeElement
  const duplicate = (source: string, link: string) => {
    const d = deck()
    const pair = createGroup({ id: 'pair', x: 0, y: 0, width: 400, height: 200 })
    pair.children = [createShape({ id: source, x: 0, y: 0 }), follower(link)]
    d.pages[0]!.elements = [pair]
    const r = applyDesignOps(d, [{ op: 'duplicateElement', id: 'pair' }])
    if ('failure' in r) throw new Error(r.failure.error)
    const copy = (r.doc.pages[0]!.elements[1] as GroupElement).children[1]!
    return { doc: r.doc, link: String(copy.animation!.params!.link), to: r.records[0]!.copies! }
  }

  it("a copy's linked keyframes follow an id written as JSON escapes", () => {
    const { link, to } = duplicate('齿轮', '{"rotate":{"from":"\\u9f7f\\u8f6e.rotate","ratio":-1}}')
    expect(JSON.parse(link)).toEqual({ rotate: { from: `${to['齿轮']}.rotate`, ratio: -1 } })
  })

  it("a copy's link to every field survives a save and reopen", () => {
    const fields = ['x', 'y', 'rx', 'ry', 'sx', 'sy', 'rotate']
    const link = JSON.stringify(Object.fromEntries(fields.map((f) => [f, { from: `a.${f}` }])))
    const { doc, link: copied } = duplicate('a', link)
    expect(copied.length).toBeGreaterThan(200)
    const back = parseGladOfficeFile(serializeDoc(doc))
    const copy = (back.pages[0]!.elements[1] as GroupElement).children[1]!
    expect(copy.animation?.params?.link).toBe(copied)
  })
})
