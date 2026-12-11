// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import '@univerjs/sheets-numfmt/facade'
import { UniverSheetsFilterPlugin } from '@univerjs/sheets-filter'
import '@univerjs/sheets-filter/facade'
import { UniverSheetsTablePlugin } from '@univerjs/sheets-table'
import '@univerjs/sheets-table/facade'
import { UniverSheetsConditionalFormattingPlugin } from '@univerjs/preset-sheets-conditional-formatting'
import '@univerjs/sheets-conditional-formatting/facade'
import { UniverDataValidationPlugin } from '@univerjs/data-validation'
import { UniverSheetsDataValidationPlugin } from '@univerjs/sheets-data-validation'
import '@univerjs/sheets-data-validation/facade'
import { UniverSheetsNotePlugin } from '@univerjs/preset-sheets-note'
import { dvRuleSummary } from '@gladoffice/sheets-core/data-validation'
import { readFormats, readSheetFeatures } from '../src/renderer/ai/workbook-readers'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
afterEach(() => fixtures.splice(0).forEach((f) => f.dispose()))
function fixture() {
  const f = ribbonOpsFixture(true, (univer) => {
    univer.registerPlugin(UniverSheetsNumfmtPlugin)
    univer.registerPlugin(UniverSheetsFilterPlugin)
    univer.registerPlugin(UniverSheetsTablePlugin)
    univer.registerPlugin(UniverSheetsConditionalFormattingPlugin)
    univer.registerPlugin(UniverDataValidationPlugin)
    univer.registerPlugin(UniverSheetsDataValidationPlugin)
    univer.registerPlugin(UniverSheetsNotePlugin)
  })
  const api = FUniver.newAPI(f.runtime.univer)
  f.runtime.univerAPI.newDataValidation = api.newDataValidation.bind(api)
  fixtures.push(f)
  return f
}

it('read_formats reads explicit live styles and number formats on the requested sheet and omits plain cells', async () => {
  const f = fixture()
  expect(
    await f.runOps([
      {
        op: 'format_range',
        sheetId: 'total',
        range: 'B2',
        format: {
          bold: true,
          italic: true,
          underline: true,
          strikethrough: true,
          fontFamily: 'Arial',
          fontSize: 16,
          fontColor: '#123456',
          fillColor: '#FEDCBA',
          numberFormat: '0.00%',
          horizontalAlign: 'right',
          verticalAlign: 'top',
          wrapText: true,
        },
      },
    ]),
  ).toMatchObject({ ok: true })
  await settle()
  expect(f.workbook.getActiveSheet().getSheetId()).toBe('data')
  expect(readFormats(f.refs, ['A3', 'B2'], 'total')).toEqual({
    B2: {
      bold: true,
      italic: true,
      underline: true,
      strikethrough: true,
      fontFamily: 'Arial',
      fontSize: 16,
      fontColor: '#123456',
      fillColor: '#FEDCBA',
      numberFormat: '0.00%',
      horizontalAlign: 'right',
      verticalAlign: 'top',
      wrapText: true,
    },
  })
  expect(readFormats(f.refs, ['B2'])).toEqual({})
  await f.runtime.univerAPI.undo()
  await settle()
  expect(readFormats(f.refs, ['B2'], 'total')).toEqual({})
})

it('read_formats reads back a double underline and distributed alignment', async () => {
  const f = fixture()
  const format = (range: string, value: Record<string, unknown>) => ({
    op: 'format_range' as const,
    sheetId: 'total',
    range,
    format: value,
  })
  expect(
    await f.runOps([
      format('B2', { underlineStyle: 'double', horizontalAlign: 'justify' }),
      format('B3', {
        horizontalAlign: 'distributed',
        justifyLastLine: true,
        verticalAlign: 'distributed',
      }),
      format('B4', { underline: true, horizontalAlign: 'distributed' }),
    ]),
  ).toMatchObject({ ok: true })
  await settle()
  expect(readFormats(f.refs, ['B2', 'B3', 'B4'], 'total')).toEqual({
    B2: { underline: true, underlineStyle: 'double', horizontalAlign: 'justify' },
    B3: { horizontalAlign: 'distributed', justifyLastLine: true, verticalAlign: 'distributed' },
    B4: { underline: true, horizontalAlign: 'distributed' },
  })
})

it('read_sheet_features reports live filters protection rules with their messages notes names and freeze on the requested sheet', async () => {
  const f = fixture()
  f.sheet('total')
    .getRange('A1:C4')
    .setValues([
      ['Name', 'Region', 'Sales'],
      ['a', 'West', 10],
      ['b', 'East', 20],
      ['c', 'West', 30],
    ])
  expect(
    await f.runOps([
      { op: 'set_filter', sheetId: 'total', range: 'A1:C4' },
      { op: 'set_filter_criteria', sheetId: 'total', column: 'B', values: ['West'] },
      {
        op: 'add_conditional_format',
        sheetId: 'total',
        range: 'C2:C4',
        rule: { kind: 'number', operator: 'greaterThan', value: 15, format: { bold: true } },
      },
      {
        op: 'set_data_validation',
        sheetId: 'total',
        range: 'B2:B4',
        validation: {
          kind: 'list',
          values: ['West', 'East'],
          inputTitle: 'Region',
          inputMessage: 'Pick one',
          errorStyle: 'warning',
          errorTitle: 'Unknown',
          errorMessage: 'Not a region',
        },
      },
      { op: 'set_note', sheetId: 'total', address: 'C2', text: 'Provisional\nfigure' },
      { op: 'set_freeze', sheetId: 'total', rows: 1, columns: 1 },
      { op: 'add_defined_name', name: 'SalesData', ref: 'Total!$C$2:$C$4' },
      { op: 'protect_sheet', sheetId: 'total', protected: true },
    ]),
  ).toMatchObject({ ok: true })
  await settle()
  const report = readSheetFeatures(f.refs, 'total')
  for (const expected of [
    'Feature state of sheet Total (id=total):',
    'Status: visible, protected, frozen: first 1 row(s), 1 column(s)',
    'AutoFilter: A1:C4;B keeps [West]',
    'Conditional formatting: 1 rule(s)',
    'C2:C4: type="highlightCell" subType="number" operator="greaterThan" value=15',
    'Data validation: 1 rule(s)',
    // the file's comma list, as a reopened file's rule reads (sheets-agent.md, Data validation)
    'B2:B4: list West,East; input "Region": "Pick one"; alert warning "Unknown": "Not a region"',
    'Defined names: SalesData = Total!$C$2:$C$4',
    'Notes: 1:',
    'C2: Provisional figure',
  ])
    expect(report).toContain(expected)
  expect(report).not.toContain('read failed')
  expect(readSheetFeatures(f.refs)).toContain('Feature state of sheet Data (id=data):')
  expect(readSheetFeatures(f.refs)).toContain('AutoFilter: none')
  expect(readSheetFeatures(f.refs, 'missing')).toBe('Unknown sheet: missing')
})

it('read_sheet_features is silent on a plain Stop rule and on an alert switched off', () => {
  // the op's rule: alert on, Stop, no texts
  expect(dvRuleSummary({ type: 'any', showErrorMessage: true, errorStyle: 1 })).toBe('any')
  // a file rule with "Show error alert" unticked keeps its texts and style (toUniverDvRule)
  expect(
    dvRuleSummary({ type: 'any', errorStyle: 2, errorTitle: 'Unknown', error: 'Not a region' }),
  ).toBe('any')
  expect(dvRuleSummary({ type: 'any', showErrorMessage: true, errorStyle: 0 })).toBe(
    'any; alert information',
  )
})

it('read_sheet_features reports the live table name range and columns', async () => {
  const f = fixture()
  f.sheet()
    .getRange('A1:B3')
    .setValues([
      ['Region', 'Sales'],
      ['West', 10],
      ['East', 20],
    ])
  expect(
    await f.runOps([{ op: 'add_table', sheetId: 'data', range: 'A1:B3', name: 'RegionalSales' }]),
  ).toMatchObject({ ok: true })
  await settle()
  expect(f.workbook.getTableInfoByName('RegionalSales')).toBeDefined()
  const report = readSheetFeatures(f.refs, 'data')
  expect(report).toContain('RegionalSales')
  expect(report).toContain('A1:B3')
  expect(report).toContain('Region')
  expect(report).toContain('Sales')
})
