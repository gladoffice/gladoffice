// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, CSV and TSV Save: notes, conditional formatting, validation
// and filters trigger the warning, read from the live model of an opened workbook.
import { afterEach, describe, expect, it } from 'vitest'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import '@univerjs/sheets-conditional-formatting/facade'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation'
import '@univerjs/sheets-data-validation/facade'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { liveDelimitedSaveWouldLose } from '../src/renderer/delimited-save'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))

/** An opened one-sheet workbook of plain values, with the feature plugins the App loads. */
async function plainBook() {
  const f = ribbonOpsFixture(true, (univer) => {
    univer.registerPlugin(UniverSheetsFilterPlugin)
    univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
    univer.registerPlugin(UniverDataValidationPlugin)
    univer.registerPlugin(UniverSheetsDataValidationPlugin)
    univer.registerPlugin(UniverSheetsNotePlugin)
  })
  const api = FUniver.newAPI(f.runtime.univer)
  f.runtime.univerAPI.newDataValidation = api.newDataValidation.bind(api)
  fixtures.push(f)
  // an opened file always carries its style table; the shared fixture leaves it out
  Object.assign(f.state.file, { styles: [] })
  await settle()
  expect(await f.runOps([{ op: 'delete_sheet', sheetId: 'total' }])).toBeTruthy()
  await settle()
  return f
}

const features: [string, WorkbookOperation][] = [
  ['a note', { op: 'set_note', sheetId: 'data', address: 'A1', text: 'check' }],
  [
    'conditional formatting',
    {
      op: 'add_conditional_format',
      sheetId: 'data',
      range: 'A1:A3',
      rule: { kind: 'number', operator: 'greaterThan', value: 1, format: { bold: true } },
    },
  ],
  [
    'a validation rule',
    {
      op: 'set_data_validation',
      sheetId: 'data',
      range: 'A1:A3',
      validation: { kind: 'list', values: ['2', '3'] },
    },
  ],
  ['a filter', { op: 'set_filter', sheetId: 'data', range: 'A1:A3' }],
]

describe('delimited save loss check on the live workbook', () => {
  it('a single sheet of plain values saves as CSV without a warning', async () => {
    const f = await plainBook()
    expect(liveDelimitedSaveWouldLose(f.workbook, f.state)).toBe(false)
  })

  it('a format the CSV opened with needs no warning, one set since does', async () => {
    const f = await plainBook()
    const pattern = '"£"#,##0.00'
    Object.assign(f.state.file, { styles: [{}, { numberFormat: pattern }], textDelimiter: ',' })
    const cell = f.workbook.getActiveSheet().getRange('A1')
    cell.setValue({ v: 5.5, s: { n: { pattern } } })
    expect(liveDelimitedSaveWouldLose(f.workbook, f.state)).toBe(false)
    // a workbook saved as CSV loses its formats
    Object.assign(f.state.file, { textDelimiter: undefined })
    expect(liveDelimitedSaveWouldLose(f.workbook, f.state)).toBe(true)
    Object.assign(f.state.file, { textDelimiter: ',' })
    cell.setValue({ v: 5.5, s: { n: { pattern: '0.0000' } } })
    expect(liveDelimitedSaveWouldLose(f.workbook, f.state)).toBe(true)
  })

  it.each(features)('%s added to a plain sheet needs a delimited warning', async (_, op) => {
    const f = await plainBook()
    expect(liveDelimitedSaveWouldLose(f.workbook, f.state)).toBe(false)
    expect(await f.runOps([op])).toBeTruthy()
    await settle()
    expect(liveDelimitedSaveWouldLose(f.workbook, f.state)).toBe(true)
  })
})
