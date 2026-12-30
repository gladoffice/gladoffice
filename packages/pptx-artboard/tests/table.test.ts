// SPDX-License-Identifier: Apache-2.0
// Tables as PowerPoint tables (docs/spec/editors.md, Tables).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  applyTableStyle,
  createDocument,
  createTable,
  mergeCells,
  parseGladOfficeFile,
  serializeDoc,
  type TableElement,
} from '@gladoffice/artboard/model'
import { openPptx, type TableElement as PptxTable } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')

function sample(): TableElement {
  const t = createTable({ rows: 2, cols: 3, x: 100, y: 100, width: 900, height: 200, fontSize: 32 })
  t.rows[0]!.cells[0]!.text = 'Region'
  t.rows[0]!.cells[0]!.fill = '#1f4e79'
  t.rows[0]!.cells[0]!.paragraphs = [
    { runs: [{ text: 'Region', fontWeight: 700, color: '#ffffff' }] },
  ]
  t.rows[1]!.cells[0]!.text = 'North'
  t.rows[1]!.cells[2]!.text = '12%'
  t.rows[1]!.cells[2]!.verticalAlign = 'middle'
  t.rows[1]!.cells[2]!.borders = { bottom: { color: '#ff0000', width: 4 } }
  mergeCells(t, 0, 1, 'right')
  t.rows[0]!.cells[1]!.text = 'Results'
  return t
}

describe('pptx tables import and export as tables', () => {
  it('merging B1 through B3 keeps the bottom cell in the merge', async () => {
    const original = createDocument({ width: 1920, height: 1080, name: 'Tables' })
    original.pages[0]!.elements.push(
      createTable({ rows: 3, cols: 2, x: 100, y: 100, width: 400, height: 150 }),
    )
    const { bytes } = await exportPptx(original)
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    const table = doc.pages[0]!.elements[0] as TableElement
    mergeCells(table, 0, 1, 'down')
    mergeCells(table, 0, 1, 'down')
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    const slide = (await openPptx(saved.bytes)).deck.slides[0]!
    expect(slide.originalXml).toContain('rowSpan="3"')
    expect(slide.originalXml.match(/vMerge="1"/g)).toHaveLength(2)
    expect(slide.originalXml).not.toContain('hMerge=')
  })

  it('a table exports as a real table and comes back the same', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Tables' })
    const table = sample()
    doc.pages[0]!.elements.push(table)
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const pptx = (await openPptx(bytes)).deck.slides[0]!.elements[0] as PptxTable
    expect(pptx.type).toBe('table')
    expect(pptx.rows).toHaveLength(2)
    expect(pptx.rows[0]![1]!.gridSpan).toBe(2)

    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as TableElement
    expect(back.type).toBe('table')
    expect(back.columns.map(Math.round)).toEqual([300, 300, 300])
    expect(back.rows.map((r) => Math.round(r.height))).toEqual([100, 100])
    expect(back.rows.map((r) => r.cells.map((c) => c.text))).toEqual([
      ['Region', 'Results', ''],
      ['North', '', '12%'],
    ])
    expect(back.rows[0]!.cells[0]).toMatchObject({ fill: '#1f4e79' })
    expect(back.rows[0]!.cells[1]).toMatchObject({ colSpan: 2 })
    expect(back.rows[0]!.cells[2]!.merged).toBe(true)
    expect(back.rows[1]!.cells[2]).toMatchObject({ verticalAlign: 'middle' })
    expect(back.rows[1]!.cells[2]!.borders?.bottom).toMatchObject({ color: '#ff0000', width: 4 })
    // the header's white bold run survives
    const header = back.rows[0]!.cells[0]!
    const run = header.paragraphs?.[0]?.runs[0]
    expect({ ...back, ...run }).toMatchObject({ fontWeight: 700, color: '#ffffff' })
    expect(back.fontSize).toBe(32)
  })

  it('a styled right-to-left table saves its look as cell fills', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Styled' })
    const table = createTable({ rows: 3, cols: 2, x: 100, y: 100, width: 400, height: 150 })
    applyTableStyle(table, 'banded-blue')
    table.rtl = true
    table.rows[0]!.cells[0]!.text = 'Head'
    doc.pages[0]!.elements.push(table)
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as TableElement
    expect(back.rtl).toBe(true)
    expect(back.rows.map((r) => r.cells.map((c) => c.fill ?? null))).toEqual([
      ['#4472c4', '#4472c4'],
      ['#d9e2f3', '#d9e2f3'],
      [null, null],
    ])
    const head = back.rows[0]!.cells[0]!
    expect({ ...back, ...head.paragraphs?.[0]?.runs[0] }).toMatchObject({
      color: '#ffffff',
      fontWeight: 700,
    })
  })

  it('a deck table imports as a table', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')),
    )
    const { doc, report } = await importPptx(bytes)
    const table = doc.pages[3]!.elements.find((e) => e.type === 'table') as TableElement
    expect(table).toBeTruthy()
    expect(table.rows.length).toBeGreaterThan(1)
    expect(table.rows[0]!.cells.map((c) => c.text).join(' ')).toMatch(/Region/)
    expect(report.items.some((i) => i.code === 'table.as-group')).toBe(false)
  })
})

it('PowerPoint table keeps dashed borders, diagonal and gradient through save', async () => {
  const { doc } = await importPptx(
    new Uint8Array(readFileSync(resolve(repo, 'fixtures/slides/04-tables.pptx'))),
  )
  const table = (d: typeof doc) =>
    d.pages[2]!.elements.find((e) => e.type === 'table') as TableElement
  const check = (t: TableElement) => {
    // Office PDF, 144 dpi: grey dashes 8 px on / 6 px off; diagonal width 3 px.
    for (const side of ['top', 'right', 'bottom', 'left'] as const)
      expect(t.rows[1]!.cells[1]!.borders?.[side]).toMatchObject({
        color: '#b8c2cc',
        width: 2,
        strokeDash: { preset: 'dash', values: [4, 3] },
      })
    expect(t.rows[1]!.cells[2]!.borders?.tlToBr).toEqual({ color: '#1b2430', width: 3 })
    expect(t.rows[2]!.cells[2]!.fill).toEqual({
      type: 'linear',
      angle: 90,
      stops: [
        { offset: 0, color: '#fff3c4' },
        { offset: 1, color: '#e07a1f' },
      ],
    })
  }
  check(table(doc))
  check(table(parseGladOfficeFile(serializeDoc(doc))))
  check(table((await importPptx((await exportPptx(doc)).bytes)).doc))
})
