// SPDX-License-Identifier: Apache-2.0
// A table as an infographic (docs/spec/editors/design-objects.md, A table as an infographic).
import { parseCsv } from '@gladoffice/platform/table-records'
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, TableElement } from '../types'
import { contrastRatio } from '../utils/color'
import { createDocument, createShape } from '../utils/factory'
import { createTable } from '../utils/table'
import { applyDesignOps } from './design-ops'
import { infographicsOf, type InfographicLayout } from './table-infographic'

function deck(csv: string, more: Partial<TableElement> = {}): ArtboardDocument {
  const rows = parseCsv(csv)
  const size = { rows: rows.length, cols: rows[0]!.length }
  const table = createTable({ ...size, x: 200, y: 300, width: 800, height: 240 })
  table.rows.forEach((r, i) => r.cells.forEach((c, k) => (c.text = rows[i]![k] ?? '')))
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.elements = [Object.assign(table, { id: 'tbl' }, more)]
  return doc
}

const made = (doc: ArtboardDocument) => infographicsOf(doc, doc.pages[0]!, 'tbl')
const layouts = (csv: string) => made(deck(csv)).map((i) => i.layout)
const element = (csv: string, layout: InfographicLayout) =>
  made(deck(csv)).find((i) => i.layout === layout)!.element

const all = (el: CanvasElement): CanvasElement[] =>
  el.type === 'group' ? [el, ...el.children.flatMap(all)] : [el]
const texts = (el: CanvasElement) => all(el).flatMap((e) => (e.type === 'text' ? [e.text] : []))
const charts = (el: CanvasElement) => all(el).flatMap((e) => (e.type === 'chart' ? [e.chart] : []))

const SALES = 'Region,Sales\nNorth,1200\nSouth,900\nEast,700'

describe('a table as an infographic', () => {
  it('numbers with labels suit a chart, figures and cards', () => {
    expect(layouts(SALES)).toEqual(['chart', 'figures', 'cards'])
    const [chart] = charts(element(SALES, 'chart'))
    expect(chart).toMatchObject({
      type: 'column',
      title: 'Sales',
      categories: ['North', 'South', 'East'],
      series: [{ values: [1200, 900, 700] }],
    })
  })

  it('columns of other units get a chart each, side by side', () => {
    const el = element('Region,Sales,Share\nNorth,1200,60%\nSouth,900,40%', 'chart')
    expect(charts(el).map((c) => c.title)).toEqual(['Sales', 'Share'])
    const [a, b] = (el as Extract<CanvasElement, { type: 'group' }>).children
    expect(a!.x + a!.width).toBeLessThan(b!.x)
    expect(b!.x + b!.width).toBeLessThanOrEqual(el.width + 1)
  })

  it('figures keep the text of their cells, with their column’s name above', () => {
    const csv = 'What,This year\nUsers,1.2M\nGrowth,+45 %\nCountries,12'
    expect(layouts(csv)[0]).not.toBe('chart')
    expect(texts(element(csv, 'figures'))).toEqual([
      'This year',
      ...['1.2M', 'Users', '+45 %', 'Growth', '12', 'Countries'],
    ])
  })

  it('one row of figures is labelled by the columns', () => {
    const csv = 'Team,Users,Countries\nEurope,"4,500",12'
    expect(layouts(csv)).toEqual(['figures'])
    expect(texts(element(csv, 'figures'))).toEqual([
      'Europe',
      ...['4,500', 'Users', '12', 'Countries'],
    ])
  })

  it('rows by date or time suit a timeline', () => {
    expect(layouts('Year,What\n2024,Founded\n2025,First shop\n2026,Abroad')).toEqual([
      'timeline',
      'cards',
    ])
    expect(layouts('09:00,Doors open\n10:30,First talk')).toEqual(['timeline', 'cards'])
  })

  it('a table of words has cards for all its rows, the first too', () => {
    const csv = 'Research,Talk to users\nBuild,Make the first version'
    expect(layouts(csv)).toEqual(['cards'])
    expect(texts(element(csv, 'cards'))).toEqual(csv.split(/[,\n]/))
  })

  it('a card names the columns of its lines when the first row is a header', () => {
    const doc = deck('Plan,For,Support\nFree,One person,Forum\nTeam,Offices,Mail', {
      look: { style: 'none', header: true, banded: false },
    })
    expect(texts(made(doc)[0]!.element)).toEqual([
      ...['Free', 'For: One person', 'Support: Forum'],
      ...['Team', 'For: Offices', 'Support: Mail'],
    ])
  })

  it('no layout leaves a cell out: a large table suits none', () => {
    const rows = Array.from({ length: 30 }, (_, i) => `Town ${i},${i * 10},Note ${i}`)
    expect(layouts(['Town,People,Note', ...rows].join('\n'))).toEqual([])
    // a column of words has no place in a chart
    expect(layouts('Town,People,Note\nA,10,old\nB,20,new')).not.toContain('chart')
  })

  it('takes a colour of the page that can be read there, and stays on the page', () => {
    const doc = deck(SALES, { x: 1500, y: 900, color: '#ffffff' })
    doc.pages[0]!.background = '#102030'
    doc.pages[0]!.elements.unshift(
      createShape({ x: 0, y: 0, width: 50, height: 50, fill: '#ffb000' }),
    )
    for (const { element: el, layout } of made(doc)) {
      expect(el.x + el.width, layout).toBeLessThanOrEqual(1920)
      expect(el.y + el.height, layout).toBeLessThanOrEqual(1080)
      if (layout !== 'chart') expect(JSON.stringify(el)).toContain('#ffb000')
    }
    const [chart] = charts(made(doc)[0]!.element)
    expect(chart!.series[0]!.color).toBe('#ffb000')
    expect(contrastRatio(chart!.color!, '#102030')).toBeGreaterThan(3)
  })

  it('a layout that would lose text is refused, naming those that suit', () => {
    const op = { op: 'tableToInfographic', id: 'tbl' }
    const refused = applyDesignOps(deck(SALES), [{ ...op, layout: 'timeline' }])
    expect(JSON.stringify(refused)).toContain('use chart, figures, cards')
    const done = applyDesignOps(deck(SALES), [{ ...op, layout: 'figures' }])
    expect('doc' in done && done.doc.pages[0]!.elements).toHaveLength(1)
    expect('doc' in done && done.doc.pages[0]!.elements[0]!.type).toBe('group')
  })
})
