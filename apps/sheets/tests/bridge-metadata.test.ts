// SPDX-License-Identifier: Apache-2.0
// The bridge's open builds the workbook metadata from the real engine result and checks it
// against the strict schema; web-bridge.test mocks that schema, so it never ran there.
import { afterAll, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { BaselineOffset, TextDecoration, type ICellData, type IStyleData } from '@univerjs/core'
import { patchWorksheetRangeInner, wrapAutoFitRows } from '../src/renderer/univer-sync'
import type { WorkbookRangeResult } from '../src/shared/desktop-api'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { csvToXlsxBufferForOpen } from '@gladoffice/xlsx-gateway/gateway/csv-import'
import { workbookMetadata } from '../src/web/bridge'
import { nodeWorker } from './helpers/node-worker'

const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
afterAll(() => client.dispose())

it('a workbook opened through the browser bridge passes the strict metadata check', async () => {
  const { buffer } = await csvToXlsxBufferForOpen('a,b\n1,2\n', 'book')
  const bytes = new Uint8Array(buffer)
  const raw = await client.open<Record<string, unknown>>(bytes, 'book.xlsx', 'en')
  const meta = await workbookMetadata(raw, { id: 'file-1', name: 'book.xlsx', bytes })
  expect(meta.name).toBe('book.xlsx')
  expect(meta.sheets.length).toBeGreaterThan(0)
  await client.close(meta.sessionId)
})

it('engine font effects pass through reordered metadata styles', async () => {
  const name = '02-fonts-fills-borders.xlsx'
  const bytes = new Uint8Array(
    fs.readFileSync(path.join(__dirname, '../../../fixtures/sheets', name)),
  )
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  try {
    // The wire styles need not be indexed like the source cellXfs table.
    raw.styles = [
      {
        ...(raw.styles as object[])[0],
        vertAlign: 'subscript',
        underlineStyle: 'doubleAccounting',
      },
    ]
    const meta = await workbookMetadata(raw, { id: name, name, bytes })
    expect(meta.styles).toEqual(raw.styles)
  } finally {
    await client.close(raw.sessionId as string)
  }
})

async function fixture(name: string) {
  const bytes = new Uint8Array(
    fs.readFileSync(path.join(__dirname, '../../../fixtures/sheets', name)),
  )
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  const meta = await workbookMetadata(raw, { id: name, name, bytes })
  const first = meta.sheets[0]!
  const range = {
    startRow: 0,
    endRow: Math.min(26, first.rowCount - 1),
    startColumn: 0,
    endColumn: first.columnCount - 1,
  }
  const result = await client.readRange<WorkbookRangeResult>({
    sessionId: meta.sessionId,
    sheetId: first.id,
    range,
  })
  return { meta, first, range, result }
}

it('Excel fixture fonts grow auto rows while fixed and stored heights survive', async () => {
  for (const name of ['02-fonts-fills-borders.xlsx', '27-cjk-rtl.xlsx']) {
    const { meta, first, range, result } = await fixture(name)
    try {
      const selected = wrapAutoFitRows(
        result.cells,
        meta.styles,
        result.rows,
        first.columnWidths,
        first.defaultRowHeightFixed,
        first.defaultRowHeight,
        range,
        result.merges,
      )
      expect(selected).toContain(0)
      if (name.startsWith('02')) expect(selected).toContain(18)
      const locked = wrapAutoFitRows(
        result.cells,
        meta.styles,
        [
          { row: 0, height: 15, customHeight: true, hidden: false },
          { row: 18, height: 40, hidden: false },
        ],
        first.columnWidths,
        false,
        15,
        range,
        result.merges,
      )
      expect(locked).not.toContain(0)
      expect(locked).not.toContain(18)
    } finally {
      await client.close(meta.sessionId)
    }
  }
})

it('Excel whole-cell font effects reach the grid', async () => {
  const { meta, range, result } = await fixture('02-fonts-fills-borders.xlsx')
  try {
    // Feed the engine's new optional wire fields until the coordinator rebuilds WASM.
    for (const [row, effect] of [
      [15, { vertAlign: 'superscript' }],
      [16, { vertAlign: 'subscript' }],
      [12, { underlineStyle: 'double' }],
      [13, { underlineStyle: 'singleAccounting' }],
    ] as const) {
      const cell = result.cells.find((cell) => cell.row === row && cell.column === 1)!
      Object.assign(meta.styles[cell.styleIndex!]!, effect)
    }
    let matrix: ICellData[][] = []
    const worksheet = {
      getRange: () => ({
        setValues: (m: ICellData[][]) => {
          matrix = m
        },
      }),
      getSheet: () => ({ getMergedCell: () => null }),
    }
    patchWorksheetRangeInner(
      worksheet as never,
      undefined,
      range,
      result.cells,
      meta.styles,
      [],
      [],
      null,
      false,
    )
    expect(matrix[15]?.[1]?.p?.body?.textRuns?.[0]?.ts?.va).toBe(BaselineOffset.SUPERSCRIPT)
    expect(matrix[16]?.[1]?.p?.body?.textRuns?.[0]?.ts?.va).toBe(BaselineOffset.SUBSCRIPT)
    expect((matrix[12]?.[1]?.s as IStyleData)?.ul?.t).toBe(TextDecoration.DOUBLE)
    expect(matrix[13]?.[1]?.custom?.accountingUnderline).toBe('singleAccounting')
    const styleIndex = result.cells.find(
      (cell) => cell.row === 15 && cell.column === 1,
    )!.styleIndex!
    meta.styles[styleIndex]!.numberFormat = '#,##0.00'
    patchWorksheetRangeInner(
      worksheet as never,
      undefined,
      range,
      [
        { row: 0, column: 0, value: 1234.5, styleIndex },
        { row: 0, column: 1, value: true, styleIndex },
      ],
      meta.styles,
      [],
      [],
      null,
      false,
    )
    expect(matrix[0]?.[0]?.v).toBe(1234.5)
    expect(matrix[0]?.[0]?.p?.body?.dataStream).toBe('1,234.50\r\n')
    expect(matrix[0]?.[1]?.v).toBe(true)
    expect(matrix[0]?.[1]?.p?.body?.dataStream).toBe('true\r\n')
  } finally {
    await client.close(meta.sessionId)
  }
})
