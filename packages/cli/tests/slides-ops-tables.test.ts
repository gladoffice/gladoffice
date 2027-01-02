// SPDX-License-Identifier: Apache-2.0
// The slides table ops through `slides apply`, read back from the saved deck
// (docs/testing/coverage/ai-design.json, slides-op.*). Slide 3 of the business deck holds a
// 3x3 table (Region | Q3 | YoY).
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  openPptx,
  savePptx,
  setCustomShows,
  type ChartElement,
  type TableElement,
} from '@gladoffice/pptx-engine'
import { run } from './helpers'
import { applyOk, applyOps, businessDeck, model, named, part, readDeck } from './slides-ops-helpers'

const T = 60_000
const target = { slide: 3, el: 'e_3' }
async function table(file: string): Promise<TableElement> {
  return named((await model(file)).slides[3]!.elements, 'Table 2') as TableElement
}
const cellText = (t: TableElement, r: number, c: number) =>
  t.rows[r]![c]!.text?.paragraphs.map((p) => p.runs.map((x) => x.text).join('')).join('\n') ?? ''

describe('slides table ops', () => {
  it(
    'setTableCell replaces one cell and keeps the cell formatting of plain runs',
    async () => {
      const { file } = businessDeck()
      const before = await table(file)
      const size = before.rows[1]![1]!.text!.paragraphs[0]!.runs[0]!.fontSize
      await applyOk(file, [
        {
          op: 'setTableCell',
          target,
          row: 1,
          col: 1,
          paragraphs: [{ runs: [{ text: '$13.0M' }] }],
        },
        {
          op: 'setTableCell',
          target,
          row: 0,
          col: 0,
          paragraphs: [{ runs: [{ text: 'Area', bold: true, color: '#C00000' }], align: 'center' }],
        },
      ])
      const t = await table(file)
      expect(cellText(t, 1, 1)).toBe('$13.0M')
      expect(t.rows[1]![1]!.text!.paragraphs[0]!.runs[0]!.fontSize).toBe(size)
      expect(cellText(t, 0, 0)).toBe('Area')
      expect(t.rows[0]![0]!.text!.paragraphs[0]).toMatchObject({ align: 'center' })
      expect(t.rows[0]![0]!.text!.paragraphs[0]!.runs[0]).toMatchObject({
        bold: true,
        color: '#C00000',
      })
      expect(cellText(t, 2, 0)).toBe('EMEA')
      const outside = await applyOps(file, [
        { op: 'setTableCell', target, row: 9, col: 0, paragraphs: [{ runs: [{ text: 'x' }] }] },
      ])
      expect(outside.code).not.toBe(0)
    },
    T,
  )

  it(
    'tableStructure inserts and deletes rows and columns',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        { op: 'tableStructure', target, kind: 'insert-row', index: 1 },
        { op: 'tableStructure', target, kind: 'insert-col', index: 0, before: true },
      ])
      let t = await table(file)
      expect(t.rows).toHaveLength(4)
      expect(t.colWidths).toHaveLength(4)
      expect(cellText(t, 0, 1)).toBe('Region')
      expect(cellText(t, 1, 1)).toBe('NA')
      expect(cellText(t, 2, 1)).toBe('')
      expect(cellText(t, 3, 1)).toBe('EMEA')
      await applyOk(file, [
        { op: 'tableStructure', target, kind: 'delete-row', index: 0 },
        { op: 'tableStructure', target, kind: 'delete-col', index: 0 },
      ])
      t = await table(file)
      expect(t.rows).toHaveLength(3)
      expect(t.colWidths).toHaveLength(3)
      expect(cellText(t, 0, 0)).toBe('NA')
    },
    T,
  )

  it(
    'tableMerge merges right and down and splits again',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [{ op: 'tableMerge', target, kind: 'merge-right', row: 0, col: 1 }])
      let t = await table(file)
      expect(t.rows[0]![1]!.gridSpan).toBe(2)
      expect(t.rows[0]![2]!.merged).toBe(true)
      await applyOk(file, [{ op: 'tableMerge', target, kind: 'merge-down', row: 1, col: 0 }])
      t = await table(file)
      expect(t.rows[1]![0]!.rowSpan).toBe(2)
      expect(t.rows[2]![0]!.merged).toBe(true)
      expect(await part(file, 'ppt/slides/slide4.xml')).toMatch(/gridSpan="2"[\s\S]*rowSpan="2"/)
      await applyOk(file, [
        { op: 'tableMerge', target, kind: 'split', row: 0, col: 1 },
        // a block of two rows that loses one is a plain cell again
        { op: 'tableStructure', target, kind: 'delete-row', index: 2 },
      ])
      t = await table(file)
      for (const row of t.rows)
        for (const cell of row) {
          expect(cell.gridSpan ?? 1).toBe(1)
          expect(cell.rowSpan ?? 1).toBe(1)
          expect(cell.merged ?? false).toBe(false)
        }
    },
    T,
  )

  it(
    'setTableColWidth and setTableRowHeight resize one column and one row',
    async () => {
      const { file } = businessDeck()
      const before = await table(file)
      await applyOk(file, [
        { op: 'setTableColWidth', target, col: 0, wEmu: 2743200 },
        { op: 'setTableRowHeight', target, row: 0, hEmu: 914400 },
      ])
      const t = await table(file)
      expect(t.colWidths[0]).toBe(2743200)
      expect(t.colWidths.slice(1)).toEqual(before.colWidths.slice(1))
      expect(t.rowHeights[0]).toBe(914400)
      expect(t.rowHeights.slice(1)).toEqual(before.rowHeights.slice(1))
    },
    T,
  )

  it(
    'setTableCellAnchor sets the vertical alignment of one cell',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [
        { op: 'setTableCellAnchor', target, row: 0, col: 1, anchor: 'middle' },
        { op: 'setTableCellAnchor', target, row: 2, col: 2, anchor: 'bottom' },
      ])
      const xml = await part(file, 'ppt/slides/slide4.xml')
      const cells = [...xml.matchAll(/<a:tc\b[\s\S]*?<\/a:tc>/g)].map((m) => m[0])
      expect(cells).toHaveLength(9)
      expect(cells[1]).toMatch(/<a:tcPr[^>]*\banchor="ctr"/)
      expect(cells[8]).toMatch(/<a:tcPr[^>]*\banchor="b"/)
      expect(cells[0]).not.toMatch(/<a:tcPr[^>]*\banchor=/)
    },
    T,
  )
})

// docs/spec/agent-editors.md, Slides charts and tables for outside agents
describe('slides chart ops: legend, labels, text and durable ids', () => {
  const chartOf = async (file: string) =>
    (await model(file)).slides[4]!.elements.find((e) => e.type === 'chart') as ChartElement
  const addChart = {
    op: 'addChart',
    target: { slide: 4 },
    kind: 'bar',
    categories: ['Q1', 'Q2', 'Q3'],
    series: [{ name: 'Installs', values: [40, 85, 150] }],
    offset: { x: '80px', y: '160px', cx: '720px', cy: '400px' },
    legend: 'none',
    dataLabels: true,
    fontSize: 18,
    color: '#16302B',
  }

  it(
    'addChart sets legend, data labels and font size',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [addChart])
      const c = await chartOf(file)
      expect(c.chart.legendPos ?? null).toBeNull()
      expect(c.chart.dataLabels || c.chart.series[0]!.dataLabels).toBeTruthy()
      expect(c.chart.defaultTextPt).toBe(18)
      expect(c.chart.defaultTextColor?.toUpperCase()).toBe('#16302B')
      const bad = await applyOps(file, [{ ...addChart, fontSize: 200 }])
      expect(bad.code).not.toBe(0)
      expect(bad.stdout).toContain('pt')
      const legend = await applyOps(file, [{ ...addChart, legend: 'b' }])
      expect(legend.stdout).toContain('none, bottom, top, right, left')
    },
    T,
  )

  it(
    'addChart kind bar draws horizontal bars and column vertical ones',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [addChart])
      expect((await chartOf(file)).chart).toMatchObject({ kind: 'bar', barDir: 'bar' })
      const columns = businessDeck().file
      await applyOk(columns, [{ ...addChart, kind: 'column' }])
      expect((await chartOf(columns)).chart).toMatchObject({ kind: 'bar', barDir: 'col' })
      const upright = businessDeck().file
      await applyOk(upright, [{ ...addChart, barDir: 'col' }])
      expect((await chartOf(upright)).chart.barDir).toBe('col')
    },
    T,
  )

  it(
    'slides read --full gives chart data',
    async () => {
      const { file } = businessDeck()
      await applyOk(file, [addChart])
      const chart = (await readDeck(file)).pages[4].elements.find(
        (e: { type: string }) => e.type === 'chart',
      )
      expect(chart.chart).toEqual({
        kind: 'bar',
        barDir: 'bar',
        categories: ['Q1', 'Q2', 'Q3'],
        series: [{ name: 'Installs', values: [40, 85, 150] }],
      })
      const brief = await run(['slides', 'read', file, '--json'])
      const short = brief
        .json()
        .detail.pages[4].elements.find((e: { type: string }) => e.type === 'chart')
      expect(short.chart).toBeUndefined()
    },
    T,
  )

  it(
    'created returns the durable id slides read shows',
    async () => {
      const { file } = businessDeck()
      const detail = await applyOk(file, [addChart])
      const created = detail.records[0].created[0] as string
      expect(created).toMatch(/^e_/)
      const ids = (await readDeck(file)).pages[4].elements.map((e: { id: string }) => e.id)
      expect(ids).toContain(created)
    },
    T,
  )

  it(
    'setChart takes the documented patch and keeps the font size',
    async () => {
      const { file } = businessDeck()
      const id = (await applyOk(file, [addChart])).records[0].created[0]
      await applyOk(file, [
        {
          op: 'setChart',
          target: { slide: 4, el: id },
          patch: {
            categories: ['Q1', 'Q2', 'Q3', 'Q4'],
            series: [{ name: 'Installs', values: [40, 85, 150, 260] }],
            legend: 'bottom',
            dataLabels: false,
          },
        },
      ])
      const c = await chartOf(file)
      expect(c.chart.categories).toEqual(['Q1', 'Q2', 'Q3', 'Q4'])
      expect(c.chart.legendPos).toBe('b')
      expect(c.chart.defaultTextPt).toBe(18)
      expect(c.chart.defaultTextColor?.toUpperCase()).toBe('#16302B')
    },
    T,
  )

  it(
    'setChart refuses a patch field it does not know',
    async () => {
      const { file } = businessDeck()
      const id = (await applyOk(file, [addChart])).records[0].created[0]
      const r = await applyOps(file, [
        { op: 'setChart', target: { slide: 4, el: id }, patch: { legendPos: 'b' } },
      ])
      expect(r.code).not.toBe(0)
      expect(r.json.message).toContain('unknown field "legendPos"')
      expect(r.stdout).toContain('legend')
      expect(r.stdout).not.toContain('edit_chart')
      const short = await applyOps(file, [
        {
          op: 'setChart',
          target: { slide: 4, el: id },
          patch: { categories: ['A', 'B'], series: [{ name: 'x', values: [1] }] },
        },
      ])
      expect(short.stdout).toContain('1 values for 2 categories')
    },
    T,
  )

  it(
    "slides read lists a diagram's items as editSmartArtNode names them",
    async () => {
      const { file } = businessDeck()
      const items = [{ text: 'Plan', children: [{ text: 'Scope' }, { text: 'Cost' }] }, 'Build']
      await applyOk(file, [
        {
          op: 'addSmartArt',
          target: { slide: 4 },
          layout: 'process',
          real: true,
          items,
          offset: { x: 0, y: 0, cx: 4572000, cy: 2286000 },
        },
      ])
      const read = async () =>
        (await readDeck(file)).pages[4].elements.find((e: { diagram?: object }) => e.diagram)
      const { id: el, diagram } = await read()
      expect(diagram).toEqual({
        edit: 'all',
        items: [
          {
            node: [0],
            id: expect.any(String),
            text: 'Plan',
            children: [
              { node: [0, 0], id: expect.any(String), text: 'Scope' },
              { node: [0, 1], id: expect.any(String), text: 'Cost' },
            ],
          },
          { node: [1], id: expect.any(String), text: 'Build' },
        ],
      })
      const [plan, build] = diagram.items
      const setText = { op: 'editSmartArtNode', target: { slide: 4, el }, action: 'setText' }
      await applyOk(file, [
        { ...setText, id: build.id, text: 'Make' },
        { ...setText, node: plan.children[1].node, text: 'Price' },
      ])
      const after = (await read()).diagram.items
      expect([after[1].text, after[0].children[1].text]).toEqual(['Make', 'Price'])
    },
    T,
  )

  it(
    'slides read gives the links of the words of a text',
    async () => {
      const { file } = businessDeck()
      const el = (await readDeck(file)).pages[0].elements[0].id
      const link = { kind: 'url', url: 'https://example.com/guide' }
      const runs = [
        { text: 'Read ' },
        { text: 'the ', link },
        { text: 'guide', bold: true, link },
        { text: ' or go to ' },
        { text: 'the table', link: { kind: 'slide', slideIndex: 3 } },
      ]
      await applyOk(file, [
        { op: 'setText', target: { slide: 0, el }, paragraphs: [{ runs }, { runs: [runs[1]] }] },
      ])
      const read = (await readDeck(file)).pages[0].elements[0]
      expect(read).not.toHaveProperty('link')
      expect(read.textLinks).toEqual([
        { text: 'the guide', link },
        { text: 'the table', link: { kind: 'slide', slideIndex: 3 } },
        { text: 'the ', link },
      ])
    },
    T,
  )

  it(
    'slides read lists the custom shows an action links to',
    async () => {
      const { file } = businessDeck()
      expect(await readDeck(file)).not.toHaveProperty('customShows')
      const opened = await openPptx(readFileSync(file))
      setCustomShows(opened, [{ id: 7, name: 'Short', slideIndexes: [0, 4] }])
      writeFileSync(file, await savePptx(opened))
      const { customShows, pages } = await readDeck(file)
      expect(customShows).toEqual([{ id: 7, name: 'Short', slideIndexes: [0, 4] }])
      await applyOk(file, [
        {
          op: 'setAction',
          target: { slide: 0, el: pages[0].elements[0].id },
          click: { link: { kind: 'customshow', id: customShows[0].id } },
        },
      ])
    },
    T,
  )
})
