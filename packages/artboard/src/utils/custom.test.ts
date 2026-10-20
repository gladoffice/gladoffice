// SPDX-License-Identifier: Apache-2.0
// Custom properties (docs/spec/template-semantics.md, Visual styles): the look a user sets by
// hand joins the element's `custom` list; a style leaves it.
import { beforeEach, describe, expect, it } from 'vitest'
import { applyDesignOps } from '../agent/design-ops'
import { setTransition, transitionToAll } from '../animation/effects'
import { createChart } from '../chart/data'
import { editor, findElement } from '../store/editorStore.svelte'
import { styleRange } from '../text/runs'
import type {
  ArtboardDocument,
  CanvasElement,
  ChartElement,
  GroupElement,
  TableElement,
  TextElement,
} from '../types'
import { createDocument, createImage, createLine, createShape, createText } from './factory'
import { createTable, insertRow } from './table'
import { applyTheme, THEMES } from './theme'

const el = (id: string): CanvasElement => findElement(editor.doc.pages[0]!, id)!

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
})

describe('custom properties in the editor', () => {
  it('a property set in a panel joins the element’s custom list once', () => {
    const shape = createShape({ fill: '#ffffff' })
    editor.addElements([shape])
    editor.updateElements([shape.id], { fill: '#ff0000' })
    editor.updateElements([shape.id], { fill: '#00ff00' })
    editor.updateElements([shape.id], (e) => {
      if (e.type === 'shape') {
        e.strokeWidth = 4
        e.shadow = { x: 0, y: 4, blur: 8, color: '#00000066' }
      }
    })
    // the same value again is no change
    editor.updateElements([shape.id], { opacity: shape.opacity })
    expect(el(shape.id).custom).toEqual(['fill', 'strokeWidth', 'shadow'])
  })

  it('moving, sizing, content and derived syncs record nothing', () => {
    const text = createText({ text: 'Hello' })
    const pic = createImage({})
    editor.addElements([text, pic])
    editor.updateElements([text.id, pic.id], { x: 10, y: 20, width: 300, rotation: 5 })
    editor.updateElements([text.id], { height: 99 }, { noHistory: true })
    editor.setEditedText(text.id, [{ runs: [{ text: 'Hello there' }] }])
    editor.updateElements([pic.id], { src: 'data:image/png;base64,AAAA', cropScale: 1.5 })
    expect(el(text.id).custom).toBeUndefined()
    expect(el(pic.id).custom).toBeUndefined()
  })

  it('a font, a colour or formatting part of a text records it', () => {
    const text = createText({ text: 'Hello world' })
    editor.addElements([text])
    editor.updateElements([text.id], { fontFamily: 'Lora', fontSize: 40 })
    editor.updateElements([text.id], (e) => {
      if (e.type === 'text') styleRange(e, 0, 5, { color: '#ff0000' })
    })
    expect(el(text.id).custom).toEqual(['fontFamily', 'fontSize', 'runs'])
    // typing inside a formatted run adds no formatting
    const typed = el(text.id) as TextElement
    editor.updateElements([text.id], { custom: undefined })
    editor.setEditedText(text.id, [
      { runs: [{ ...typed.paragraphs![0]!.runs[0]!, text: 'Hellooo' }, { text: ' world' }] },
    ])
    expect(el(text.id).custom).toBeUndefined()
  })

  it('animations and photo filters and recolour set by hand are custom', () => {
    const pic = createImage({})
    editor.addElements([pic])
    editor.updateElements([pic.id], {
      animation: { effect: 'fade', duration: 500, delay: 0, trigger: 'auto', order: 0 },
    })
    editor.updateElements([pic.id], (e) => {
      if (e.type === 'image') {
        e.filters = { ...e.filters, sepia: 60 }
        e.recolor = { kind: 'grayscale' }
      }
    })
    expect(el(pic.id).custom).toEqual(['animation', 'filters', 'recolor'])
  })

  it('a hand-set icon, chart, table cell or shape adjustment is custom', () => {
    const icon = createImage({
      generated: {
        kind: 'icon',
        name: 'star',
        markup: '<path d="M0 0"/>',
        color: '#000000',
        strokeWidth: 2,
      },
    })
    const chart = createChart()
    const table = createTable({ rows: 2, cols: 2 })
    const shape = createShape({ shapeId: 'rounded-rect' })
    editor.addElements([icon, chart, table, shape])
    editor.updateElements([icon.id], (e) => {
      if (e.type === 'image' && e.generated) e.generated = { ...e.generated, color: '#ff0000' }
    })
    editor.updateElements([chart.id], (e) => {
      if (e.type === 'chart') e.chart.series[0]!.color = '#ff0000'
    })
    // a cell's formatting goes through the cell's text box
    editor.updateElements([`${table.id}:0:1`], { color: '#ff0000' })
    editor.updateElements(
      [shape.id],
      (e) => {
        if (e.type === 'shape') e.adjust = { adj: 30000 }
      },
      { transient: true },
    )
    expect(el(icon.id).custom).toEqual(['generated'])
    expect(el(chart.id).custom).toEqual(['chart'])
    expect(el(table.id).custom).toEqual(['rows'])
    expect(el(shape.id).custom).toEqual(['adjust'])
    // a cell's fill set in the table's own controls
    editor.updateElements([table.id], { custom: undefined })
    editor.updateElements([table.id], (e) => {
      if (e.type === 'table') e.rows[1]!.cells[0]!.fill = '#00ff00'
    })
    expect(el(table.id).custom).toEqual(['rows'])
  })

  it('a chart’s data and a table’s text and rows record nothing', () => {
    const chart = createChart()
    const table = createTable({ rows: 2, cols: 2 })
    editor.addElements([chart, table])
    editor.updateElements([chart.id], (e) => {
      if (e.type !== 'chart') return
      e.chart.categories.push('Extra')
      e.chart.series.push({ name: 'Added', values: [1, 2, 3, 4, 5] })
      e.chart.series[0]!.values[0] = 99
      e.chart.title = 'Revenue'
    })
    editor.setEditedText(`${table.id}:0:0`, [{ runs: [{ text: 'Region' }] }])
    editor.updateElements([table.id], (e) => {
      if (e.type === 'table') insertRow(e, 0, 'below')
    })
    expect((el(chart.id) as ChartElement).chart.title).toBe('Revenue')
    expect((el(table.id) as TableElement).rows[0]!.cells[0]!.text).toBe('Region')
    expect(el(chart.id).custom).toBeUndefined()
    expect(el(table.id).custom).toBeUndefined()
  })

  it('a look pasted on a group marks its children', () => {
    const a = createShape({ fill: '#ffffff' })
    const b = createShape({ fill: '#ffffff' })
    const source = createShape({ fill: '#123456', strokeWidth: 3, stroke: '#000000' })
    editor.addElements([a, b, source])
    editor.select([a.id, b.id])
    editor.groupSelection()
    const group = editor.doc.pages[0]!.elements.find((e) => e.type === 'group') as GroupElement
    editor.select([source.id])
    editor.copyStyle()
    editor.select([group.id])
    editor.pasteStyle()
    const children = (el(group.id) as GroupElement).children
    expect(children).toHaveLength(2)
    for (const c of children)
      expect([...c.custom!].sort()).toEqual(['fill', 'stroke', 'strokeWidth'])
  })

  it('a template, a theme or Recolor records nothing', () => {
    const text = createText({ text: 'Hello', color: '#000000', fontFamily: 'Inter' })
    editor.addElements([text])
    editor.mapDocument((d) => applyTheme(d, THEMES[1]!))
    editor.mapDocument((d) => {
      const t = d.pages[0]!.elements[0] as TextElement
      t.color = '#336699'
    })
    expect(el(text.id).custom).toBeUndefined()
  })

  it('duplicating, copying, grouping and ungrouping keep the style fields', () => {
    const params = { wobble: 0.3, pressure: 0.5, grain: 0.1, taper: 0.4, segment: 0 }
    const shape = createShape({
      deco: 'ornament',
      ornamentKind: 'corner',
      strokeKind: 'brush',
      strokeParams: params,
      custom: ['fill'],
    })
    const line = createLine({ deco: 'divider', strokeCompound: 'dbl', strokeKind: 'stitch' })
    editor.addElements([shape, line])
    const fields = (e: CanvasElement) => {
      const { deco, ornamentKind, custom } = e
      const { strokeKind, strokeParams, strokeCompound } = e as unknown as Record<string, unknown>
      return { deco, ornamentKind, custom, strokeKind, strokeParams, strokeCompound }
    }
    const want = [fields(shape), fields(line)]
    editor.select([shape.id, line.id])
    editor.duplicateSelection()
    expect(editor.selectedElements.map(fields)).toEqual(want)
    editor.copySelection()
    editor.paste()
    expect(editor.selectedElements.map(fields)).toEqual(want)
    editor.groupSelection()
    const group = editor.selectedElements[0] as GroupElement
    expect(group.children.map(fields)).toEqual(want)
    editor.ungroupSelection()
    expect(editor.selectedElements.map(fields)).toEqual(want)
  })
})

describe('custom properties from the AI', () => {
  const doc = (els: CanvasElement[]): ArtboardDocument => {
    const d = createDocument({ width: 1000, height: 800 })
    d.pages[0]!.elements.push(...els)
    return d
  }
  const run = (d: ArtboardDocument, ops: unknown[]) => {
    const out = applyDesignOps(d, ops)
    if ('failure' in out) throw new Error(out.failure.error)
    return out.doc.pages[0]!.elements
  }

  it('an AI design edit counts as an edit by hand', () => {
    const shape = createShape({ id: 's1', fill: '#ffffff' })
    const text = createText({ id: 't1', text: 'Hi' })
    const [s, t] = run(doc([shape, text]), [
      { op: 'updateElement', id: 's1', set: { fill: '#ff0000', strokeWidth: 2, x: 40 } },
      { op: 'addAnimation', id: 't1', effect: 'fade' },
      { op: 'move', id: 't1', x: 300 },
    ])
    expect(s!.custom).toEqual(['fill', 'strokeWidth'])
    expect(t!.custom).toEqual(['animation'])
  })

  it('an AI theme records nothing, nor does a new element', () => {
    const text = createText({ id: 't1', text: 'Hi', color: '#000000' })
    const els = run(doc([text]), [
      { op: 'applyTheme', theme: THEMES[1]!.name },
      { op: 'addElement', page: 0, element: { type: 'shape', fill: '#ff0000' } },
    ])
    expect(els.map((e) => e.custom)).toEqual([undefined, undefined])
  })
})

describe('custom marks on pages', () => {
  it('a page transition set by hand is custom', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    doc.pages.push({ id: 'p2', background: '#ffffff', elements: [] })
    const [first, second] = doc.pages
    setTransition(first!, 'fade')
    setTransition(first!, 'push', 900)
    expect(first!.custom).toEqual(['transition'])
    expect(second!.custom).toBeUndefined()
    transitionToAll(doc, first!)
    expect(second!.custom).toEqual(['transition'])
    // through the AI
    const fresh = createDocument({ width: 1000, height: 800 })
    const out = applyDesignOps(fresh, [{ op: 'setTransition', page: 0, effect: 'wipe' }])
    if ('failure' in out) throw new Error(out.failure.error)
    expect(out.doc.pages[0]!.custom).toEqual(['transition'])
  })

  it('a page background set by hand is custom', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    doc.pages.push(
      { id: 'p2', background: '#ffffff', elements: [] },
      {
        id: 'p3',
        background: '#ffffff',
        elements: [],
      },
    )
    editor.loadDoc(doc)
    const page = (i: number) => editor.doc.pages[i]!
    editor.setPageBackground('#123456', { transient: true })
    expect(page(0).custom).toEqual(['background'])
    editor.setPageIndex(1)
    editor.setPageBackgroundImage({ src: 'data:image/png;base64,AAAA', mode: 'stretch' })
    expect(page(1).custom).toEqual(['background'])
    expect(page(2).custom).toBeUndefined()
    // Apply to All makes every page's background the user's own
    editor.applyBackgroundToAll()
    expect(page(2).custom).toEqual(['background'])
    // Reset gives the page back to the template and the style
    editor.resetPageBackground()
    expect(page(1).custom).toBeUndefined()
    // through the AI
    const fresh = createDocument({ width: 1000, height: 800 })
    fresh.pages.push({ id: 'p2', background: '#ffffff', elements: [] })
    const out = applyDesignOps(fresh, [
      { op: 'setFill', page: 0, fill: '#ff0000' },
      { op: 'setBackground', page: 1, fill: '#00ff00' },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    expect(out.doc.pages.map((p) => p.custom)).toEqual([['background'], ['background']])
  })
})
