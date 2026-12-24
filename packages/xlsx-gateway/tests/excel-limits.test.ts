// SPDX-License-Identifier: Apache-2.0
// Excel's own limits (docs/spec/editors/spreadsheet.md, Limits).
import { describe, expect, it } from 'vitest'
import { workbookOperationSchema } from '../src/domain/workbook-dsl'
import { applyCfRules } from '../src/gateway/xlsx-cf'
import { applyDefinedNamesState } from '../src/gateway/xlsx-defined-names'
import { validateSheetName } from '../src/gateway/xlsx-sheets'
import { dedupeSheetName, joinLongTexts } from '../src/glad/excel-limits'

describe('sheet names', () => {
  it('a name Excel takes stays, any other is corrected and numbered', () => {
    expect(dedupeSheetName('Data ', ['Sheet1'])).toBe('Data ')
    expect(dedupeSheetName('x'.repeat(40))).toBe('x'.repeat(31))
    expect(dedupeSheetName('x'.repeat(40), ['X'.repeat(31)])).toBe(`${'x'.repeat(27)} (2)`)
    expect(dedupeSheetName('HISTORY')).toBe('HISTORY (2)')
    expect(dedupeSheetName("'a/b'")).toBe('a_b')
    expect(dedupeSheetName(`${'x'.repeat(30)}😀`)).toBe('x'.repeat(30))
    expect(dedupeSheetName("''")).toBe('Sheet1')
  })

  it('the save and the ops refuse History with a sentence', () => {
    expect(() => validateSheetName('History')).toThrow(/Excel keeps the sheet name/)
    const add = (name: string) => workbookOperationSchema.safeParse({ op: 'add_sheet', name })
    expect(add('history').error!.issues[0]!.message).toMatch(/Excel keeps the sheet name/)
    expect(add('Histories').success).toBe(true)
  })
})

describe('quoted text in a formula', () => {
  const read = (formula: string) =>
    [...formula.matchAll(/"((?:""|[^"])*)"/g)].map(([, text]) => text!)

  it('is written in pieces of at most 255 characters that join to the same text', () => {
    expect(joinLongTexts(`"${'x'.repeat(255)}"`)).toBe(`"${'x'.repeat(255)}"`)
    const text = `${'x'.repeat(254)}""😀${'y'.repeat(400)}`
    const joined = joinLongTexts(`LEN("${text}")+LEN("a")`)
    expect(joined).toMatch(/^LEN\(\("x+""(?:"&"|"")/)
    const pieces = read(joined).slice(0, -1)
    expect(pieces.join('')).toBe(text)
    expect(pieces.every((piece) => piece.replaceAll('""', '"').length <= 255)).toBe(true)
    expect(pieces.every((piece) => !/[\ud800-\udbff]$/.test(piece))).toBe(true)
  })

  it('is written in pieces in a defined name and a conditional format too', () => {
    const formula = `="${'x'.repeat(300)}"`
    const pieces = `("${'x'.repeat(255)}"&amp;"${'x'.repeat(45)}")`
    const book = '<workbook><sheets/></workbook>'
    const names = [{ name: 'Long', formula }]
    expect(applyDefinedNamesState(book, { names, preserveNames: [] })).toContain(`>${pieces}<`)
    const ranges = [{ startRow: 0, endRow: 4, startColumn: 0, endColumn: 0 }]
    const rule = {
      type: 'highlightCell',
      subType: 'text',
      operator: 'beginsWith',
      value: 'x'.repeat(300),
      style: {},
    }
    const rules = [{ ranges, stopIfTrue: false, rule }]
    const sheet = applyCfRules('<worksheet><sheetData/></worksheet>', rules, { internDxf: () => 0 })
    expect(sheet).toContain(pieces)
  })

  it('stays whole in an array constant, which takes no &', () => {
    const constant = `SUM({"${'x'.repeat(300)}",1})`
    expect(joinLongTexts(constant)).toBe(constant)
  })
})

describe('ops', () => {
  const problem = (op: object) => workbookOperationSchema.safeParse(op).error?.issues[0]?.message
  it('a cell text, a formula and a header past the limit are refused with the limit', () => {
    const cell = (value: string) => ({ op: 'set_cell', sheetId: 's', address: 'A1', value })
    expect(problem(cell('x'.repeat(32_767)))).toBeUndefined()
    expect(problem(cell('x'.repeat(32_768)))).toMatch(/32,767/)
    expect(problem(cell(`=${'1'.repeat(8_192)}`))).toMatch(/8,192/)
    // in pieces of 255 it is longer
    expect(problem(cell(`="${'x'.repeat(8_000)}"`))).toBeUndefined()
    expect(problem(cell(`="${'x'.repeat(8_150)}"`))).toMatch(/8,192/)
    const range = { op: 'set_range', sheetId: 's', start: 'A1', values: [['x'.repeat(32_768)]] }
    expect(problem(range)).toMatch(/32,767/)
    const header = (right: number) => ({
      op: 'set_page_setup',
      sheetId: 's',
      header: { left: 'l'.repeat(120), right: 'r'.repeat(right) },
    })
    expect(problem(header(131))).toBeUndefined()
    expect(problem(header(132))).toMatch(/255/)
  })
})
