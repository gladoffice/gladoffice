// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { effectsOf } from '../animation/effects'
import { createChart } from '../chart/data'
import { serializeDoc } from '../export/gladoffice-file'
import { layoutElements, layoutsOf } from '../layouts/layouts'
import { sectionRanges } from '../sections/sections'
import { editor } from '../store/editorStore.svelte'
import { NEUTRAL_FILTERS } from '../types'
import type {
  ArtboardDocument,
  CanvasElement,
  ChartElement,
  GroupElement,
  ImageElement,
  ShapeElement,
  TableElement,
  TextElement,
} from '../types'
import { createDocument, createImage, createPage, createShape, createText } from '../utils/factory'
import { elementAabb } from '../utils/geometry'
import { cellBoxes, cellText, createTable } from '../utils/table'
import { applyDesignOps, describeDesign, designOpCatalogBody } from './design-ops'
import { showOrder } from '../utils/pages'
import { fakeDesignService } from '../restyle/test-engine'
import { createArtboardAgentSurface } from './surface'
import { checkDesign } from './validate'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

const shape = (id: string, x: number, more: Partial<ShapeElement> = {}) =>
  Object.assign(createShape({ x, y: 300, width: 100, height: 100, fill: '#4472c4', ...more }), {
    id,
  })

/** a three-slide deck with shapes, text, a picture, a group, a table, a chart and sections */
function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const layout = layoutsOf(doc).find((l) => l.id === 'title-slide')!
  const title = Object.assign(createText({ text: 'Hello world', x: 100, y: 100, width: 800 }), {
    id: 't',
  })
  const fade = { effect: 'fade' as const, duration: 500, delay: 0, trigger: 'auto' as const }
  const group: GroupElement = {
    id: 'g',
    type: 'group',
    x: 1200,
    y: 600,
    width: 300,
    height: 100,
    rotation: 0,
    opacity: 1,
    children: [shape('g1', 0), shape('g2', 200)],
  }
  doc.pages[0]!.elements = [
    ...layoutElements(layout).map((el) =>
      el.type === 'text' ? { ...el, text: `Hello ${el.placeholder}` } : el,
    ),
    title,
    shape('a', 100),
    shape('b', 400, { animation: { ...fade, order: 0 } }),
    shape('c', 900, { animation: { ...fade, trigger: 'click', order: 1 } }),
    Object.assign(createImage({ src: PNG, x: 1500, y: 100, width: 200, height: 200 }), {
      id: 'img',
    }),
    group,
    Object.assign(createTable({ rows: 2, cols: 2, x: 100, y: 600, width: 400, height: 120 }), {
      id: 'tbl',
    }),
    Object.assign(createChart({ x: 600, y: 600, width: 480, height: 270 }), { id: 'ch' }),
  ]
  doc.pages[0]!.layout = layout.id
  doc.pages.push(
    { ...createPage(), id: 'p1', elements: [createText({ text: 'Second', x: 100, y: 100 })] },
    {
      ...createPage(),
      id: 'p2',
      elements: [
        createText({ text: 'Third', x: 100, y: 100 }),
        // a stack (auto layout) for Fix positions
        {
          ...group,
          id: 'st',
          x: 100,
          y: 300,
          width: 410,
          autoLayout: {
            direction: 'row',
            gap: 10,
            padding: { t: 0, r: 0, b: 0, l: 0 },
            align: 'start',
            justify: 'start',
          },
          children: [shape('st1', 0), shape('st2', 110)],
        },
      ],
    },
  )
  doc.sections = [
    { id: 's1', name: 'One', start: doc.pages[0]!.id },
    { id: 's2', name: 'Two', start: 'p2' },
  ]
  const picture = { src: 'data:video/webm;base64,AAAA', at: 0, duration: 1000 }
  doc.recording = {
    duration: 1000,
    slides: [{ page: 'p2', at: 0 }],
    camera: { clips: [picture], corner: 'top-left' },
  }
  return doc
}

function open(doc: ArtboardDocument) {
  editor.loadDoc(doc)
  // importDesignMd runs through the design service (stylepick.md 8.1)
  editor.setDesignService(fakeDesignService(), {
    loadFonts: async () => {},
    measurer: async () => undefined,
    pixels: async () => ({ w: 1, h: 1, data: new Uint8Array([200, 30, 40, 255]) }),
  })
  const agent = createArtboardAgentSurface()
  const value = <T>(reply: Reply<T>): T => {
    if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
    return reply.value
  }
  return { agent, value }
}

/** run one design_apply through the surface; returns its parsed output */
async function apply(runId: string, ops: unknown[], source = deck()) {
  const { agent, value } = open(source)
  const before = serializeDoc(editor.doc)
  await agent.inspect({})
  value(await agent.beginRun({ runId, attachmentIds: [] }))
  const result = value(
    await agent.execute({ runId, call: { id: 'c1', name: 'design_apply', input: { ops } } }),
  )
  value(await agent.endRun({ runId }))
  return {
    before,
    result,
    output: JSON.parse(result.output) as Record<string, unknown>,
    undo: async () => value(await agent.undoRun({ runId })),
  }
}

const doc = () => editor.documentNow
const find = (id: string, d = doc()): CanvasElement | undefined => {
  const walk = (list: CanvasElement[]): CanvasElement | undefined => {
    for (const el of list) {
      if (el.id === id) return el
      if (el.type === 'group') {
        const hit = walk(el.children)
        if (hit) return hit
      }
    }
    return undefined
  }
  for (const p of d.pages) {
    const hit = walk(p.elements)
    if (hit) return hit
  }
  return undefined
}
const el = <T extends CanvasElement>(id: string) => find(id) as T

/** each op of the catalog's new groups: its ops, and what it must have changed */
const CASES: [string, unknown[], () => void][] = [
  [
    'reorderElement',
    [{ op: 'reorderElement', ids: ['a'], dir: 'front' }],
    () => {
      const ids = doc().pages[0]!.elements.map((e) => e.id)
      expect(ids.at(-1)).toBe('a')
      // only 'a' moved: the others keep their paint order
      expect(ids.indexOf('b')).toBeLessThan(ids.indexOf('c'))
    },
  ],
  [
    'reorderElement to the back',
    [{ op: 'reorderElement', ids: ['c'], dir: 'back' }],
    () => {
      const ids = doc().pages[0]!.elements.map((e) => e.id)
      expect(ids[0]).toBe('c')
      expect(ids.indexOf('a')).toBeLessThan(ids.indexOf('b'))
    },
  ],
  [
    'groupElements',
    [{ op: 'groupElements', ids: ['a', 'b'] }],
    () => {
      const group = doc().pages[0]!.elements.find((e) => e.type === 'group' && e.id !== 'g')
      expect((group as GroupElement).children.map((c) => c.id)).toEqual(['a', 'b'])
    },
  ],
  [
    'ungroupElement',
    [{ op: 'ungroupElement', id: 'g' }],
    () => {
      expect(find('g')).toBeUndefined()
      expect(doc().pages[0]!.elements.map((e) => e.id)).toContain('g2')
      expect(el('g2').x).toBe(1400)
    },
  ],
  [
    'fixPositions',
    // a wider st1 would push st2 along while the stack lays them out
    [
      { op: 'fixPositions', id: 'st' },
      { op: 'resize', id: 'st1', width: 200 },
    ],
    () => {
      expect('autoLayout' in el('st')).toBe(false)
      expect(el('st1').width).toBe(200)
      // the children stay where they were drawn: st2 is no longer placed after st1
      expect(el('st1').x).toBe(0)
      expect(el('st2').x).toBe(110)
    },
  ],
  [
    'alignElements',
    [{ op: 'alignElements', ids: ['a', 'c'], mode: 'right' }],
    () => {
      // right edges meet at c's (900 + 100): left would give 100, centre 500
      expect(el('a').x).toBe(900)
      expect(el('c').x).toBe(900)
      expect(el('a').y).toBe(300)
    },
  ],
  [
    'distributeElements',
    [
      { op: 'move', id: 'b', x: 200 },
      { op: 'distributeElements', ids: ['a', 'b', 'c'], axis: 'horizontal' },
    ],
    () => {
      const [a, b, c] = ['a', 'b', 'c'].map((id) => elementAabb(el(id)))
      expect(b!.x - (a!.x + a!.width)).toBeCloseTo(c!.x - (b!.x + b!.width))
    },
  ],
  [
    'setEffects',
    [
      {
        op: 'setEffects',
        id: 'a',
        shadow: { preset: 'outer-b' },
        glow: { color: '#ff000080', size: 8 },
        softEdge: 4,
      },
    ],
    () => {
      const a = el<ShapeElement>('a')
      expect(a.shadow?.y).toBeGreaterThan(0)
      expect(a.glow).toEqual({ color: '#ff000080', size: 8 })
      expect(a.softEdge).toBe(4)
    },
  ],
  [
    'setGrain',
    [{ op: 'setGrain', id: 'img', grain: { kind: 'halftone', amount: 0.3, size: 6 } }],
    () => expect(el<ImageElement>('img').grain).toEqual({ kind: 'halftone', amount: 0.3, size: 6 }),
  ],
  [
    'setSiteSettings',
    [{ op: 'setSiteSettings', title: 'Studio', description: 'Our work.' }],
    () => expect(editor.doc.site).toEqual({ title: 'Studio', description: 'Our work.' }),
  ],
  [
    'setImageFill',
    [{ op: 'setImageFill', id: 'a', picture: { image: 'img', transparency: 0.25 } }],
    () =>
      expect(el<ShapeElement>('a').fillImage).toEqual({
        src: PNG,
        mode: 'fill',
        transparency: 0.25,
      }),
  ],
  [
    'setLink',
    [
      { op: 'setLink', id: 'a', link: { url: 'example.com' } },
      { op: 'setLink', id: 'b', link: { page: 2 } },
    ],
    () => {
      expect(el('a').link).toEqual({ url: 'https://example.com' })
      expect(el('b').link).toEqual({ page: 'p2' })
    },
  ],
  [
    'makeRamp',
    [{ op: 'makeRamp', color: '#c8323c', steps: 5 }],
    () =>
      expect(editor.doc.ramps).toEqual([
        { base: '#c8323c', colors: expect.arrayContaining(['#c8323c']) },
      ]),
  ],
  [
    'updateElement locked',
    [{ op: 'updateElement', id: 'a', set: { locked: true } }],
    () => expect(el('a').locked).toBe(true),
  ],
  [
    "updateElement sets and removes a picture's mask",
    [
      { op: 'updateElement', id: 'img', set: { mask: 'blob-1' } },
      {
        op: 'addElement',
        page: 1,
        element: { type: 'image', id: 'img2', src: '', mask: 'heart' },
      },
      { op: 'addElement', page: 1, element: { type: 'image', id: 'img3', src: '', mask: null } },
      { op: 'updateElement', id: 'img2', set: { mask: null } },
    ],
    () => {
      expect((el('img') as ImageElement).mask).toBe('blob-1')
      expect('mask' in el('img2')).toBe(false)
      expect('mask' in el('img3')).toBe(false)
    },
  ],
  [
    "updateElement sets a picture's filters, keeping the ones it does not name",
    [
      { op: 'updateElement', id: 'img', set: { filters: { grayscale: 100 } } },
      { op: 'updateElement', id: 'img', set: { filters: { contrast: 120 } } },
      {
        op: 'addElement',
        page: 1,
        element: { type: 'image', id: 'img4', src: '', filters: { sepia: 60, blur: 2 } },
      },
    ],
    () => {
      expect((el('img') as ImageElement).filters).toEqual({
        ...NEUTRAL_FILTERS,
        grayscale: 100,
        contrast: 120,
      })
      expect((el('img4') as ImageElement).filters).toEqual({
        ...NEUTRAL_FILTERS,
        sepia: 60,
        blur: 2,
      })
    },
  ],
  [
    'addTable',
    [
      {
        op: 'addTable',
        page: 1,
        rows: 2,
        cols: 3,
        cells: [['Name', 'Q1', 'Q2'], ['North']],
        style: 'banded-blue',
      },
    ],
    () => {
      const t = doc().pages[1]!.elements.find((e) => e.type === 'table') as TableElement
      expect(t.rows.map((r) => r.cells.map((c) => c.text))).toEqual([
        ['Name', 'Q1', 'Q2'],
        ['North', '', ''],
      ])
      expect(t.look?.style).toBe('banded-blue')
      expect(t.x + t.width / 2).toBeCloseTo(960, 0)
    },
  ],
  [
    'setTableCell',
    [{ op: 'setTableCell', id: 'tbl', row: 1, col: 0, text: 'Hi', fill: '#ffeeaa' }],
    () =>
      expect(el<TableElement>('tbl').rows[1]!.cells[0]).toMatchObject({
        text: 'Hi',
        fill: '#ffeeaa',
      }),
  ],
  [
    'tableStructure',
    [
      { op: 'tableStructure', id: 'tbl', kind: 'insert-row', index: 0, before: true },
      { op: 'tableStructure', id: 'tbl', kind: 'delete-col', index: 1 },
    ],
    () => {
      expect(el<TableElement>('tbl').rows).toHaveLength(3)
      expect(el<TableElement>('tbl').columns).toHaveLength(1)
    },
  ],
  [
    'tableToInfographic',
    [
      { op: 'setTableCell', id: 'tbl', row: 0, col: 0, text: 'Plan' },
      { op: 'setTableCell', id: 'tbl', row: 1, col: 0, text: 'Build' },
      { op: 'tableToInfographic', id: 'tbl' },
    ],
    () => {
      expect(el('tbl')).toBeUndefined()
      expect(JSON.stringify(editor.doc.pages[0]!.elements)).toContain('basic-list')
    },
  ],
  [
    'tableMerge',
    [{ op: 'tableMerge', id: 'tbl', kind: 'merge-right', row: 0, col: 0 }],
    () => expect(el<TableElement>('tbl').rows[0]!.cells[0]!.colSpan).toBe(2),
  ],
  [
    'setTableStyle',
    [{ op: 'setTableStyle', id: 'tbl', style: 'orange-header', banded: false }],
    () =>
      expect(el<TableElement>('tbl').look).toEqual({
        style: 'orange-header',
        header: true,
        banded: false,
      }),
  ],
  [
    'setTableLayout',
    [{ op: 'setTableLayout', id: 'tbl', columnWidths: [300, null], rowHeights: [40, 80] }],
    () => expect(el<TableElement>('tbl')).toMatchObject({ columns: [300, 200], height: 120 }),
  ],
  [
    'setTableBorders',
    [{ op: 'setTableBorders', id: 'tbl', edges: 'outer', color: '#ff0000', width: 2 }],
    () =>
      expect(el<TableElement>('tbl').rows[0]!.cells[0]!.borders?.top).toEqual({
        color: '#ff0000',
        width: 2,
      }),
  ],
  [
    'addChart',
    [
      {
        op: 'addChart',
        page: 2,
        type: 'bar',
        categories: ['North', 'South'],
        series: [{ name: 'Sales', values: [3, 5] }],
        title: 'Sales',
      },
    ],
    () => {
      const c = doc().pages[2]!.elements.find((e) => e.type === 'chart') as ChartElement
      expect(c.chart).toMatchObject({
        type: 'bar',
        categories: ['North', 'South'],
        series: [{ name: 'Sales', values: [3, 5] }],
        title: 'Sales',
      })
    },
  ],
  [
    'setChartData',
    [
      {
        op: 'setChartData',
        id: 'ch',
        type: 'line',
        categories: ['A', 'B'],
        series: [{ name: 'S', values: [1, null] }],
        title: null,
        legend: 'right',
      },
    ],
    () => {
      const c = el<ChartElement>('ch').chart
      expect(c).toMatchObject({ type: 'line', categories: ['A', 'B'], legend: 'right' })
      // a null value stays a gap, not a zero
      expect(c.series).toEqual([expect.objectContaining({ name: 'S', values: [1, null] })])
      expect(c.title).toBeUndefined()
    },
  ],
  [
    'addAnimation',
    [
      { op: 'addAnimation', id: 'a', effect: 'spin' },
      { op: 'addAnimation', id: 'a', effect: 'path', path: 'M0 0 L480 0', duration: 1500 },
    ],
    () => {
      const [first, second] = effectsOf(el('a'))
      expect(first).toMatchObject({ effect: 'spin', duration: 1000, trigger: 'auto', order: 2 })
      expect(second).toMatchObject({
        effect: 'path',
        path: 'M0 0 L480 0',
        trigger: 'click',
        order: 3,
      })
    },
  ],
  [
    'setAnimation',
    [{ op: 'setAnimation', id: 'b', index: 0, effect: 'fly-up', delay: 200 }],
    () => expect(el('b').animation).toMatchObject({ effect: 'fly-up', duration: 600, delay: 200 }),
  ],
  [
    'addAnimation and setAnimation start an effect by a click on another element',
    [
      { op: 'addAnimation', id: 'a', effect: 'fade', clickOn: 't' },
      { op: 'addAnimation', id: 'b', effect: 'fade', clickOn: 't' },
      { op: 'setAnimation', id: 'b', index: 1, clickOn: null },
    ],
    () => {
      const last = (id: string) => effectsOf(el(id)).at(-1)!
      expect(last('a')).toMatchObject({ trigger: 'click', clickOn: 't' })
      expect(last('b')).toMatchObject({ trigger: 'click' })
      expect(last('b').clickOn).toBeUndefined()
    },
  ],
  [
    'animation ops write effect params and an absolute start (docs/spec/motion.md, 9.35)',
    [
      {
        op: 'addAnimation',
        id: 't',
        effect: 'word-swap',
        params: { words: 'Ideas|Brands', split: 'grapheme' },
        at: 1200,
      },
      { op: 'setAnimation', id: 't', index: 0, params: { words: 'Ideas', swap: 400 } },
      {
        op: 'addAnimation',
        id: 't',
        effect: 'text-rise',
        trigger: 'click',
        params: { stagger: 120, distance: 60, blur: 8 },
      },
      {
        op: 'addAnimation',
        id: 'a',
        effect: 'keyframes',
        trigger: 'auto',
        params: {
          kf: JSON.stringify(Array.from({ length: 64 }, (_, i) => ({ offset: i / 63, x: i }))),
        },
        at: 0,
      },
      { op: 'setAnimation', id: 'b', index: 0, at: 300 },
      { op: 'setAnimation', id: 'b', index: 0, at: null, params: {} },
    ],
    () => {
      expect(el('t').animation).toMatchObject({
        effect: 'word-swap',
        at: 1200,
        params: { words: 'Ideas', swap: 400 },
      })
      expect(effectsOf(el('t'))[1]!.params).toEqual({ stagger: 120, distance: 60, blur: 8 })
      const [custom] = effectsOf(el('a'))
      expect(String(custom!.params?.kf).length).toBeGreaterThan(200)
      expect(custom!.at).toBe(0)
      expect(el('b').animation!.at).toBeUndefined()
      expect(el('b').animation!.params).toBeUndefined()
    },
  ],
  [
    'removeAnimation',
    [{ op: 'removeAnimation', id: 'b' }],
    () => {
      expect(el('b').animation).toBeUndefined()
      expect(effectsOf(el('b'))).toEqual([])
      expect(el('c').animation).toMatchObject({ effect: 'fade' })
    },
  ],
  [
    'removeAnimation by index',
    [
      { op: 'addAnimation', id: 'b', effect: 'fly-up' },
      { op: 'removeAnimation', id: 'b', index: 0 },
    ],
    () => {
      // the first effect (fade) went; the added fly-up is left
      expect(effectsOf(el('b')).map((e) => e.effect)).toEqual(['fly-up'])
    },
  ],
  [
    'reorderAnimation',
    [
      { op: 'setAnimation', id: 'b', index: 0, trigger: 'click' },
      { op: 'reorderAnimation', page: 0, step: 1, dir: 'earlier' },
    ],
    () => expect(el('c').animation!.order).toBeLessThan(el('b').animation!.order),
  ],
  [
    'setTransition',
    [
      {
        op: 'setTransition',
        page: 0,
        effect: 'push',
        duration: 800,
        advanceAfter: 3000,
        all: true,
      },
    ],
    () => {
      for (const p of doc().pages) {
        expect(p.transition).toEqual({ effect: 'push', duration: 800 })
        expect(p.advanceAfter).toBe(3000)
      }
    },
  ],
  [
    'setCamera',
    [{ op: 'setCamera', page: 1, move: 'push-in', amount: 0.04 }],
    () => expect(doc().pages[1]!.camera).toEqual({ move: 'push-in', amount: 0.04 }),
  ],
  [
    'setSlideTimeline',
    [
      {
        op: 'setSlideTimeline',
        page: 0,
        length: 4000,
        segments: [{ start: 0, notes: 'Hello' }, { start: 1500 }],
        times: [{ id: 'a', start: 1500 }],
      },
      { op: 'setSlideTimeline', page: 1, length: 2000 },
      { op: 'setSlideTimeline', page: 1, length: null },
    ],
    () => {
      expect(doc().pages[0]!.timeline).toEqual({
        length: 4000,
        segments: [{ start: 0, notes: 'Hello' }, { start: 1500 }],
      })
      expect(el('a').time).toEqual({ start: 1500 })
      expect(el('c').animation).toMatchObject({ trigger: 'auto', at: expect.any(Number) })
      expect(doc().pages[1]).not.toHaveProperty('timeline')
    },
  ],
  [
    'autoAnimate',
    [{ op: 'autoAnimate', page: 0 }],
    () => expect(el('t').animation ?? el('t').animations).toBeTruthy(),
  ],
  [
    'slide ops set and clear transition and effect sounds',
    [
      { op: 'setTransition', page: 0, effect: 'none', sound: 'applause' },
      { op: 'setTransition', page: 1, effect: 'fade', sound: 'coin', all: true },
      { op: 'setTransition', page: 2, effect: 'fade', sound: null },
      { op: 'addAnimation', id: 'a', effect: 'fade', sound: 'pop' },
      { op: 'setAnimation', id: 'a', index: 0, sound: 'thud' },
      { op: 'addAnimation', id: 'b', effect: 'zoom', sound: 'laser' },
      { op: 'setAnimation', id: 'b', index: 1, sound: null },
    ],
    () => {
      expect(doc().pages.map((p) => p.transitionSound)).toEqual(['coin', 'coin', undefined])
      expect(el('a').animation?.sound).toBe('thud')
      expect(effectsOf(el('b')).map((a) => a.sound)).toEqual([undefined, undefined])
    },
  ],
  [
    'setSlideLayout',
    [{ op: 'setSlideLayout', page: 1, layout: 'Title and Content' }],
    () => {
      expect(doc().pages[1]!.layout).toBe('title-content')
      expect(doc().pages[1]!.elements.some((e) => e.type === 'text' && e.placeholder)).toBe(true)
    },
  ],
  [
    'moveSlide',
    [{ op: 'moveSlide', page: 'p2', to: 0 }],
    () => expect(doc().pages.map((p) => p.id)[0]).toBe('p2'),
  ],
  [
    'setHidden',
    [{ op: 'setHidden', page: 1, hidden: true }],
    () => expect(doc().pages[1]!.hidden).toBe(true),
  ],
  [
    'setNotes',
    [{ op: 'setNotes', page: 1, text: 'palette spectrum\nexplainer' }],
    () => expect(doc().pages[1]!.notes).toBe('palette spectrum\nexplainer'),
  ],
  [
    'setBackground without a mode (Fill, as Format Background)',
    [{ op: 'setBackground', page: 1, picture: { image: 'img' } }],
    () => expect(doc().pages[1]!.backgroundImage).toEqual({ src: PNG, mode: 'fill' }),
  ],
  [
    'setBackground',
    [
      {
        op: 'setBackground',
        page: 1,
        fill: {
          type: 'linear',
          angle: 90,
          stops: [
            { color: '#ffffff', offset: 0 },
            { color: '#4472c4', offset: 1 },
          ],
        },
        picture: { image: 'img', mode: 'tile', transparency: 0.5 },
        all: true,
      },
    ],
    () => {
      for (const p of doc().pages) {
        expect(typeof p.background).toBe('object')
        expect(p.backgroundImage).toEqual({ src: PNG, mode: 'tile', transparency: 0.5 })
      }
    },
  ],
  [
    'applyTheme',
    [{ op: 'applyTheme', theme: 'Ocean', colors: { accent1: '#123456' }, minorFont: 'Lora' }],
    () => {
      expect(doc().theme).toMatchObject({ name: 'Ocean', colors: { accent1: '#123456' } })
      expect(doc().theme!.fonts.minor).toBe('Lora')
      // the old theme's accent 1 (Office blue) took the new one
      expect(el<ShapeElement>('a').fill).toBe('#123456')
    },
  ],
  [
    'recolorDesign',
    [{ op: 'recolorDesign', palette: ['#102030', '#f4efe6', '#d0451b'], font: 'Lora' }],
    () => expect(el<TextElement>('t').fontFamily).toBe('Lora'),
  ],
  [
    'importDesignMd',
    [{ op: 'importDesignMd', markdown: ':root { --color-text: #10203A; }' }],
    () => {
      expect(el<TextElement>('t').color).toBe('#10203A')
      expect(doc().design?.items.colour).toBe('designmd:c')
    },
  ],
  [
    'applyBrand',
    [{ op: 'applyBrand', src: 'data:image/png;base64,AAAA', name: 'Acme' }],
    () => expect(doc().design?.items.colour).toBe('brand:c'),
  ],
  [
    'findReplace',
    // case counts unless matchCase is false
    [
      { op: 'findReplace', find: 'hello', replace: 'Bye' },
      { op: 'findReplace', find: 'hello', replace: 'Hi', matchCase: false },
    ],
    () => {
      expect(el<TextElement>('t').text).toBe('Hi world')
    },
  ],
  [
    'applyHeaderFooter',
    [{ op: 'applyHeaderFooter', footer: 'ACME', slideNumber: true, date: 'auto' }],
    () => {
      for (const p of doc().pages) {
        const kinds = p.elements.flatMap((e) => (e.type === 'text' && e.footer ? [e.footer] : []))
        expect(kinds.sort()).toEqual(['date', 'number', 'text'])
      }
    },
  ],
  [
    'applyHeaderFooter leaves the unset boxes of each slide when the title slide has none',
    [
      { op: 'applyHeaderFooter', footer: 'A', slideNumber: true, date: 'auto', notOnTitle: true },
      { op: 'applyHeaderFooter', footer: 'B', notOnTitle: true },
    ],
    () => {
      const boxes = doc().pages.map((p) =>
        p.elements.flatMap((e) => (e.type === 'text' && e.footer ? [e.footer] : [])).sort(),
      )
      const all = ['date', 'number', 'text']
      expect(boxes).toEqual([[], all, all])
    },
  ],
  [
    'addSection',
    [{ op: 'addSection', page: 1, name: 'Middle' }],
    () => expect(sectionRanges(doc()).map((r) => r.section.name)).toEqual(['One', 'Middle', 'Two']),
  ],
  [
    'renameSection',
    [{ op: 'renameSection', id: 's2', name: 'Last' }],
    () => expect(doc().sections![1]!.name).toBe('Last'),
  ],
  [
    'removeSection',
    [{ op: 'removeSection', id: 's2', withSlides: true }],
    () => {
      expect(doc().sections!.map((s) => s.id)).toEqual(['s1'])
      expect(doc().pages).toHaveLength(2)
    },
  ],
  [
    'moveSection',
    [{ op: 'moveSection', id: 's2', dir: 'up' }],
    () => expect(doc().pages[0]!.id).toBe('p2'),
  ],
  [
    'setShowSettings',
    [{ op: 'setShowSettings', loop: true }],
    () => expect(doc().show).toEqual({ loop: true }),
  ],
  [
    'removeRecording',
    [{ op: 'removeRecording' }],
    () => expect(doc()).not.toHaveProperty('recording'),
  ],
  [
    'removeRecording takes only the camera picture',
    [{ op: 'removeRecording', only: 'camera' }],
    () => {
      expect(doc().recording).toMatchObject({ duration: 1000 })
      expect(doc().recording).not.toHaveProperty('camera')
    },
  ],
  [
    "setShowSettings puts a recorded talk's camera picture anywhere",
    [{ op: 'setShowSettings', camera: { place: [0.5, 0], shape: 'heart' } }],
    () => {
      expect(doc().recording!.camera).toMatchObject({ shape: 'heart', place: [0.5, 0] })
      const { recording } = JSON.parse(JSON.stringify(describeDesign(doc())))
      expect(recording.camera).toMatchObject({ shape: 'heart', place: [0.5, 0] })
      expect(recording.camera).not.toHaveProperty('corner')
    },
  ],
  [
    "setShowSettings places a recorded talk's camera picture",
    [
      {
        op: 'setShowSettings',
        camera: { corner: 'bottom-right', shape: 'round', hidden: [2] },
      },
    ],
    () => {
      const { clips: _, ...look } = doc().recording!.camera!
      expect(look).toEqual({ shape: 'round', hidden: ['p2'] })
      expect(describeDesign(doc())).toMatchObject({
        recording: {
          camera: { corner: 'bottom-right', size: 'medium', shape: 'round', hidden: [2] },
        },
      })
    },
  ],
  [
    'arrange places elements in a row, a column and a grid inside a box',
    [
      {
        op: 'arrange',
        ids: ['a', 'b', 'c'],
        layout: 'row',
        box: { x: 100, y: 200, width: 940, height: 100 },
        gap: 20,
      },
    ],
    () => {
      // three cells of (940 - 2 × 20) / 3 = 300 px
      expect(['a', 'b', 'c'].map((id) => [el(id).x, el(id).y, el(id).width])).toEqual([
        [100, 200, 300],
        [420, 200, 300],
        [740, 200, 300],
      ])
    },
  ],
  [
    'arrange takes a row gap wider than 2,000 px',
    [
      {
        op: 'arrange',
        ids: ['a', 'b'],
        layout: 'row',
        box: { x: 0, y: 0, width: 4000, height: 100 },
        gap: 2200,
      },
    ],
    () => expect([el('a').width, el('b').x]).toEqual([900, 3100]),
  ],
  [
    'arrange a column without fitting keeps the sizes',
    [
      {
        op: 'arrange',
        ids: ['a', 'b'],
        layout: 'column',
        box: { x: 0, y: 0, width: 500, height: 500 },
        gap: 10,
        fit: false,
      },
    ],
    () => {
      expect([el('a').x, el('a').y, el('a').width, el('a').height]).toEqual([0, 0, 100, 100])
      expect([el('b').x, el('b').y, el('b').height]).toEqual([0, 255, 100])
    },
  ],
  [
    'arrange a grid of four in two columns',
    [
      {
        op: 'arrange',
        ids: ['a', 'b', 'c', 'img'],
        layout: 'grid',
        columns: 2,
        box: { x: 0, y: 0, width: 210, height: 210 },
        gap: 10,
      },
    ],
    () => {
      expect(
        ['a', 'b', 'c', 'img'].map((id) => [el(id).x, el(id).y, el(id).width, el(id).height]),
      ).toEqual([
        [0, 0, 100, 100],
        [110, 0, 100, 100],
        [0, 110, 100, 100],
        [110, 110, 100, 100],
      ])
    },
  ],
  [
    'arrange honeycomb cuts pictures and shapes to hexagons in interlocking rows',
    [
      {
        op: 'arrange',
        ids: ['img', 'a', 'b', 'c'],
        layout: 'honeycomb',
        columns: 2,
        box: { x: 0, y: 0, width: 500, height: 1000 },
        gap: 10,
      },
    ],
    () => {
      const hive = doc().pages[0]!.elements.find(
        (e): e is GroupElement => e.type === 'group' && !!e.honeycomb,
      )!
      expect(hive.honeycomb).toEqual({ columns: 2, gap: 10 })
      expect([hive.x, hive.y]).toEqual([0, 0])
      expect(hive.children.map((c) => c.id)).toEqual(['img', 'a', 'b', 'c'])
      expect(el<ImageElement>('img').mask).toBe('hexagon')
      expect(['a', 'b', 'c'].map((id) => el<ShapeElement>(id).shapeId)).toEqual(
        Array(3).fill('hexagon'),
      )
      // the second cell of a row half a row lower
      expect(el('a').y).toBeGreaterThan(el('img').y)
      expect(el('b').y).toBeGreaterThan(el('img').y)
    },
  ],
  [
    'resizeDocument',
    [{ op: 'resizeDocument', width: 1080, height: 1920 }],
    () => {
      expect([doc().width, doc().height]).toEqual([1080, 1920])
      // the content is re-laid-out for the new size, as Resize does
      expect(el('a').x + el('a').width).toBeLessThanOrEqual(1080)
    },
  ],
  [
    'renameDocument renames the document and its first save',
    [{ op: 'renameDocument', name: 'Q3 review' }],
    () => expect(doc().name).toBe('Q3 review'),
  ],
  [
    "setDocumentInfo sets the document's Info",
    [{ op: 'setDocumentInfo', title: 'Q3', authors: [{ name: 'Ada' }], company: 'Acme' }],
    () => expect(doc().info).toEqual({ title: 'Q3', authors: [{ name: 'Ada' }], company: 'Acme' }),
  ],
]

describe('design ops through the artboard agent surface', () => {
  beforeEach(() => editor.loadDoc(createDocument({ width: 100, height: 100 })))

  it('bulkCreate returns the filled page ids in row order and one undo restores the template', async () => {
    const source = deck()
    source.pages[1]!.elements = [createText({ text: 'Badge for {{Name}} ({{src}})' })]
    const { output, before, undo } = await apply(
      'badges',
      [
        {
          op: 'bulkCreate',
          page: 'p1',
          rows: [
            { name: 'Ada', src: 'attachment:0' },
            { Name: 'Lin', src: 'lab' },
          ],
        },
      ],
      source,
    )
    const copies = doc().pages.slice(1, 3)
    expect(output).toMatchObject({ applied: true, records: [{ ids: copies.map((p) => p.id) }] })
    expect(copies.map((p) => (p.elements[0] as TextElement).text)).toEqual([
      'Badge for Ada (attachment:0)',
      'Badge for Lin (lab)',
    ])
    expect(new Set(doc().pages.map((p) => p.id)).size).toBe(4)
    expect(doc().pages.at(-1)?.id).toBe('p2')
    expect(copies.map((p) => p.id)).not.toContain('p1')
    expect(editor.past).toHaveLength(1)
    expect(await undo()).toBe('undone')
    expect(serializeDoc(editor.doc)).toBe(before)
  })

  it('bulkCreate requires its own batch when a slide moves before replacement', async () => {
    const source = deck()
    source.pages[1]!.elements = [createText({ text: '{{Name}}' })]
    const { agent, value } = open(source)
    const runId = 'badges'
    await agent.inspect({})
    value(await agent.beginRun({ runId, attachmentIds: [] }))
    const call = async (id: string, ops: unknown[]) =>
      JSON.parse(
        value(await agent.execute({ runId, call: { id, name: 'design_apply', input: { ops } } }))
          .output,
      )
    expect(await call('add', [{ op: 'addPage', after: 2 }])).toMatchObject({ applied: true })
    const before = serializeDoc(editor.doc)
    const bulk = { op: 'bulkCreate', page: 'p1', rows: [{ Name: 'Ada' }] }
    expect(
      value(
        await agent.assess!({
          runId,
          call: { id: 'assess', name: 'design_apply', input: { ops: [bulk] } },
        }),
      ),
    ).toEqual({ kind: 'delete-slides', count: 1 })
    const result = await call('fill', [
      { op: 'moveSlide', page: 'p1', to: 3 },
      { ...bulk, page: 3 },
    ])
    expect(result).toMatchObject({
      applied: false,
      failure: { error: expect.stringMatching(/alone|own batch/) },
    })
    expect(serializeDoc(editor.doc)).toBe(before)
    value(await agent.endRun({ runId }))
  })

  it('clickOn is refused with another trigger, in a design and for an element of another page', () => {
    const refusal = (op: object, source = deck()) => {
      const result = applyDesignOps(source, [
        { op: 'addAnimation', id: 'a', effect: 'fade', clickOn: 't', ...op },
      ])
      return 'failure' in result ? result.failure.error : 'applied'
    }
    expect(refusal({})).toBe('applied')
    expect(refusal({ trigger: 'auto' })).toMatch(/trigger click/)
    expect(refusal({ clickOn: 'nobody' })).toMatch(/no element "nobody"/)
    expect(refusal({}, { ...deck(), kind: 'design' })).toMatch(/presentations/)
    const other = deck()
    expect(refusal({ clickOn: other.pages[2]!.elements[0]!.id }, other)).toMatch(/another page/)
  })

  it('bulkCreate budgets copied media and repeated field values across rows', () => {
    const source = deck()
    const page = source.pages[1]!
    const rows = Array(32).fill({ Name: '林'.repeat(1024) })
    const styled = '{{Name}}'.repeat(90)
    for (const elements of [
      [
        createText({ text: '{{Name}}' }),
        createImage({ src: 'data:image/png;base64,' + 'A'.repeat(512 * 1024) }),
      ],
      [createText({ text: '{{name}}'.repeat(180) })],
      [
        createText({
          text: styled + '!',
          paragraphs: [{ runs: [{ text: styled, italic: true }, { text: '!' }] }],
        }),
      ],
    ]) {
      page.elements = elements
      const result = applyDesignOps(source, [{ op: 'bulkCreate', page: 1, rows }])
      expect('failure' in result ? result.failure.error : 'created pages').toMatch(/16 MiB/)
      expect(source.pages[1]!.id).toBe('p1')
    }
  })

  it('bulkCreate keeps the generated slides in their section and custom show', async () => {
    const source = deck()
    source.pages[2]!.elements = [createText({ text: '{{Name}}' })]
    source.customShows = [{ id: 'show', name: 'Badges', pages: ['p2', 'p1'] }]
    const { output, before, undo } = await apply(
      'section',
      [{ op: 'bulkCreate', page: 2, rows: [{ Name: 'Ada' }, { Name: 'Lin' }] }],
      source,
    )
    expect(output.applied).toBe(true)
    expect(sectionRanges(doc()).find((r) => r.section.id === 's2')?.pages).toEqual([2, 3])
    expect(showOrder(doc(), 'show')).toEqual([2, 3, 1])
    expect(await undo()).toBe('undone')
    expect(serializeDoc(editor.doc)).toBe(before)
  })

  it('bulkCreate keeps visible video scenes within the playback limit', () => {
    const source = deck()
    source.kind = 'video'
    const template = source.pages[0]!
    template.elements = [createText({ text: '{{Name}}' })]
    template.advanceAfter = 600_000
    source.pages[1]!.advanceAfter = 600_000
    source.pages[2]!.hidden = true
    const fill = (count: number) =>
      applyDesignOps(source, [
        { op: 'bulkCreate', page: 0, rows: Array(count).fill({ Name: 'Ada' }) },
      ])
    expect(fill(2)).toHaveProperty('doc.pages.length', 4)
    expect(fill(3)).toMatchObject({ failure: { error: expect.stringMatching(/30 minutes/) } })
    template.hidden = true
    expect(fill(3)).toHaveProperty('doc.pages.length', 5)
  })

  it('bulkCreate refuses invalid rows before creating any pages', async () => {
    const source = deck()
    source.pages[1]!.elements = [createText({ text: '{{Name}}' })]
    for (const [rows, message] of [
      [[], /rows/],
      [Array(101).fill({ Name: 'A' }), /100/],
      [[{ Name: 42 }], /string/],
      [[{ Name: 'a'.repeat(2049) }], /2048/],
      [[{ ['a'.repeat(129)]: 'A' }], /key|128/i],
      [[Object.fromEntries(Array.from({ length: 33 }, (_, i) => [String(i), 'A']))], /32/],
      [[{ Name: 'A' }, { Missing: 'B' }], /match/i],
    ] as const) {
      const { before, output } = await apply(
        'bad rows',
        [{ op: 'bulkCreate', page: 1, rows }],
        source,
      )
      expect((output.failure as { error: string }).error).toMatch(message)
      expect(serializeDoc(editor.doc)).toBe(before)
      expect(editor.past).toHaveLength(0)
    }
  })

  it('setDocumentInfo is one undo step and design_read shows the Info', async () => {
    const source = deck()
    source.info = { title: 'Old', keywords: ['a'], subject: 'S' }
    const { before, output, undo } = await apply(
      'info',
      [
        {
          op: 'setDocumentInfo',
          title: 'Q3 review',
          keywords: [],
          language: ['en'],
          license: 'CC-BY-4.0',
        },
      ],
      source,
    )
    expect(output.applied).toBe(true)
    const info = { title: 'Q3 review', license: 'CC-BY-4.0', language: ['en'], subject: 'S' }
    expect(doc().info).toEqual(info)
    // one undo step, as the dialog's OK, which Undo run takes back
    expect(editor.past).toHaveLength(1)
    expect(await undo()).toBe('undone')
    expect(serializeDoc(editor.doc)).toBe(before)
    // design_read gives the Info
    const { agent, value } = open({ ...source, info })
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'read', attachmentIds: [] }))
    const read = value(
      await agent.execute({ runId: 'read', call: { id: 'r', name: 'design_read', input: {} } }),
    )
    expect(JSON.parse(read.output).info).toEqual(info)
    value(await agent.endRun({ runId: 'read' }))
    // a refused op changes nothing
    const bad = await apply('bad', [{ op: 'setDocumentInfo', author: 'Ada' }], source)
    expect(bad.result.isError).toBe(true)
    expect(bad.result.output).toContain('use authors')
    expect(serializeDoc(editor.doc)).toBe(bad.before)
  })

  // docs/spec/agent-editors.md, setShowSettings: a deck as the editor sees it
  it('setShowSettings takes a deck without a kind and refuses a design', async () => {
    const plain = deck()
    delete plain.kind
    const { output } = await apply('loop', [{ op: 'setShowSettings', loop: true }], plain)
    expect(output.applied).toBe(true)
    expect(doc().show).toEqual({ loop: true })
    const design = createDocument({ width: 100, height: 100 })
    const refused = await apply('design', [{ op: 'setShowSettings', loop: true }], design)
    expect((refused.output.failure as { error: string }).error).toMatch(/presentation/)
  })

  it('the fixture deck is valid', () => {
    expect(checkDesign(deck()).errors).toEqual([])
  })

  it('every new op has a case', () => {
    const covered = new Set(CASES.flatMap(([, ops]) => ops.map((o) => (o as { op: string }).op)))
    const groups = ['arrange', 'format', 'tables', 'animation', 'document']
    for (const g of designOpCatalogBody().groups.filter((g) => groups.includes(g.name)))
      for (const op of g.ops) expect(covered, op).toContain(op)
    for (const op of ['moveSlide', 'setHidden', 'setSlideLayout', 'setBackground'])
      expect(covered, op).toContain(op)
  })

  for (const [name, ops, check] of CASES)
    it(`design_apply ${name} changes the document and undo run restores it`, async () => {
      const { before, result, output, undo } = await apply(name, ops)
      expect(result.isError, result.output).toBeFalsy()
      expect(result.mutated).toBe(true)
      expect(output.applied).toBe(true)
      check()
      // the change is one undo step, which "Undo run" takes back
      expect(await undo()).toBe('undone')
      expect(serializeDoc(editor.doc)).toBe(before)
    })
})

describe('design ops refuse what the editor would not make', () => {
  beforeEach(() => editor.loadDoc(createDocument({ width: 100, height: 100 })))

  it('a refused field names its unit and range', async () => {
    const { output } = await apply('units', [
      { op: 'updateElement', id: 't', set: { letterSpacing: 2 } },
    ])
    const failure = output.failure as { error: string }
    expect(failure.error).toMatch(/^set\.letterSpacing: .*\(letterSpacing: em, -0\.5\.\.0\.8\)$/)
    const { output: px } = await apply('px', [
      { op: 'addElement', page: 0, element: { type: 'text', text: 'x', letterSpacing: '4px' } },
    ])
    expect((px.failure as { error: string }).error).toMatch(
      /letterSpacing: .*number.*\(letterSpacing: em, -0\.5\.\.0\.8\)/,
    )
    // the guide lists the units and ranges
    const guide = designOpCatalogBody()
    expect(guide).toBeTruthy()
    const { DESIGN_ELEMENT_FIELDS } = await import('./design-ops')
    expect(DESIGN_ELEMENT_FIELDS.join('\n')).toContain('letterSpacing (em, -0.5..0.8)')
  })

  it('the read shorthand font and line end points name the fields to set instead', async () => {
    const { output } = await apply('font', [
      { op: 'addElement', page: 0, element: { type: 'text', text: 'x', font: 'Inter 32px 700' } },
    ])
    expect((output.failure as { error: string }).error).toContain(
      'font (use fontFamily, fontSize, fontWeight)',
    )
  })

  it('a new line of zero height is a rule as thick as its stroke', async () => {
    const { output } = await apply('rule', [
      {
        op: 'addElement',
        page: 0,
        element: { type: 'line', id: 'rule', x: 0, y: 50, width: 80, height: 0, strokeWidth: 3 },
      },
    ])
    expect(output.failure).toBeUndefined()
    const rule = doc().pages[0]!.elements.find((el) => el.id === 'rule')!
    expect(rule.height).toBe(3)
  })

  it('the AI sets font width and variable axes within the file ranges', async () => {
    // docs/spec/editors.md, Font width and variable axes (owner decision, 2026-10-25)
    const { output } = await apply('axes', [
      { op: 'updateElement', id: 't', set: { fontStretch: 125, fontVariation: { CASL: 1 } } },
      {
        op: 'setRichText',
        id: 't',
        paragraphs: [{ runs: [{ text: 'Hello ' }, { text: 'world', fontStretch: 75 }] }],
      },
    ])
    expect(output.applied, JSON.stringify(output)).toBe(true)
    const t = el<TextElement>('t')
    expect([t.fontStretch, t.fontVariation]).toEqual([125, { CASL: 1 }])
    expect(t.paragraphs?.[0]?.runs.map((r) => r.fontStretch)).toEqual([undefined, 75])
    for (const [ops, message] of [
      [
        [{ op: 'updateElement', id: 't', set: { fontStretch: 300 } }],
        /fontStretch: .*%, 50\.\.200/,
      ],
      [[{ op: 'updateElement', id: 't', set: { fontVariation: { wght: 700 } } }], /fontVariation/],
      [[{ op: 'updateElement', id: 't', set: { fontVariation: { ab: 1 } } }], /fontVariation/],
      [
        [{ op: 'updateElement', id: 'a', set: { fontStretch: 90 } }],
        /a shape element takes no fontStretch/,
      ],
    ] as [unknown[], RegExp][]) {
      const { result } = await apply('axes-refused', ops)
      expect(result.isError, JSON.stringify(ops)).toBe(true)
      expect(result.output, JSON.stringify(ops)).toMatch(message)
    }
    const { DESIGN_ELEMENT_FIELDS } = await import('./design-ops')
    expect(DESIGN_ELEMENT_FIELDS.join('\n')).toContain('fontStretch (%, 50..200)')
  })

  it('common shape names resolve to library shapes', async () => {
    const names: [string, string][] = [
      ['rectangle', 'rect'],
      ['Square', 'rect'],
      ['roundRect', 'rounded-rect'],
      ['roundedRect', 'rounded-rect'],
      ['rounded rectangle', 'rounded-rect'],
      ['roundedRectangle', 'rounded-rect'],
      ['ellipse', 'circle'],
      ['oval', 'circle'],
      ['star', 'star-5'],
      ['star5', 'star-5'],
      ['bolt', 'lightning'],
      ['star7', 'prst:star7'],
      ['flowChartDecision', 'prst:flowChartDecision'],
      ['hexagon', 'hexagon'],
    ]
    const { output } = await apply(
      'shape names',
      names.map(([shapeId], i) => ({
        op: 'addElement',
        page: 0,
        element: { type: 'shape', id: `s${i}`, shapeId },
      })),
    )
    expect(output.applied, JSON.stringify(output)).toBe(true)
    expect(names.map((_, i) => el<ShapeElement>(`s${i}`).shapeId)).toEqual(
      names.map(([, id]) => id),
    )
    const { output: updated } = await apply('shape names update', [
      { op: 'updateElement', id: 'a', set: { shapeId: 'oval' } },
    ])
    expect(updated.applied, JSON.stringify(updated)).toBe(true)
    expect(el<ShapeElement>('a').shapeId).toBe('circle')
  })

  it('an unknown op name is refused with the supported ops and a guess', async () => {
    // design_apply's schema lists no op enum (its description names the ops by topic)
    const { result, before } = await apply('unknown op', [{ op: 'addElemnt', page: 0 }])
    expect(result.isError).toBe(true)
    const { failure } = JSON.parse(result.output) as {
      failure: { error: string; reason?: string; did_you_mean?: string }
    }
    expect(failure.error).toMatch(/unknown op "addElemnt"\. Supported ops: \[/)
    expect(failure.error).toContain('addElement')
    expect(JSON.stringify(failure)).toContain('addElement')
    expect(serializeDoc(editor.doc)).toEqual(before)
  })

  it('an op named like an object property is an unknown op, not an internal error', async () => {
    for (const op of ['constructor', 'toString', 'hasOwnProperty']) {
      const { result } = await apply(`op ${op}`, [{ op }])
      expect(result.isError).toBe(true)
      const { failure } = JSON.parse(result.output) as { failure: { error: string } }
      expect(failure.error).toMatch(new RegExp(`unknown op "${op}"`))
    }
  })

  it('an unknown shape name is refused with the valid names', async () => {
    const { result } = await apply('unknown shape', [
      { op: 'addElement', page: 0, element: { type: 'shape', shapeId: 'flame' } },
    ])
    expect(result.isError).toBe(true)
    const error = (JSON.parse(result.output) as { failure: { error: string } }).failure.error
    expect(error).toMatch(/unknown shape "flame"/)
    expect(error).toContain('rounded-rect')
    expect(error).toContain('star-5')
    expect(error).toContain('prst:')
  })

  it('the elements guide lists the valid shape names', async () => {
    const { DESIGN_ELEMENT_FIELDS } = await import('./design-ops')
    const guide = DESIGN_ELEMENT_FIELDS.join('\n')
    for (const id of ['rect', 'rounded-rect', 'circle', 'pill', 'star-5', 'heart', 'arrow-right'])
      expect(guide).toMatch(new RegExp(`shapeId[^\\n]*\\b${id}\\b`))
  })

  it('a deck with empty pages left is still building: edit results list the empty pages', async () => {
    const added = await apply('empty', [{ op: 'addPage' }, { op: 'addPage' }])
    expect(added.output.emptyPages).toEqual([4, 5])
    const filled = await apply('filled', [
      { op: 'addPage' },
      { op: 'addElement', page: 3, element: { type: 'text', text: 'Fourth' } },
    ])
    expect(filled.output.applied).toBe(true)
    expect(filled.output).not.toHaveProperty('emptyPages')
  })

  it("addElement takes the caller's id and later ops of the batch use it", async () => {
    const { output } = await apply('ids', [
      { op: 'addElement', page: 0, element: { type: 'shape', id: 'card-1', x: 0, y: 0 } },
      { op: 'addElement', page: 0, element: { type: 'text', id: 'card-1-text', text: 'One' } },
      { op: 'move', id: 'card-1-text', x: 40, y: 40 },
    ])
    expect(output.applied).toBe(true)
    expect((output.records as { created?: string }[]).map((r) => r.created)).toEqual([
      'card-1',
      'card-1-text',
      undefined,
    ])
    expect([el('card-1-text').x, el('card-1-text').y]).toEqual([40, 40])
  })

  it('updateElement writes only checked fields: animations and effects go through their ops', async () => {
    const fade = { effect: 'fade', duration: 500, delay: 0, trigger: 'auto', order: 0 }
    for (const [ops, message] of [
      [[{ op: 'updateElement', id: 'a', set: { animations: [fade] } }], /use addAnimation/],
      [
        [{ op: 'updateElement', id: 'a', set: { animation: { effect: 'boom' } } }],
        /use addAnimation/,
      ],
      [[{ op: 'updateElement', id: 'a', set: { shadow: { x: 1 } } }], /use setEffects/],
      [[{ op: 'updateElement', id: 'a', set: { link: { url: 'javascript:x' } } }], /use setLink/],
      [
        [{ op: 'updateElement', id: 'a', set: { fontSize: 40 } }],
        /a shape element takes no fontSize/,
      ],
      [[{ op: 'updateElement', id: 'a', set: { opacity: 3 } }], /set\.opacity/],
      [
        [{ op: 'updateElement', id: 'a', set: { mask: 'blob-1' } }],
        /a shape element takes no mask/,
      ],
      [[{ op: 'updateElement', id: 'img', set: { mask: 'nope' } }], /not a shape of the library/],
      [
        [{ op: 'updateElement', id: 'img', set: { filters: { grayscale: 300 } } }],
        /set\.filters\.grayscale/,
      ],
      [
        [{ op: 'updateElement', id: 'a', set: { filters: { sepia: 50 } } }],
        /a shape element takes no filters/,
      ],
      [
        [{ op: 'addElement', page: 0, element: { type: 'text', text: 'x', animations: [fade] } }],
        /use addAnimation/,
      ],
      [[{ op: 'addAnimation', id: 'a', effect: 'play' }], /for video and audio/],
      [[{ op: 'addAnimation', id: 'a', effect: 'path' }], /needs path/],
      [[{ op: 'addAnimation', id: 'a', effect: 'fade', duration: 30000 }], /duration/],
      [[{ op: 'addAnimation', id: 'a', effect: 'fade', byParagraph: true }], /for text boxes/],
      [
        [{ op: 'addAnimation', id: 't', effect: 'word-swap', params: { words: 'x'.repeat(201) } }],
        /params: at most 16 names/,
      ],
      [[{ op: 'addAnimation', id: 'c', effect: 'fade', trigger: 'click', at: 100 }], /automatic/],
      [[{ op: 'addAnimation', id: 'a', effect: 'word-swap' }], /for text boxes/],
      [[{ op: 'groupElements', ids: ['a', 'g1'] }], /inside a group/],
      [[{ op: 'setLink', id: 'a', link: { url: 'javascript:alert(1)' } }], /not a web/],
      [[{ op: 'setImageFill', id: 'a', picture: { src: 'https://x.example/a.png' } }], /picture/],
      [[{ op: 'setSlideLayout', page: 0, layout: 'nope' }], /no layout/],
      [[{ op: 'removeSection', id: 's9' }], /no section/],
      [[{ op: 'setTableCell', id: 'tbl', row: 5, col: 0, text: 'x' }], /outside/],
      [
        [{ op: 'setChartData', id: 'ch', series: [{ name: 'S', values: [1] }] }],
        /1 values for 4 categories/,
      ],
    ] as [unknown[], RegExp][]) {
      const { result } = await apply('refused', ops)
      expect(result.isError, JSON.stringify(ops)).toBe(true)
      expect(result.mutated).toBeFalsy()
      expect(result.output, JSON.stringify(ops)).toMatch(message)
    }
  })

  it('addElement and updateElement reject radius on a shape and point to rounded-rect', async () => {
    for (const ops of [
      [{ op: 'updateElement', id: 'a', set: { radius: 24 } }],
      [{ op: 'addElement', page: 0, element: { type: 'shape', shapeId: 'rect', radius: 24 } }],
    ]) {
      const { result } = await apply('radius', ops)
      expect(result.isError, JSON.stringify(ops)).toBe(true)
      expect(result.output).toMatch(/a shape element takes no radius.*shapeId \\"rounded-rect/)
    }
    // a picture keeps its corner radius
    const { result } = await apply('radius-img', [
      { op: 'updateElement', id: 'img', set: { radius: 24 } },
    ])
    expect(result.isError).toBeFalsy()
  })

  it('chart ops set the chart style fields within their ranges and remove them with null', async () => {
    const style = { lineWidth: 4.5, barRadius: 0.5, gridColor: '#cccccc', fontSize: 24 }
    const added = await apply('chart-style', [
      {
        op: 'addChart',
        page: 2,
        type: 'line',
        categories: ['A'],
        series: [{ name: 'S', values: [1] }],
        ...style,
        marker: 'diamond',
      },
    ])
    expect(added.result.isError, added.result.output).toBeFalsy()
    const c = doc().pages[2]!.elements.find((e) => e.type === 'chart') as ChartElement
    expect(c.chart).toMatchObject({ ...style, marker: 'diamond' })

    const set = await apply('chart-style-set', [
      { op: 'setChartData', id: 'ch', ...style, marker: 'none' },
      { op: 'setChartData', id: 'ch', lineWidth: null, marker: null },
    ])
    expect(set.result.isError, set.result.output).toBeFalsy()
    const data = el<ChartElement>('ch').chart
    expect(data).toMatchObject({ barRadius: 0.5, gridColor: '#cccccc', fontSize: 24 })
    expect(data.lineWidth).toBeUndefined()
    expect(data.marker).toBeUndefined()

    for (const bad of [
      { lineWidth: 0.4 },
      { lineWidth: 25 },
      { barRadius: 0.6 },
      { fontSize: 7 },
      { fontSize: 121 },
      { gridColor: 'url(javascript:alert(1))' },
      { marker: 'star' },
    ]) {
      const { result } = await apply('chart-style-bad', [{ op: 'setChartData', id: 'ch', ...bad }])
      expect(result.isError, JSON.stringify(bad)).toBe(true)
      expect(result.mutated).toBeFalsy()
    }
  })

  it('chart ops take colours under every editor’s name, a list or by index, and the gap width', async () => {
    const colors = ['#112233', '#445566']
    const series = ['S', 'T', 'U'].map((name) => ({ name, values: [1, 2, 3] }))
    const at = () => el<ChartElement>('ch').chart
    const data = { op: 'setChartData', id: 'ch', type: 'column', categories: ['A', 'B', 'C'] }
    for (const name of ['colors', 'colorScheme', 'seriesColors', 'palette']) {
      const { result } = await apply(name, [{ ...data, series, [name]: colors, gapWidthPct: 40 }])
      expect(result.isError, result.output).toBeFalsy()
      expect(at().series.map((s) => s.color)).toEqual(['#112233', '#445566', '#112233'])
      expect(at().gapWidthPct).toBe(40)
    }
    const last = { ...data, series, colors }
    await apply('one', [last, { op: 'setChartData', id: 'ch', colors: { 1: '#abcdef' } }])
    expect(at().series.map((s) => s.color)).toEqual(['#112233', '#abcdef', '#112233'])
    // a pie's colours are its slices'
    await apply('pie', [last, { op: 'setChartData', id: 'ch', type: 'pie', colors }])
    expect(at().series[0]!.pointColors).toEqual(['#112233', '#445566', '#112233'])
    const pie = { ...data, type: 'pie', series: [series[0]!], colors }
    await apply('named', [pie, { op: 'setChartData', id: 'ch', palette: 'warm' }])
    expect(at().palette).toBe('warm')
    expect(at().series[0]!.pointColors).toBeUndefined()
  })

  it('an op that removes the page on show shows the last one left', async () => {
    const { agent, value } = open(deck())
    editor.setPageIndex(2)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'shown', attachmentIds: [] }))
    const ops = [{ op: 'removeSection', id: 's2', withSlides: true }]
    const result = value(
      await agent.execute({
        runId: 'shown',
        call: { id: 's', name: 'design_apply', input: { ops } },
      }),
    )
    expect(result.isError, result.output).toBeFalsy()
    expect(editor.pageIndex).toBe(1)
    expect(editor.page).toBeDefined()
  })

  it('an imported deck keeps its animations editable: an instant Appear, an error it had', async () => {
    const imported = deck()
    const els = imported.pages[0]!.elements
    const appear = { effect: 'fade' as const, duration: 1, delay: 0, trigger: 'auto' as const }
    els.find((e) => e.id === 'b')!.animation = { ...appear, order: 0 }
    // an animation the validator refuses (a delay past its range) stays as it came
    els.find((e) => e.id === 'c')!.animation = {
      ...appear,
      trigger: 'click',
      delay: 15000,
      order: 1,
    }
    expect(checkDesign(imported).errors).toEqual([expect.stringMatching(/c: invalid animation/)])
    const { agent, value } = open(imported)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'imported', attachmentIds: [] }))
    const result = value(
      await agent.execute({
        runId: 'imported',
        call: {
          id: 'i',
          name: 'design_apply',
          input: {
            ops: [
              { op: 'setAnimation', id: 'b', index: 0, trigger: 'click' },
              { op: 'reorderAnimation', page: 0, step: 1, dir: 'earlier' },
            ],
          },
        },
      }),
    )
    expect(result.isError, result.output).toBeFalsy()
    expect(el('c').animation!.order).toBeLessThan(el('b').animation!.order)
  })

  it('write_design takes the fields addElement takes, nothing else', async () => {
    const { agent, value } = open(deck())
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'describe', attachmentIds: [] }))
    const before = serializeDoc(editor.doc)
    const fade = { effect: 'spin', duration: 50, delay: 0, trigger: 'auto', order: 0 }
    const result = value(
      await agent.execute({
        runId: 'describe',
        call: {
          id: 'w',
          name: 'write_design',
          input: {
            document: { pages: [{ elements: [{ type: 'text', text: 'x', animations: [fade] }] }] },
          },
        },
      }),
    )
    expect(result.isError).toBe(true)
    expect(result.output).toMatch(/cannot set animations \(use addAnimation/)
    expect(serializeDoc(editor.doc)).toBe(before)
  })

  it('design_read shows what the ops change', async () => {
    const { result } = await apply('setup', [
      { op: 'setTransition', page: 0, effect: 'fade' },
      { op: 'setEffects', id: 'a', glow: { color: '#ff0000', size: 6 } },
      { op: 'setImageFill', id: 'b', picture: { image: 'img' } },
      { op: 'setTableCell', id: 'tbl', row: 0, col: 1, text: 'Q1' },
      { op: 'updateElement', id: 'img', set: { filters: { grayscale: 100 } } },
    ])
    expect(result.isError).toBeFalsy()
    // a surface of its own reads what the run left
    const { agent: reader, value } = open(editor.doc)
    await reader.inspect({})
    value(await reader.beginRun({ runId: 'read', attachmentIds: [] }))
    const read = value(
      await reader.execute({
        runId: 'read',
        call: { id: 'r', name: 'design_read', input: { page: 0 } },
      }),
    )
    const out = JSON.parse(read.output)
    const page = out.pages[0]
    const byId = (id: string) => page.elements.find((e: { id: string }) => e.id === id)
    expect(page.transition).toEqual({ effect: 'fade', duration: 600 })
    expect(page.animationSteps).toEqual([
      { id: 'b', index: 0, effect: 'fade', on: 'auto' },
      { id: 'c', index: 0, effect: 'fade', on: 'click' },
    ])
    expect(byId('a').glow).toEqual({ color: '#ff0000', size: 6 })
    expect(byId('b').pictureFill).toMatch(/image\/png data URL/)
    // only the filters that change the picture
    expect(byId('img').filters).toEqual({ grayscale: 100 })
    expect(byId('b').animations).toHaveLength(1)
    expect(byId('tbl').table).toMatchObject({
      rows: 2,
      cols: 2,
      cells: [
        ['', 'Q1'],
        ['', ''],
      ],
    })
    expect(byId('ch').chart).toMatchObject({ type: 'column', legend: 'bottom' })
    expect(out.sections).toEqual([
      { id: 's1', name: 'One', firstPage: 0 },
      { id: 's2', name: 'Two', firstPage: 2 },
    ])
    expect(out.theme.name).toBe('Office')
  })
})

it('design_apply tells the model which texts it made hard to read', async () => {
  const pale = await apply('contrast', [
    { op: 'updateElement', id: 't', set: { color: '#f4f4f4' } },
  ])
  expect(pale.output.lowContrast).toEqual([
    expect.objectContaining({ page: 0, id: 't', color: '#f4f4f4' }),
  ])
  expect(pale.output.hint).toContain('3:1')
  const dark = await apply('readable', [
    { op: 'updateElement', id: 't', set: { color: '#0f766e' } },
  ])
  expect(dark.output).not.toHaveProperty('lowContrast')
})

describe('ops that name an element and a page', () => {
  beforeEach(() => editor.loadDoc(createDocument({ width: 100, height: 100 })))

  /** two design_apply calls in one run on the fixture deck */
  async function twoBatches(first: unknown[], second: unknown[]) {
    const { agent, value } = open(deck())
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'pages', attachmentIds: [] }))
    const call = async (id: string, ops: unknown[]) =>
      JSON.parse(
        value(
          await agent.execute({
            runId: 'pages',
            call: { id, name: 'design_apply', input: { ops } },
          }),
        ).output,
      ) as Record<string, unknown>
    const a = await call('c1', first)
    const b = await call('c2', second)
    value(await agent.endRun({ runId: 'pages' }))
    return [a, b] as const
  }

  it('addPage with duplicate returns the ids of the copies', async () => {
    const [out] = await twoBatches([{ op: 'addPage', duplicate: 0, after: 0 }], [])
    const record = (out.records as { created: string; copies: Record<string, string> }[])[0]!
    const copy = doc().pages[1]!
    expect(copy.id).toBe(record.created)
    expect(Object.keys(record.copies)).toContain('t')
    expect(find(record.copies.t!)).toBeDefined()
    expect(copy.elements.map((e) => e.id)).toContain(record.copies.t)
    // group children are mapped too
    expect(find(record.copies.g1!)).toBeDefined()
  })

  it('an op given a page its element is not on is refused with the look-alike on that page', async () => {
    const dup = { op: 'addPage', duplicate: 0, after: 0 }
    const [out, refused] = await twoBatches(
      [dup, dup, dup],
      [{ op: 'setText', page: 2, id: 't', text: '3' }],
    )
    const copies = (out.records as { copies: Record<string, string> }[]).map((r) => r.copies.t!)
    const onPage2 = copies.find((id) => doc().pages[2]!.elements.some((e) => e.id === id))!
    expect(refused.applied).toBe(false)
    const failure = refused.failure as {
      index: number
      error: string
      reason: string
      available: string[]
      did_you_mean: string
    }
    expect(failure.index).toBe(0)
    expect(failure.reason).toBe('target_not_found')
    expect(failure.error).toContain('"t" is on page 0, not page 2')
    expect(failure.error).toContain(`"${onPage2}"`)
    expect(failure.did_you_mean).toBe(onPage2)
    expect(failure.available).toContain(onPage2)
    // nothing changed: page 0 keeps its text
    expect(el<TextElement>('t').text).toBe('Hello world')
    // on its own page, the same op runs; a page id works as an index does
    const [ok] = await twoBatches(
      [
        { op: 'setText', page: 0, id: 't', text: 'Step 1' },
        { op: 'move', page: 'p2', id: 'st', dx: 5 },
      ],
      [],
    )
    expect(ok.applied, JSON.stringify(ok)).toBe(true)
    // ids: every element is checked; setFill with an element on another page names it too
    for (const op of [
      { op: 'alignElements', page: 1, ids: ['a', 'c'], mode: 'left' },
      { op: 'setFill', page: 1, id: 'a', fill: '#ff0000' },
    ]) {
      const { output } = await apply('ids', [op])
      expect((output.failure as { error: string }).error).toContain('"a" is on page 0, not page 1')
    }
  })

  it('setTableStyle header on a table without a style shows a header row, and takes it away', () => {
    const made = (header: boolean, from: ArtboardDocument) => {
      const r = applyDesignOps(from, [{ op: 'setTableStyle', id: 'tbl', header }])
      if ('failure' in r) throw new Error(JSON.stringify(r.failure))
      return r.doc
    }
    const plain = deck()
    const first = (d: ArtboardDocument) => {
      const t = d.pages[0]!.elements.find((e) => e.id === 'tbl') as TableElement
      const box = cellBoxes(t)[0]!
      return { fill: box.fill, weight: cellText(t, box).fontWeight }
    }
    delete (plain.pages[0]!.elements.find((e) => e.id === 'tbl') as TableElement).look
    expect(first(plain)).toEqual({ fill: undefined, weight: 400 })
    const on = made(true, plain)
    expect(first(on)).toEqual({ fill: '#f2f2f2', weight: 700 })
    expect(first(made(false, on))).toEqual({ fill: undefined, weight: 400 })
  })

  it('resizeDocument is refused on a website, which has no Resize', async () => {
    const site = deck()
    site.kind = 'site'
    const { agent, value } = open(site)
    const before = serializeDoc(editor.doc)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'site', attachmentIds: [] }))
    const reply = value(
      await agent.execute({
        runId: 'site',
        call: {
          id: 'c1',
          name: 'design_apply',
          input: { ops: [{ op: 'resizeDocument', width: 1080, height: 1920 }] },
        },
      }),
    )
    expect(JSON.parse(reply.output).failure.error).toMatch(/website/)
    expect(serializeDoc(editor.doc)).toBe(before)
    expect(editor.past).toHaveLength(0)
    value(await agent.endRun({ runId: 'site' }))
  })
})
