// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { readSheetFeatures } from '../src/renderer/ai/workbook-readers'
import { activePageLayoutEcho, chartDialogTargetEcho } from '../src/renderer/app/chrome-echo'
import { namesProtection } from '../src/renderer/app/names-protection'
import { SheetsChrome } from '../src/chrome/store.svelte'
import { select } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

vi.hoisted(() => (globalThis.Path2D ??= class {} as never))
afterAll(closeWorkbooks)

async function open(name: string) {
  const live = await liveWorkbook(
    new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/sheets', name + '.xlsx'))),
  )
  return {
    live,
    univerRef: { current: live.runtime },
    lazyWorkbookRef: { current: live.state() },
    adapterRef: { current: null! },
    pageBreakPreviewSheets: new Set<string>(),
  }
}

it('Page Layout shows the saved print settings', async () => {
  const ctx = {
    ...(await open('24-print-setup')),
    printLayout: await new SheetsChrome('en').printLayout.load(),
  }
  select(ctx.live, 'Price list', 'A1')
  expect(activePageLayoutEcho(ctx)).toMatchObject({
    orientation: 'landscape',
    paperSize: 9,
    fitToWidth: 1,
    printArea: 'A1:G183',
    printTitles: '3:3',
    printGridlines: true,
    printHeadings: true,
  })
  select(ctx.live, 'Letter portrait', 'A1')
  expect(activePageLayoutEcho(ctx)).toMatchObject({ margins: 'narrow', scale: 85 })
})

it('Page Layout and the assistant use the chart sheet landscape default', async () => {
  const ctx = {
    ...(await open('21-charts-combo-chartsheet')),
    printLayout: await new SheetsChrome('en').printLayout.load(),
  }
  select(ctx.live, 'Chart sheet', 'A1')
  expect(activePageLayoutEcho(ctx).orientation).toBe('landscape')
  expect(readSheetFeatures(ctx)).toContain('"orientation":"landscape"')
})

it('the assistant reads retyped table headers as saved', async () => {
  const ctx = await open('17-tables')
  select(ctx.live, 'Sales', 'A1')
  const headers = ctx.live.sheet('Sales').getRange('A1:B1')
  headers.setValues([['Invoice', 'Region']])
  expect(readSheetFeatures(ctx)).toContain('SalesTbl A1:H26 columns[Invoice, Region2, Region')
})

it('the assistant reads the current page setup and breaks', async () => {
  const ctx = await open('24-print-setup')
  select(ctx.live, 'Letter portrait', 'A1')
  const report = readSheetFeatures(ctx)
  expect(report).toContain('"scale":85')
  expect(report).toContain('"rowBreaks":[30]')
  expect(report).toContain('"colBreaks":[7]')
})

it.each([
  ['06-views-freeze-split', 'Freeze row+col', ['frozen: first 1 row(s), 1 column(s)']],
  [
    '06-views-freeze-split',
    'No grid, zoom 150',
    ['"zoomScale":150', '"showGridlines":false', '"showHeadings":false'],
  ],
  ['07-multi-sheets-hidden-tabs', 'January', ['"tabColor":"#5B9BD5"']],
  [
    '16-data-validation',
    'Order entry',
    ['Pick a sales region from the list.', 'Whole number between 1 and 500.'],
  ],
  ['17-tables', 'Sales', ['SalesTbl A1:H26 columns[Order, Date, Region']],
  ['17-tables', 'Staff', ['NoHeader G1:H5 columns[Column1, Column2]']],
  ['25-protection', 'Loan calculator', ['visible, protected']],
  ['29-pivot-table', 'Pivot', ['rows[Region]', 'values[Sum of Sales]']],
] as const)('%s opens with its saved features on %s', async (name, sheet, shown) => {
  const ctx = await open(name)
  select(ctx.live, sheet, 'A1')
  const report = readSheetFeatures(ctx)
  for (const value of shown) expect(report).toContain(value)
  if (sheet === 'Loan calculator')
    expect(
      namesProtection({
        ...ctx,
        setMessage: vi.fn(),
        setPendingEdits: vi.fn(),
      }).sheetProtectionEcho(),
    ).toBe(true)
})
it('opens Format Chart with the saved axes and labels', async () => {
  const ctx = await open('19-charts-column-bar')
  const chart = (n: number) =>
    chartDialogTargetEcho({
      ...ctx,
      chartDialog: { kind: 'format', editKey: 'xl/charts/chart' + n + '.xml' },
    })!.chart
  expect(chart(1).legend).toBe('bottom')
  expect(chart(2).dataLabels).toBe('value')
  expect(chart(4)).toMatchObject({ gapWidthPct: 40, valueAxis: { min: 0 } })
})
