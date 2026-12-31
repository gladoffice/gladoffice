// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import JSZip from 'jszip'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FormulaReorderController } from '@univerjs/sheets-formula-ui'
import { UniverSheetsSortPlugin } from '@univerjs/sheets-sort'
import '@univerjs/sheets-sort/facade'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { readBasicWorkbook } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { runChromeCommand } from '../src/chrome/commands'
import { SheetsChrome } from '../src/chrome/store.svelte'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import {
  handleRefreshPivot,
  pivotEditInitial,
  type PivotActionContext,
} from '../src/renderer/pivot-actions'
import { toSaveEdits, toSaveSheetOps } from '../src/renderer/edit-journal'
import { t } from '../src/renderer/i18n/locale'
import { installSortOrder } from '../src/renderer/sort-order'
import { setSortLocale } from '@gladoffice/xlsx-gateway/glad/text-order'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'
import { buildSheetsFixture } from './fixture-builder'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
function fixture(sort = false) {
  const f = ribbonOpsFixture(
    true,
    sort
      ? (univer) => {
          univer.registerPlugin(UniverSheetsSortPlugin)
          // of the formula plugin's screen part: a sort is told to the journal through it
          univer.__getInjector().add([FormulaReorderController])
        }
      : undefined,
  )
  fixtures.push(f)
  return f
}
afterEach(() => {
  fixtures.splice(0).forEach((f) => f.dispose())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const undo = async (f: ReturnType<typeof fixture>) => {
  await f.runtime.univerAPI.undo()
  await settle()
}

function chromeFor(f: ReturnType<typeof fixture>, pivot?: PivotActionContext) {
  const chrome = new SheetsChrome('en')
  chrome.actions = {
    command: (command) => handleRibbonCommand(f.ribbon, command),
    pivotEditSeed: () => pivotEditInitial(pivot!),
    refreshPivot: () => handleRefreshPivot(pivot!),
  } as typeof chrome.actions
  return chrome
}

describe('Ribbon sorting on opened workbooks', () => {
  it.each(['asc', 'desc'] as const)(
    'sort:%s reorders whole rows, journals the result and undoes',
    async (direction) => {
      const f = fixture(true)
      const before = [
        [30, 'third'],
        [10, 'first'],
        [20, 'second'],
      ]
      f.sheet().getRange('A2:B4').setValues(before)
      f.sheet()
        .getRange('C2:C4')
        .setValues([['keep 1'], ['keep 2'], ['keep 3']])
      f.select('A2:B4')
      await f.run(`sort:${direction}`)
      const expected =
        direction === 'asc'
          ? [
              [10, 'first'],
              [20, 'second'],
              [30, 'third'],
            ]
          : [
              [30, 'third'],
              [20, 'second'],
              [10, 'first'],
            ]
      expect(f.sheet().getRange('A2:B4').getValues()).toEqual(expected)
      for (const [row, values] of expected.entries())
        for (const [column, value] of values.entries())
          expect(toSaveEdits(f.state.editJournal)).toContainEqual(
            expect.objectContaining({ sheetId: 'data', row: row + 1, column, value }),
          )
      expect(f.sheet().getRange('C2:C4').getValues()).toEqual([['keep 1'], ['keep 2'], ['keep 3']])
      expect(f.messages.at(-1)).toBe(t(direction === 'asc' ? 'appSortedAsc' : 'appSortedDesc'))
      await undo(f)
      expect(f.sheet().getRange('A2:B4').getValues()).toEqual(before)
      for (const [row, values] of before.entries())
        for (const [column, value] of values.entries())
          expect(toSaveEdits(f.state.editJournal)).toContainEqual(
            expect.objectContaining({ sheetId: 'data', row: row + 1, column, value }),
          )
    },
  )

  it("sort orders text as the assistant does, in the Region's language", async () => {
    const f = fixture(true)
    installSortOrder(f.runtime)
    setSortLocale('zh-CN')
    const sorted = async (direction: string, values: (string | number | boolean)[]) => {
      const range = f.sheet().getRange(`A2:A${values.length + 1}`)
      range.setValues(values.map((value) => [value]))
      f.select(`A2:A${values.length + 1}`)
      await f.run(`sort:${direction}`)
      return range.getValues().flat()
    }
    try {
      expect(await sorted('asc', ['张伟', '李娜', '陈静'])).toEqual(['陈静', '李娜', '张伟'])
      expect(await sorted('desc', ['张伟', '李娜', '陈静'])).toEqual(['张伟', '李娜', '陈静'])
      expect(await sorted('asc', ['item 10', 7, 'Item 2'])).toEqual([7, 'Item 2', 'item 10'])
    } finally {
      setSortLocale('en')
    }
  })

  it.each(['asc', 'desc'])(
    'sort:%s refuses a single row without editing its cells or journal',
    async (direction) => {
      const f = fixture(true)
      f.sheet()
        .getRange('B2:C2')
        .setValues([[8, 3]])
      f.select('B2:C2')
      const before = toSaveEdits(f.state.editJournal)
      await f.run(`sort:${direction}`)
      expect(f.sheet().getRange('B2:C2').getValues()).toEqual([[8, 3]])
      expect(toSaveEdits(f.state.editJournal)).toEqual(before)
      expect(f.messages.at(-1)).toBe(t('appSortSelectRows'))
    },
  )

  it.each([['sort-custom-open', { kind: 'sort' }]] as const)(
    '%s opens its exact chrome dialog without editing the workbook',
    (command, dialog) => {
      const f = fixture()
      f.select('B2:C4')
      const chrome = chromeFor(f)
      const before = f.workbook.save()
      runChromeCommand(command, chrome)
      expect(chrome.dialog).toEqual(dialog)
      expect(f.workbook.save()).toEqual(before)
      expect(toSaveEdits(f.state.editJournal)).toEqual([])
    },
  )
})

describe('Remove Duplicates', () => {
  function open(address: string, source: 'list' | 'table' | 'empty' = 'list') {
    const f = fixture()
    const chrome = chromeFor(f)
    f.sheet().getRange('A1').clearContent()
    if (source !== 'empty')
      f.sheet()
        .getRange('B2:C4')
        .setValues([
          ['Name', 'Count'],
          ['Tea', 2],
          ['Tea', 2],
        ])
    if (source === 'table')
      f.state.file.sheets[0]!.tables.push({
        range: parseRange('B2:C5'),
        headerRowCount: 1,
        totalsRowCount: 1,
        showRowStripes: false,
        showColumnStripes: false,
      })
    f.select(address)
    const selection = () => f.workbook.getActiveRange()?.getA1Notation()
    let atOpen: string | undefined
    f.ribbon.openDialog = (dialog) => {
      atOpen = selection()
      chrome.openDialog(dialog)
    }
    chrome.run('remove-duplicates-open')
    return { f, chrome, selection, atOpen }
  }

  it('selects the surrounding list before opening and keeps it selected on Cancel', () => {
    const { chrome, atOpen, selection } = open('C3')
    expect(atOpen).toBe('B2:C4')
    expect(chrome.dialog?.kind).toBe('remove-duplicates')
    chrome.closeDialog()
    expect(selection()).toBe('B2:C4')
  })

  it('selects only table data and compares the first data row too', async () => {
    const { f, chrome, atOpen } = open('B3', 'table')
    expect(atOpen).toBe('B3:C4')
    expect(chrome.dialog).toEqual({ kind: 'remove-duplicates', hasHeader: false })
    chrome.run('remove-duplicates:0')
    await settle()
    expect(f.sheet().getRange('B2:B4').getValues()).toEqual([['Name'], ['Tea'], [null]])
  })

  it('asks for rows on an empty sheet without opening the dialog', () => {
    const { f, chrome } = open('F6', 'empty')
    expect(chrome.dialog).toBeNull()
    expect(f.messages.at(-1)).toBe(t('appDedupeSelectRows'))
  })

  it('keeps two selected cells inside a larger list', () => {
    const { atOpen, chrome } = open('C3:C4')
    expect(atOpen).toBe('C3:C4')
    expect(chrome.dialog?.kind).toBe('remove-duplicates')
  })
})

// Real parsed pivot definitions and real output cells, with the same metadata an opened
// workbook supplies. Nothing in refreshPivotTables or its engine is replaced.
function pivotFixture(twoSheets = false) {
  const f = fixture()
  f.sheet()
    .getRange('A1:B4')
    .setValues([
      ['Region', 'Sales'],
      ['East', 10],
      ['West', 20],
      ['East', 5],
    ])
  const context: PivotActionContext = {
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    pivotEditContextRef: { current: null },
    slicers: [],
    timelines: [],
    setSlicers: () => {},
    setTimelines: () => {},
    openFieldPicker: () => {},
    setMessage: (message) => f.messages.push(message),
    setPendingEdits: () => {},
    refreshLazyVisuals: () => {},
  }
  const initial = [
    ['Region', 'Sum of Sales'],
    ['East', 15],
    ['West', 20],
    ['Grand Total', 35],
  ]
  for (const id of twoSheets ? ['data', 'total'] : ['data']) {
    const path = `xl/pivotTables/${id}.xml`
    const cachePath = `xl/pivotCache/${id}.xml`
    const definition = parsePivotDefinition(
      '<pivotTableDefinition name="SalesPivot" cacheId="1">' +
        '<location ref="E1:F4" firstHeaderRow="1" firstDataRow="1" firstDataCol="1"/>' +
        '<pivotFields count="2"><pivotField axis="axisRow"><items count="3"><item x="0"/><item x="1"/><item t="default"/></items></pivotField><pivotField dataField="1"/></pivotFields>' +
        '<rowFields count="1"><field x="0"/></rowFields><rowItems count="3"><i><x/></i><i><x v="1"/></i><i t="grand"><x/></i></rowItems>' +
        '<colItems count="1"><i/></colItems><dataFields count="1"><dataField name="Sum of Sales" fld="1" subtotal="sum"/></dataFields></pivotTableDefinition>',
      '<pivotCacheDefinition><cacheSource type="worksheet"><worksheetSource ref="A1:B4" sheet="Data"/></cacheSource>' +
        '<cacheFields count="2"><cacheField name="Region"><sharedItems count="2"><s v="East"/><s v="West"/></sharedItems></cacheField>' +
        '<cacheField name="Sales"><sharedItems containsString="0" containsNumber="1"/></cacheField></cacheFields></pivotCacheDefinition>',
    )
    f.state.pivotDefinitions.set(path, definition)
    const meta = f.state.file.sheets.find((sheet) => sheet.id === id)!
    meta.pivotTables.push({
      path,
      cachePath,
      name: 'SalesPivot',
      outputRef: 'E1:F4',
    } as (typeof meta.pivotTables)[number])
    meta.pivotRanges.push(parseRange('E1:F4'))
    f.sheet(id).getRange('E1:F4').setValues(initial)
  }
  f.ribbon.pivotContext = () => context
  f.select('E2')
  return { f, context, initial, chrome: chromeFor(f, context) }
}

describe('Ribbon pivot results', () => {
  it('pivot-edit opens the pivot-edit dialog seeded from the selected pivot definition', () => {
    const { f, context, chrome } = pivotFixture()
    runChromeCommand('pivot-edit', chrome)
    expect(chrome.dialog).toEqual({
      kind: 'pivot-edit',
      seed: {
        fields: [
          { label: 'Region', colIndex: 0 },
          { label: 'Sales', colIndex: 1 },
        ],
        sourceRange: 'A1:B4',
        initial: {
          rowFieldIndices: [0],
          colFieldIndices: [],
          values: [{ fieldIndex: 1, agg: 'sum' }],
          targetCell: 'E1',
        },
      },
    })
    expect(context.pivotEditContextRef.current).toMatchObject({
      sourceSheetId: 'data',
      targetSheetId: 'data',
      sourceRange: 'A1:B4',
      pivotPath: 'xl/pivotTables/data.xml',
      cachePath: 'xl/pivotCache/data.xml',
      oldBounds: parseRange('E1:F4'),
    })
    expect(f.sheet().getRange('F2:F4').getValues()).toEqual([[15], [20], [35]])
  })

  it('pivot-edit outside a pivot leaves the dialog closed and explains where to put the cursor', () => {
    const { f, chrome } = pivotFixture()
    f.select('B2')
    runChromeCommand('pivot-edit', chrome)
    expect(chrome.dialog).toBeNull()
    expect(f.messages.at(-1)).toBe(t('appPutCursorInPivot'))
  })

  it('pivot-refresh recomputes changed source values, journals the output and undoes the cells', async () => {
    const { f, chrome, initial } = pivotFixture()
    f.sheet().getRange('B2').setValue(40)
    runChromeCommand('pivot-refresh', chrome)
    await settle()
    expect(f.sheet().getRange('E1:F4').getValues()).toEqual([
      ['Region', 'Sum of Sales'],
      ['East', 45],
      ['West', 20],
      ['Grand Total', 65],
    ])
    expect(toSaveEdits(f.state.editJournal)).toContainEqual(
      expect.objectContaining({ sheetId: 'data', row: 1, column: 5, value: 45 }),
    )
    expect(f.state.editJournal.pivotCacheRefresh).toEqual(new Set(['xl/pivotCache/data.xml']))
    expect(f.messages.at(-1)).toBe(t('appPivotsRefreshed', { count: 1 }))
    await undo(f)
    expect(f.sheet().getRange('E1:F4').getValues()).toEqual(initial)
    expect(f.sheet().getRange('B2').getValue()).toBe(40)
    expect(toSaveEdits(f.state.editJournal)).toContainEqual(
      expect.objectContaining({ sheetId: 'data', row: 1, column: 5, value: 15 }),
    )
  })

  it('pivot-refresh on a sheet without pivots reports the refusal and preserves cells', () => {
    const { f, chrome } = pivotFixture()
    f.select('B2', 'total')
    const before = toSaveEdits(f.state.editJournal)
    runChromeCommand('pivot-refresh', chrome)
    expect(f.messages.at(-1)).toBe(t('appCurrentSheetNoPivot'))
    expect(toSaveEdits(f.state.editJournal)).toEqual(before)
  })

  it('refresh-all recomputes every pivot on every sheet and journals each new total', async () => {
    const { f } = pivotFixture(true)
    f.sheet().getRange('B3').setValue(70)
    await f.run('refresh-all')
    for (const id of ['data', 'total']) {
      expect(f.sheet(id).getRange('F2:F4').getValues()).toEqual([[15], [70], [85]])
      expect(toSaveEdits(f.state.editJournal)).toContainEqual(
        expect.objectContaining({ sheetId: id, row: 3, column: 5, value: 85 }),
      )
    }
    expect(f.state.editJournal.pivotCacheRefresh).toEqual(
      new Set(['xl/pivotCache/data.xml', 'xl/pivotCache/total.xml']),
    )
    expect(f.messages.at(-1)).toBe(t('appPivotsRefreshed', { count: 2 }))
  })

  it('refresh-all restores every pivot in one undo step', async () => {
    const { f, initial } = pivotFixture(true)
    f.sheet().getRange('B3').setValue(70)
    await f.run('refresh-all')
    await undo(f)
    for (const id of ['data', 'total'])
      expect(f.sheet(id).getRange('E1:F4').getValues()).toEqual(initial)
    expect(f.sheet().getRange('B3').getValue()).toBe(70)
  })
})

async function mergeFixture() {
  const f = fixture()
  f.select('A1')
  // The picker/IPC boundary supplies sessions from a real XLSX fixture read back by
  // the production parser. The importing commands and journal listeners stay real.
  const bytes = await buildSheetsFixture()
  const source = await readBasicWorkbook(bytes)
  const zip = await JSZip.loadAsync(bytes)
  const worksheets = await Promise.all(
    source.snapshot.sheets.map(async (_, index) =>
      new DOMParser().parseFromString(
        await zip.file(`xl/worksheets/sheet${index + 1}.xml`)!.async('string'),
        'application/xml',
      ),
    ),
  )
  const sessions = new Set(['source-1', 'source-2'])
  const file = (sessionId: string) =>
    ({
      sessionId,
      name: `${sessionId}.xlsx`,
      styles: [],
      sheets: source.snapshot.sheets.map((sheet, index) => ({
        id: String(index),
        name: sheet.name,
        rowCount: 2,
        columnCount: 1,
        columnWidths: [],
      })),
    }) as unknown as WorkbookFile
  vi.stubGlobal('desktopApi', {
    selectWorkbooksForMerge: async () => [file('source-1'), file('source-2')],
    readWorkbookRange: async ({ sessionId, sheetId }: { sessionId: string; sheetId: string }) => {
      if (!sessions.has(sessionId)) throw new Error('Source session is closed')
      return {
        cells: Object.entries(source.snapshot.sheets[Number(sheetId)]!.cells).map(
          ([address, cell]) => ({
            row: parseRange(address).startRow,
            column: parseRange(address).startColumn,
            value: cell.formula
              ? Number(
                  worksheets[Number(sheetId)]!.querySelector(`c[r="${address}"] v`)!.textContent,
                )
              : cell.value,
            formula: cell.formula,
          }),
        ),
        merges: [],
        rows: [],
        indexingComplete: true,
        indexedThroughRow: 1,
      }
    },
    closeWorkbook: async (sessionId: string) => {
      sessions.delete(sessionId)
    },
  })
  return { f, sessions }
}

describe('Ribbon Merge Workbooks', () => {
  it('merge-workbooks imports all picked XLSX sheets with cached values and journals their additions', async () => {
    const { f, sessions } = await mergeFixture()
    await f.run('merge-workbooks')
    await vi.waitFor(() =>
      expect(f.messages.at(-1)).toBe(t('appMergeWorkbooksDone', { sheets: 6, files: 2 })),
    )
    const names = ['Data (2)', 'Other', 'My Sheet', 'Data (3)', 'Other (2)', 'My Sheet (2)']
    expect(f.workbook.getSheets().map((sheet) => sheet.getSheetName())).toEqual([
      'Data',
      'Total',
      ...names,
    ])
    const expected = [
      [[1], [10]],
      [[6], ['go']],
      [[5], [null]],
    ]
    for (const [index, name] of names.entries()) {
      const sheet = f.workbook.getSheetByName(name)!
      expect(sheet.getRange('A1:A2').getValues()).toEqual(expected[index % 3])
      expect(sheet.getRange('A2').getFormula()).toBe('')
      expect(toSaveSheetOps(f.state.editJournal)).toContainEqual({
        kind: 'add-sheet',
        sheetId: sheet.getSheetId(),
        name,
      })
      expect(toSaveEdits(f.state.editJournal)).toContainEqual(
        expect.objectContaining({
          sheetId: sheet.getSheetId(),
          row: 0,
          column: 0,
          value: expected[index % 3]![0]![0],
        }),
      )
    }
    expect(f.sheet().getRange('A1').getValue()).toBe(2)
    expect(sessions.size).toBe(0)
  })

  it('merge-workbooks restores the original sheets and save journal in one undo step', async () => {
    const { f } = await mergeFixture()
    await f.run('merge-workbooks')
    await vi.waitFor(() => expect(f.workbook.getSheets()).toHaveLength(8))
    await undo(f)
    expect(f.workbook.getSheets().map((sheet) => sheet.getSheetName())).toEqual(['Data', 'Total'])
    expect(toSaveSheetOps(f.state.editJournal)).toEqual([])
    expect(toSaveEdits(f.state.editJournal)).toEqual([])
  })

  it('merge-workbooks cancellation leaves the existing workbook unchanged', async () => {
    const f = fixture()
    f.select('A1')
    vi.stubGlobal('desktopApi', { selectWorkbooksForMerge: async () => [] })
    await f.run('merge-workbooks')
    expect(f.messages.at(-1)).toBe(t('appOpenCanceled'))
    expect(f.workbook.getSheets().map((sheet) => sheet.getSheetName())).toEqual(['Data', 'Total'])
    expect(toSaveSheetOps(f.state.editJournal)).toEqual([])
    expect(toSaveEdits(f.state.editJournal)).toEqual([])
  })
})
