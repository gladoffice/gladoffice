// SPDX-License-Identifier: Apache-2.0
// Tables (docs/spec/editors.md, Tables): the grid, its cells and its edits.
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import type { TableElement } from '../types'
import { createDocument } from './factory'
import {
  applyTableStyle,
  cellBoxes,
  cellText,
  createTable,
  deleteColumn,
  deleteRow,
  insertColumn,
  insertColumnBeside,
  mergeWithRight,
  insertRow,
  mergeCells,
  resizeColumn,
  resizeRow,
  scaleTable,
  setCellText,
  splitCell,
} from './table'

const texts = (t: TableElement) => t.rows.map((r) => r.cells.map((c) => c.text))

describe('table rows and columns insert, delete, merge and split', () => {
  it('a new row or column looks like the one beside it, not like the header', () => {
    const t = createTable({ rows: 3, cols: 2 })
    t.firstRow = true
    const border = { color: '#123456', width: 2 }
    const cell = (text: string, fill: string, more = {}) => ({
      text,
      fill,
      borders: { top: border },
      paragraphs: [
        { align: 'center' as const, runs: [{ text, color: '#fff', href: 'https://a.example' }] },
      ],
      ...more,
    })
    t.rows[0]!.cells = [cell('Head', '#000'), cell('Er', '#000')]
    t.rows[1]!.cells = [cell('Wide', '#eee', { colSpan: 2 }), { text: '', merged: true }]
    t.rows[2]!.cells = [cell('A', '#ddd', { verticalAlign: 'middle' }), { text: 'B' }]
    insertRow(t, 0, 'below')
    const like = (fill: string) => ({
      text: '',
      fill,
      borders: { top: border },
      paragraphs: [{ align: 'center', runs: [{ text: '', color: '#fff' }] }],
    })
    expect(t.rows[1]!.cells).toEqual([like('#eee'), like('#eee')])
    insertRow(t, 3, 'below')
    expect(t.rows[4]!.cells).toEqual([{ ...like('#ddd'), verticalAlign: 'middle' }, { text: '' }])
    insertColumn(t, 0, 'before')
    expect(t.rows.map((r) => r.cells[0]!.fill)).toEqual(['#000', '#eee', '#eee', '#ddd', '#ddd'])
    // a copy: changing one leaves the other
    t.rows[4]!.cells[0]!.borders!.top!.width = 5
    expect(border.width).toBe(2)
  })

  it('a new table is an even grid that fills its box', () => {
    const t = createTable({ rows: 2, cols: 3, x: 10, y: 20, width: 600, height: 120 })
    expect(t).toMatchObject({ type: 'table', x: 10, y: 20, width: 600, height: 120 })
    expect(t.columns).toEqual([200, 200, 200])
    expect(t.rows.map((r) => r.height)).toEqual([60, 60])
    expect(texts(t)).toEqual([
      ['', '', ''],
      ['', '', ''],
    ])
  })

  it('cells lie on the grid and spans cover their neighbours', () => {
    const t = createTable({ rows: 2, cols: 3, width: 300, height: 100 })
    mergeCells(t, 0, 0, 'right')
    const boxes = cellBoxes(t)
    expect(boxes.map((b) => [b.row, b.col, b.x, b.y, b.w, b.h])).toEqual([
      [0, 0, 0, 0, 200, 50],
      [0, 2, 200, 0, 100, 50],
      [1, 0, 0, 50, 100, 50],
      [1, 1, 100, 50, 100, 50],
      [1, 2, 200, 50, 100, 50],
    ])
    expect(t.rows[0]!.cells[1]!.merged).toBe(true)
  })

  it('rows and columns insert and delete, keeping the box their sum', () => {
    const t = createTable({ rows: 2, cols: 2, width: 200, height: 100 })
    t.rows[0]!.cells[0]!.text = 'a'
    t.rows[1]!.cells[1]!.text = 'd'
    insertRow(t, 0, 'below')
    insertColumn(t, 0, 'after')
    expect(texts(t)).toEqual([
      ['a', '', ''],
      ['', '', ''],
      ['', '', 'd'],
    ])
    expect(t.height).toBe(150)
    expect(t.width).toBe(300)
    deleteRow(t, 1)
    deleteColumn(t, 1)
    expect(texts(t)).toEqual([
      ['a', ''],
      ['', 'd'],
    ])
    expect([t.width, t.height]).toEqual([200, 100])
  })

  it('in a right-to-left table left and right are the sides seen on the page', () => {
    const t = createTable({ rows: 1, cols: 2, width: 200, height: 50 })
    t.rtl = true
    t.rows[0]!.cells = [{ text: 'first' }, { text: 'second' }]
    // the first column stands at the right
    insertColumnBeside(t, 0, 0, 'left')
    expect(texts(t)).toEqual([['first', '', 'second']])
    insertColumnBeside(t, 0, 0, 'right')
    expect(texts(t)).toEqual([['', 'first', '', 'second']])
    // an op counts columns, whatever the side
    insertColumn(t, 3, 'after')
    expect(texts(t)).toEqual([['', 'first', '', 'second', '']])
    expect(mergeWithRight(t, 0, 0)).toBe(false)
    expect(mergeWithRight(t, 0, 3)).toBe(true)
    expect(t.rows[0]!.cells[2]!).toMatchObject({ colSpan: 2, text: 'second' })
  })

  it('a merged cell of a right-to-left table goes on merging to the right', () => {
    const t = createTable({ rows: 2, cols: 3, width: 300, height: 100 })
    t.rtl = true
    t.rows[0]!.cells = [{ text: 'a' }, { text: 'b' }, { text: 'c' }]
    expect(mergeWithRight(t, 0, 2)).toBe(true)
    expect(mergeWithRight(t, 0, 2)).toBe(true)
    expect(t.rows[0]!.cells[0]).toMatchObject({ colSpan: 3, text: 'a\nb\nc' })
    expect(mergeWithRight(t, 0, 0)).toBe(false)
  })

  it('a column beside a merged cell leaves it whole, on either side and in either direction', () => {
    for (const rtl of [false, true])
      for (const side of ['left', 'right'] as const) {
        const t = createTable({ rows: 2, cols: 2, width: 200, height: 100 })
        if (rtl) t.rtl = true
        t.rows[0]!.cells[0]!.text = 'heading'
        mergeCells(t, 0, 0, 'right')
        insertColumnBeside(t, 0, 0, side)
        const at = side === (rtl ? 'right' : 'left') ? 1 : 0
        expect(t.rows[0]!.cells[at]).toMatchObject({ colSpan: 2, text: 'heading' })
      }
  })

  it('merging keeps the texts and splitting gives the cells back', () => {
    const t = createTable({ rows: 2, cols: 2, width: 200, height: 100 })
    t.rows[0]!.cells[0]!.text = 'top'
    t.rows[1]!.cells[0]!.text = 'bottom'
    mergeCells(t, 0, 0, 'down')
    expect(t.rows[0]!.cells[0]).toMatchObject({ rowSpan: 2, text: 'top\nbottom' })
    expect(t.rows[1]!.cells[0]).toMatchObject({ merged: true, text: '' })
    splitCell(t, 0, 0)
    expect(t.rows[0]!.cells[0]!.rowSpan).toBeUndefined()
    expect(t.rows[1]!.cells[0]!.merged).toBeUndefined()
  })

  it('a merged row or column is not deleted from under its span', () => {
    const t = createTable({ rows: 3, cols: 2, width: 200, height: 150 })
    mergeCells(t, 0, 0, 'down')
    // deleting a row the span covers shrinks the span
    deleteRow(t, 1)
    expect(t.rows).toHaveLength(2)
    expect(t.rows[0]!.cells[0]!.rowSpan).toBeUndefined()
  })

  it('scaling the box scales columns and rows', () => {
    const t = createTable({ rows: 2, cols: 2, width: 200, height: 100 })
    t.columns = [150, 50]
    scaleTable(t, 400, 300)
    expect(t.columns).toEqual([300, 100])
    expect(t.rows.map((r) => r.height)).toEqual([150, 150])
    expect([t.width, t.height]).toEqual([400, 300])
  })

  it('dragging a column border moves width between its columns; a row border grows the table', () => {
    const t = createTable({ rows: 2, cols: 3, width: 300, height: 100 })
    const start = structuredClone(t)
    resizeColumn(t, start, 0, 40)
    expect(t.columns).toEqual([140, 60, 100])
    expect(t.width).toBe(300)
    // never thinner than the minimum
    resizeColumn(t, start, 0, 500)
    expect(t.columns).toEqual([192, 8, 100])
    resizeRow(t, start, 0, 30)
    expect(t.rows.map((r) => r.height)).toEqual([80, 50])
    expect(t.height).toBe(130)
    resizeRow(t, start, 0, -500)
    expect(t.rows[0]!.height).toBe(8)
  })

  it('a cell reads as a text box in the table style with the padding inside', () => {
    const t = createTable({
      rows: 1,
      cols: 2,
      width: 200,
      height: 60,
      fontSize: 30,
      color: '#123456',
    })
    t.padding = 8
    t.rows[0]!.cells[1]!.text = 'Hi'
    t.rows[0]!.cells[1]!.verticalAlign = 'middle'
    const [, box] = cellBoxes(t)
    expect(cellText(t, box!)).toMatchObject({
      type: 'text',
      text: 'Hi',
      fontSize: 30,
      color: '#123456',
      x: 108,
      y: 8,
      width: 84,
      height: 44,
      autoHeight: false,
      verticalAlign: 'middle',
    })
  })
})

describe('table styles colour the header and bands under the cells own fills', () => {
  it('header, bands and the cell fill on top', () => {
    const t = createTable({ rows: 4, cols: 2, width: 200, height: 200 })
    t.rows[3]!.cells[1]!.fill = '#00ff00'
    applyTableStyle(t, 'banded-blue')
    expect(t.look).toEqual({ style: 'banded-blue', header: true, banded: true })
    expect([t.borderColor, t.borderWidth]).toEqual(['#ffffff', 2])
    const fills = () => cellBoxes(t).map((b) => b.fill ?? null)
    expect(fills()).toEqual([
      '#4472c4',
      '#4472c4',
      '#d9e2f3',
      '#d9e2f3',
      null,
      null,
      '#d9e2f3',
      '#00ff00',
    ])
    // the header's text is white and bold; body text keeps the table's
    expect(cellText(t, cellBoxes(t)[0]!)).toMatchObject({ color: '#ffffff', fontWeight: 700 })
    expect(cellText(t, cellBoxes(t)[2]!)).toMatchObject({ color: t.color, fontWeight: 400 })
    // without a header row, banding starts at the first row
    t.look!.header = false
    expect(fills().slice(0, 4)).toEqual(['#d9e2f3', '#d9e2f3', null, null])
    t.look!.banded = false
    expect(fills()).toEqual([null, null, null, null, null, null, null, '#00ff00'])
  })

  it('editing a header cell keeps no style the header already gives', () => {
    const t = createTable({ rows: 2, cols: 1, width: 100, height: 100 })
    applyTableStyle(t, 'dark-blue-header')
    const text = cellText(t, cellBoxes(t)[0]!)
    text.text = 'Name'
    setCellText(t, 0, 0, text)
    expect(t.rows[0]!.cells[0]).toEqual({ text: 'Name' })
  })

  it('a right-to-left table puts the first column on the right', () => {
    const t = createTable({ rows: 1, cols: 3, width: 300, height: 50 })
    t.columns = [50, 100, 150]
    t.rtl = true
    expect(cellBoxes(t).map((b) => [b.col, b.x, b.w])).toEqual([
      [0, 250, 50],
      [1, 150, 100],
      [2, 0, 150],
    ])
  })
})

describe('gladoffice keeps tables and drops malformed cells', () => {
  it('round-trips and repairs', () => {
    const doc = createDocument({ name: 't', width: 800, height: 600 })
    const t = createTable({ rows: 2, cols: 2, width: 200, height: 100 })
    t.rows[0]!.cells[0]!.text = 'Hello'
    t.rows[0]!.cells[0]!.fill = '#ffeeaa'
    t.rows[0]!.cells[0]!.borders = { bottom: { color: '#000000', width: 2 } }
    doc.pages[0].elements.push(t)
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements[0] as TableElement
    expect(back).toEqual(t)
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].elements[0].rows[0].cells[1] = { text: 5, fill: 'url(javascript:x)' }
    raw.pages[0].elements[0].rows[1].cells.pop()
    const fixed = parseGladOfficeFile(JSON.stringify(raw)).pages[0].elements[0] as TableElement
    expect(fixed.rows[0]!.cells[1]).toEqual({ text: '' })
    expect(fixed.rows[1]!.cells).toHaveLength(2)
  })

  it('editing a cell keeps its runs, measured against the table style', () => {
    const t = createTable({ rows: 1, cols: 1, width: 200, height: 60 })
    const [box] = cellBoxes(t)
    const text = cellText(t, box!)
    // bolding all of a box's text moves the bold into the box's base style
    text.text = 'Total'
    text.fontWeight = 700
    text.paragraphs = [{ runs: [{ text: 'To' }, { text: 'tal', color: '#ff0000' }] }]
    setCellText(t, 0, 0, text)
    expect(t.rows[0]!.cells[0]).toEqual({
      text: 'Total',
      paragraphs: [
        {
          runs: [
            { text: 'To', fontWeight: 700 },
            { text: 'tal', fontWeight: 700, color: '#ff0000' },
          ],
        },
      ],
    })
    // plain text in the table style keeps no runs
    const plain = cellText(t, cellBoxes(t)[0]!)
    plain.text = 'Sum'
    delete plain.paragraphs
    plain.fontWeight = 400
    setCellText(t, 0, 0, plain)
    expect(t.rows[0]!.cells[0]).toEqual({ text: 'Sum' })
  })

  it('a cell set back to top vertical alignment loses its old one', () => {
    const t = createTable({ rows: 1, cols: 1 })
    t.rows[0]!.cells[0]!.verticalAlign = 'bottom'
    const text = cellText(t, cellBoxes(t)[0]!)
    text.verticalAlign = 'top'
    setCellText(t, 0, 0, text)
    expect(t.rows[0]!.cells[0]!.verticalAlign).toBeUndefined()
  })
})
