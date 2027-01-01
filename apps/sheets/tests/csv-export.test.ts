// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it, vi } from 'vitest'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'

import { csvDelimiter, parseCsv } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { csvField, regionCsvDelimiter } from '@gladoffice/sheets-core/csv-field'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import {
  activeSheetCsvRequest,
  handleExportCsv,
  csvFromDisplayRows,
  serializeActiveSheetCsv,
  withoutFormulaView,
} from '../src/renderer/csv-export'

describe('csvField', () => {
  it('passes plain text through unquoted', () => {
    expect(csvField('hello')).toBe('hello')
    expect(csvField('12.5')).toBe('12.5')
    expect(csvField('')).toBe('')
  })

  it('quotes fields carrying commas, quotes, or newlines', () => {
    expect(csvField('a,b')).toBe('"a,b"')
    expect(csvField('say "hi"')).toBe('"say ""hi"""')
    expect(csvField('line1\nline2')).toBe('"line1\nline2"')
  })

  it('quotes every line break and keeps it as it is', () => {
    for (const delimiter of [',', ';', '\t'])
      for (const text of ['a\r\nb', 'a\rb', 'a\r\n'])
        expect(csvField(text, delimiter)).toBe(`"${text}"`)
  })

  it('a semicolon in a text is quoted, so the CSV reopens in its columns', () => {
    const rows = [
      ['ACME;Ltd', '3'],
      ['BETA;Ltd', '4'],
    ]
    const text = csvFromDisplayRows(rows)
    expect(text).toBe('"ACME;Ltd",3\r\n"BETA;Ltd",4\r\n')
    expect(parseCsv(text, csvDelimiter(text).delimiter)).toEqual(rows)
  })
})

describe('a decimal-comma region', () => {
  // spreadsheet.md, Region formats: Save as CSV in a comma-decimal region separates fields
  // with a semicolon, as Excel does there (owner decision, 2026-12-09)
  it('Save as CSV writes semicolons where the decimal is a comma, and the file reopens', () => {
    useRegionFormats('DE')
    try {
      expect(regionCsvDelimiter()).toBe(';')
      const rows = [
        ['ACME, Ltd', '1,5'],
        ['a;b', '1.234,50'],
      ]
      const text = csvFromDisplayRows(rows, regionCsvDelimiter())
      // a decimal comma stays bare, a text comma and a semicolon are quoted
      expect(text).toBe('"ACME, Ltd";1,5\r\n"a;b";1.234,50\r\n')
      expect(parseCsv(text, csvDelimiter(text, true).delimiter)).toEqual(rows)
      // one column: no semicolon on any line, so a text comma must not split it
      const column = csvFromDisplayRows([['Smith, J.'], ['2,5'], ['1,2,3']], ';')
      expect(column).toBe('"Smith, J."\r\n2,5\r\n"1,2,3"\r\n')
      expect(parseCsv(column, csvDelimiter(column, true).delimiter)).toEqual([
        ['Smith, J.'],
        ['2,5'],
        ['1,2,3'],
      ])
    } finally {
      useRegionFormats(undefined)
    }
    expect(regionCsvDelimiter()).toBe(',')
  })

  it("Save as CSV and the agent's CSV take the Region's delimiter; TSV keeps the tab", async () => {
    const sheet = fakeCsvSheet([['x', '1,5']])
    const ctx = {
      univerRef: {
        current: {
          univerAPI: {
            getActiveWorkbook: () => ({ getActiveSheet: () => sheet, getSheets: () => [sheet] }),
          },
          univer: quietUniver,
        },
      },
      lazyWorkbookRef: { current: null },
    }
    useRegionFormats('DE')
    try {
      expect(await activeSheetCsvRequest(ctx as never, 'csv')).toMatchObject({
        content: 'x;1,5\r\n',
      })
      expect(serializeActiveSheetCsv(sheet as never, null)).toBe('x;1,5\r\n')
      expect(await activeSheetCsvRequest(ctx as never, 'tsv')).toMatchObject({
        content: 'x\t1,5\r\n',
      })
    } finally {
      useRegionFormats(undefined)
    }
    expect(await activeSheetCsvRequest(ctx as never, 'csv')).toMatchObject({
      content: 'x,"1,5"\r\n',
    })
  })
})

describe('TSV', () => {
  it('quotes fields carrying tabs, quotes or newlines, and leaves commas alone', () => {
    expect(csvField('a\tb', '\t')).toBe('"a\tb"')
    expect(csvField('a,b', '\t')).toBe('a,b')
    expect(csvField('say "hi"', '\t')).toBe('"say ""hi"""')
    expect(
      csvFromDisplayRows(
        [
          ['a', 'b,c'],
          ['d', 'e'],
        ],
        '\t',
      ),
    ).toBe('a\tb,c\r\nd\te\r\n')
  })

  it('File › Export TSV writes the active sheet tab-separated as <stem>.tsv', async () => {
    const sheet = fakeCsvSheet([
      ['name', 'note'],
      ['a\tb', 'x,y'],
    ])
    const runtime = {
      univerAPI: {
        getActiveWorkbook: () => ({ getActiveSheet: () => sheet, getSheets: () => [sheet] }),
      },
      univer: quietUniver,
    }
    const exportCsv = vi.fn(async () => ({ canceled: false, path: 'Book1.tsv' }))
    vi.stubGlobal('window', { desktopApi: { exportCsv } })
    try {
      const ctx = {
        univerRef: { current: runtime },
        lazyWorkbookRef: { current: null },
        setMessage: vi.fn(),
      }
      expect(await activeSheetCsvRequest(ctx as never, 'tsv')).toEqual({
        fileName: 'Book1.tsv',
        content: 'name\tnote\r\n"a\tb"\tx,y\r\n',
      })
      await handleExportCsv(ctx as never, 'tsv')
      expect(exportCsv).toHaveBeenCalledWith(expect.objectContaining({ fileName: 'Book1.tsv' }))
      const handleExport = vi.fn(async () => {})
      handleRibbonCommand(
        {
          univerRef: { current: { univerAPI: { getActiveWorkbook: () => null } } },
          lazyWorkbookRef: { current: null },
          handleExportCsv: handleExport,
        } as never,
        'export-tsv',
      )
      expect(handleExport).toHaveBeenCalledWith('tsv')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('csvFromDisplayRows', () => {
  it('joins rows with CRLF and ends the file with one', () => {
    expect(
      csvFromDisplayRows([
        ['a', 'b'],
        ['c', ''],
      ]),
    ).toBe('a,b\r\nc,\r\n')
  })

  it('serializes an empty grid to an empty string', () => {
    expect(csvFromDisplayRows([])).toBe('')
  })

  it('round-trips through the CSV importer', () => {
    const rows = [
      ['name', 'note', 'amount'],
      ['Ada, Bob', 'says "ok"', '1,234.50'],
      ['multi\nline', '', '-3'],
    ]
    expect(parseCsv(csvFromDisplayRows(rows), ',')).toEqual(rows)
  })
})

/** a Univer in which nothing runs while a sheet is read */
const quietUniver = {
  __getInjector: () => ({ get: () => ({ onCommandExecuted: () => ({ dispose() {} }) }) }),
}

function fakeCsvSheet(rows: string[][]) {
  const columns = Math.max(1, ...rows.map((row) => row.length))
  const read = (row: number, column: number, numRows: number, numColumns: number) =>
    rows
      .slice(row, row + numRows)
      .map((cells) => Array.from({ length: numColumns }, (_, at) => cells[column + at] ?? ''))
  return {
    getLastRow: () => rows.length - 1,
    getLastColumn: () => columns - 1,
    getSheetId: () => 's1',
    getSheetName: () => 'Sheet1',
    getRange: (...range: Parameters<typeof read>) => ({
      getDisplayValues: () => read(...range),
      getCellDatas: () => read(...range).map((cells) => cells.map((v) => ({ v, t: 1 }))),
    }),
    getWorkbook: () => ({ getStyles: () => ({ getStyleByCell: () => null }) }),
    getSheet: () => ({
      getCellMatrix: () => ({ forValue: () => undefined }),
      getCellInfoInMergeData: () => ({ isMerged: false }),
    }),
  }
}

describe('serializeActiveSheetCsv', () => {
  it('serializes the display grid with quoting and rectangular padding', () => {
    const sheet = fakeCsvSheet([['name', 'note'], ['a,b', 'say "hi"', 'extra'], ['solo']])
    expect(serializeActiveSheetCsv(sheet as never, null)).toBe(
      'name,note,\r\n"a,b","say ""hi""",extra\r\nsolo,,\r\n',
    )
  })

  it("an untouched field past Excel's cell limit is written whole next to an edited one", () => {
    // the CSV import keeps such a field whole (csv_import_tests.rs), and the save writes it back
    const long = `${'a'.repeat(32_767)}Z`
    expect(serializeActiveSheetCsv(fakeCsvSheet([[long, 'edited']]) as never, null)).toBe(
      `${long},edited\r\n`,
    )
  })
})

describe('withoutFormulaView', () => {
  it('reads with the flag suspended and restores it afterwards', () => {
    const sheets = new Set(['s1', 's2'])
    const during = withoutFormulaView(sheets, 's1', () => sheets.has('s1'))
    expect(during).toBe(false)
    expect(sheets.has('s1')).toBe(true)
  })

  it('restores the flag when the read throws', () => {
    const sheets = new Set(['s1'])
    expect(() =>
      withoutFormulaView(sheets, 's1', () => {
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(sheets.has('s1')).toBe(true)
  })

  it('never adds the flag to a sheet that did not have it', () => {
    const sheets = new Set<string>()
    withoutFormulaView(sheets, 's1', () => undefined)
    expect(sheets.size).toBe(0)
  })
})

describe('Export CSV wiring', () => {
  const editing = (end: () => Promise<boolean>) => ({
    isCellEditing: () => true,
    endEditingAsync: end,
    getActiveSheet: () => undefined,
  })
  /** a runtime whose rules refuse nothing */
  const runtimeOf = (workbook: object) => ({
    univerAPI: { getActiveWorkbook: () => workbook },
    univer: {
      __getInjector: () => ({
        get: () => ({ beforeCommandExecuted: () => {} }),
      }),
    },
  })

  it('a cell still being edited is entered before Print and every export', async () => {
    const commands = {
      print: 'handlePrint',
      'export-pdf': 'handleExportPdf',
      'export-csv': 'handleExportCsv',
      'export-tsv': 'handleExportCsv',
      'export-html': 'handleExportHtml',
    }
    for (const [command, handler] of Object.entries(commands)) {
      const steps: string[] = []
      const workbook = editing(async () => steps.push('entered') > 0)
      const ctx = {
        univerRef: { current: runtimeOf(workbook) },
        lazyWorkbookRef: { current: null },
        setMessage: () => {},
        [handler]: async () => steps.push(command),
      }
      handleRibbonCommand(ctx as never, command)
      await vi.waitFor(() => expect(steps).toEqual(['entered', command]))
    }
  })

  it('an edit that cannot be entered stops the export', async () => {
    const handleExportCsv = vi.fn(async () => {})
    const said: string[] = []
    const end = vi.fn(async () => {
      throw new Error('refused')
    })
    const ctx = {
      univerRef: { current: runtimeOf(editing(end)) },
      lazyWorkbookRef: { current: null },
      setMessage: (message: string) => said.push(message),
      handleExportCsv,
    }
    handleRibbonCommand(ctx as never, 'export-csv')
    await vi.waitFor(() => expect(end).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(handleExportCsv).not.toHaveBeenCalled()
    expect(said).toEqual(['Exporting CSV…', ''])
  })

  it('the File menu command export-csv runs the CSV export', () => {
    const handleExportCsv = vi.fn(async () => {})
    const ctx = {
      univerRef: { current: { univerAPI: { getActiveWorkbook: () => null } } },
      lazyWorkbookRef: { current: null },
      handleExportCsv,
    }
    handleRibbonCommand(ctx as never, 'export-csv')
    expect(handleExportCsv).toHaveBeenCalledOnce()
  })
})
