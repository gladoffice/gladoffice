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
  type TableElement,
} from '@gladoffice/artboard/model'
import { openPptx, type TableElement as PptxTable } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx } from '../src/index'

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
