// SPDX-License-Identifier: Apache-2.0
import { createEditJournal } from '../src/renderer/edit-journal'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { executeCopyRange } from '../src/renderer/op-executor/range-copy'
import { executeFillRange } from '../src/renderer/op-executor/range-fill'
import { executeConvertToValues } from '../src/renderer/op-executor/range-rewrite'
import { readCopySourceDirect } from '../src/renderer/univer-sync'
import type { OpRun } from '../src/renderer/op-executor/types'
import type { LazyWorkbookState } from '../src/renderer/univer-state'

/// Range ops on a workbook opened in value mode: file formulas stay in the
/// harvested index, never in the grid's formula model.

vi.mock('../src/renderer/univer-sync', () => ({
  readCopySourceDirect: vi.fn(),
  pinStreamedPrecedents: vi.fn(async () => true),
  applyRangeInLoadedChunks: vi.fn(
    async (_r: unknown, _ref: unknown, _s: unknown, bounds: unknown, apply: (b: unknown) => void) =>
      apply(bounds),
  ),
  applyJournalOverlay: vi.fn(),
  loadVisibleRange: vi.fn(),
  pushVisualUndo: vi.fn(),
}))
vi.mock('../src/renderer/plan-operations', () => ({
  carryCopyFormulasPlan: vi.fn(() => ({ ok: true, needs: new Map() })),
}))
vi.mock('../src/renderer/style-replay-undo', () => ({ replaceRangeStyles: vi.fn() }))

type GridCell = { v?: string | number | boolean | null; f?: string | null; t?: number }

function fakeSheet(cells: Map<string, GridCell>) {
  const written = new Map<string, GridCell>()
  const range = (startRow: number, startColumn: number, rows = 1, columns = 1) => {
    const grid = <T>(read: (cell: GridCell | undefined) => T): T[][] =>
      Array.from({ length: rows }, (_, r) =>
        Array.from({ length: columns }, (_, c) =>
          read(cells.get(`${startRow + r}:${startColumn + c}`)),
        ),
      )
    return {
      getCellDatas: () => grid((cell) => cell ?? null),
      getValues: () => grid((cell) => cell?.v ?? null),
      getFormulas: () => grid((cell) => cell?.f ?? ''),
      getValue: () => cells.get(`${startRow}:${startColumn}`)?.v ?? null,
      getFormula: () => cells.get(`${startRow}:${startColumn}`)?.f ?? '',
      setValues: (matrix: GridCell[][]) =>
        matrix.forEach((row, r) =>
          row.forEach((cell, c) => written.set(`${startRow + r}:${startColumn + c}`, cell)),
        ),
    }
  }
  return {
    written,
    sheet: {
      getSheetId: () => 's1',
      getSheetName: () => 'Sheet1',
      getMaxRows: () => 100,
      getRange: (
        rowOrAddress: number | string,
        column?: number,
        rows?: number,
        columns?: number,
      ) => {
        if (typeof rowOrAddress === 'string') {
          const address = parseAddress(rowOrAddress)
          return range(address.row, address.column)
        }
        return range(rowOrAddress, column ?? 0, rows, columns)
      },
    },
  }
}

function valueModeState(formulaText = new Map<string, string>()): LazyWorkbookState {
  return {
    formulaMode: false,
    flags: { preloadComplete: true },
    file: { sheets: [{ id: 's1', name: 'Sheet1', rowCount: 100, columnCount: 10 }] },
    editJournal: {
      ...createEditJournal(),
      cells: new Map(),
      structuralOps: new Map(),
      bulkConstantFills: new Map(),
      sheets: { added: new Map(), removed: new Set(), renamed: new Map() },
    },
    formulaText: new Map([['s1', formulaText]]),
    loadedRanges: new Map(),
  } as unknown as LazyWorkbookState
}

function makeRun(state: LazyWorkbookState, sheet: unknown): OpRun {
  const runtime = {
    univerAPI: { getActiveWorkbook: () => ({ getWorkbook: () => ({ getStyles: () => null }) }) },
  }
  return {
    ctx: {
      runtime,
      state,
      lazyWorkbookRef: { current: state },
      setMessage: () => {},
      setPendingEdits: () => {},
      queueChartDataSync: () => {},
    },
    workbook: null,
    sheetById: () => sheet,
    plannedOps: [],
    plannedCellContents: new Map(),
    imageData: new Map(),
    notices: [],
    markApplied: () => {},
    userFacing: false,
    assertCurrent: () => {},
    write: (apply: () => void) => apply(),
  } as unknown as OpRun
}

const directCell = (cell: Partial<Record<'v' | 'f' | 'fileFormula', unknown>>) => ({
  v: null,
  t: null,
  s: null,
  f: null,
  fileFormula: null,
  ...cell,
})

describe('copy_range Paste Values in value mode', () => {
  beforeEach(() => vi.mocked(readCopySourceDirect).mockReset())

  it('pastes the computed result of a formula typed this session', async () => {
    // the direct read gives a journaled formula with no value; the grid holds its result
    vi.mocked(readCopySourceDirect).mockResolvedValue([[directCell({ f: '=A2*B2' })]] as never)
    const { sheet, written } = fakeSheet(new Map([['1:2', { v: 42, f: '=A2*B2' }]]))
    const state = valueModeState()
    await executeCopyRange(
      { op: 'copy_range', sheetId: 's1', source: 'C2', target: 'D2', paste: 'values' },
      makeRun(state, sheet),
    )
    expect(written.get('1:3')).toMatchObject({ v: 42, f: null })
  })

  it('refuses when the session formula has no result in the grid', async () => {
    vi.mocked(readCopySourceDirect).mockResolvedValue([[directCell({ f: '=A2*B2' })]] as never)
    const { sheet, written } = fakeSheet(new Map())
    await expect(
      executeCopyRange(
        { op: 'copy_range', sheetId: 's1', source: 'C2', target: 'D2', paste: 'values' },
        makeRun(valueModeState(), sheet),
      ),
    ).rejects.toThrow(/C2/)
    expect(written.size).toBe(0)
  })
})

describe('fill_range in value mode', () => {
  it('refuses a source whose formula is only in the file index instead of filling its cached result', async () => {
    const { sheet, written } = fakeSheet(new Map([['1:3', { v: 12 }]]))
    const state = valueModeState(new Map([['1:3', '=B2*C2']]))
    await expect(
      executeFillRange(
        { op: 'fill_range', sheetId: 's1', source: 'D2', target: 'D3:D9' },
        makeRun(state, sheet),
      ),
    ).rejects.toThrow(/D2.*copy_range/)
    expect(written.size).toBe(0)
  })

  it('fills rich text from its dataStream, which carries no plain value', async () => {
    const rich = { p: { body: { dataStream: 'Bold word\r\n' } } } as GridCell
    const { sheet, written } = fakeSheet(
      new Map([
        ['0:0', rich],
        ['0:1', { v: 'x' }],
      ]),
    )
    await executeFillRange(
      { op: 'fill_range', sheetId: 's1', source: 'A1:B1', target: 'A2:B3' },
      makeRun(valueModeState(), sheet),
    )
    expect(written.get('2:0')).toMatchObject({ v: 'Bold word', f: null })
  })
})

describe('filtered copy_range', () => {
  it('matches rich-text cells by their text', async () => {
    const rich = (text: string) => ({ p: { body: { dataStream: `${text}\r\n` } } }) as GridCell
    const { sheet, written } = fakeSheet(
      new Map([
        ['0:0', { v: 'order-1' }],
        ['0:1', rich('Approved')],
        ['1:0', { v: 'order-2' }],
        ['1:1', { v: 'Pending' }],
      ]),
    )
    await executeCopyRange(
      {
        op: 'copy_range',
        sheetId: 's1',
        source: 'A1:B2',
        target: 'D1',
        filterColumn: 'B',
        filterValues: ['approved'],
      },
      makeRun(valueModeState(), sheet),
    )
    expect(written.get('0:3')).toMatchObject({ v: 'order-1' })
  })
})

describe('convert_to_values in value mode', () => {
  it('freezes file formulas that only the index knows to their cached values', async () => {
    const setValues = vi.fn()
    const { sheet } = fakeSheet(
      new Map([
        ['1:3', { v: 12, t: 2 }],
        ['2:3', { v: 'plain' }],
      ]),
    )
    const chunkSheet = {
      ...sheet,
      getRange: (...args: Parameters<typeof sheet.getRange>) => ({
        ...sheet.getRange(...args),
        setValues,
      }),
    }
    const state = valueModeState(new Map([['1:3', '=B2*C2']]))
    await executeConvertToValues(
      { op: 'convert_to_values', sheetId: 's1', range: 'D2:D3' },
      makeRun(state, chunkSheet),
    )
    expect(setValues).toHaveBeenCalledWith({ 1: { 3: { v: 12, t: 2, f: null, si: null } } })
  })

  it('finds them where an inserted row has put them', async () => {
    const { sheet, written } = fakeSheet(
      new Map([
        ['1:3', { v: 'not one' }],
        ['2:3', { v: 12, t: 2 }],
      ]),
    )
    const state = valueModeState(new Map([['1:3', '=B2*C2']]))
    state.editJournal.structuralOps.set('s1', [{ kind: 'insert-rows', index: 0, count: 1 }])
    const absolute = {
      ...sheet,
      getRange: (...args: Parameters<typeof sheet.getRange>) => ({
        ...sheet.getRange(...args),
        setValues: (cells: Record<number, Record<number, GridCell>>) => {
          for (const [row, line] of Object.entries(cells))
            for (const [column, cell] of Object.entries(line)) written.set(`${row}:${column}`, cell)
        },
      }),
    }
    await executeConvertToValues(
      { op: 'convert_to_values', sheetId: 's1', range: 'D2:D3' },
      makeRun(state, absolute),
    )
    expect([...written]).toEqual([['2:3', { v: 12, t: 2, f: null, si: null }]])
  })
})
