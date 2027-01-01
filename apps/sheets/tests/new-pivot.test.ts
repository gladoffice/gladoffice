// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet-screen.md, A new PivotTable: slicers, Edit PivotTable and
// Refresh on one made since the file was opened, before and after a save.
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { CellValueType, ICommandService } from '@univerjs/core'
import { SortRangeCommand } from '@univerjs/sheets-sort'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readSheetFeatures } from '../src/renderer/ai/workbook-readers'
import { handleCreateSubtotal } from '../src/renderer/data-tools-actions'
import { installExtraFunctions } from '../src/renderer/formula-extra-functions'
import { t } from '../src/renderer/i18n/locale'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import type { PivotFieldPicker, SlicerUiState } from '../src/renderer/panel-models'
import {
  handleCreateSlicer,
  handleOpenSlicerPicker,
  handleRefreshAllPivots,
  handleRefreshPivot,
  handleSlicerToggle,
  pivotEditInitial,
  type PivotActionContext,
} from '../src/renderer/pivot-actions'
import { handleCreatePivot, handleEditPivotApply } from '../src/renderer/pivot-dialog-actions'
import {
  pivotDefinition,
  pivotDefinitionsOf,
  pivotSourceSheetId,
  sheetPivots,
} from '../src/renderer/sheet-pivots'
import { editWorkbook, madeWorkbook } from './helpers/edit-workbook'
import { InProcessWorker } from './helpers/in-process-worker'
import { computeWorkbook } from './helpers/univer-formulas'
import { settle } from './ribbon-ops-harness'

const client = new XlsxWorkerClient({
  workerFactory: () => new InProcessWorker() as unknown as Worker,
  timeoutMs: 60_000,
})
afterAll(() => client.dispose())
let f: Awaited<ReturnType<typeof editWorkbook>>
afterEach(() => f.dispose())

let slicers: readonly SlicerUiState[]
let messages: string[]
let pickers: PivotFieldPicker[]
let ctx: PivotActionContext

/** Sum of Sales by Region, made at F1 of the sheet that holds its source, A1:C5. */
beforeEach(async () => {
  f = await editWorkbook(client, madeWorkbook())
  ;[slicers, messages, pickers] = [[], [], []]
  ctx = {
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    pivotEditContextRef: { current: null },
    get slicers() {
      return slicers
    },
    setSlicers: (update) => void (slicers = update(slicers)),
    timelines: [],
    setTimelines: () => {},
    openFieldPicker: (_kind, picker) => void pickers.push(picker),
    setMessage: (message) => void messages.push(message),
    setPendingEdits: () => {},
    refreshLazyVisuals: () => {},
  }
  f.ribbon.pivotContext = () => ctx
  f.worksheet.getRange('A1:C5').setValues([
    ['Region', 'Rep', 'Sales'],
    ['East', 'Ann', 1],
    ['East', 'Bob', 2],
    ['West', 'Ann', 4],
    ['West', 'Cy', 8],
  ])
  await f.runOps([
    {
      op: 'add_pivot',
      sheetId: 'data',
      sourceRange: 'A1:C5',
      targetCell: 'F1',
      rowFields: ['Region'],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  ])
  await settle()
  expect(cells('F1:G4').at(-1)?.[1]).toBe(15)
})

it('Create and Refresh refuse a partially loaded PivotTable source', () => {
  f.select('F2')
  const { initial } = pivotEditInitial(ctx)!
  f.worksheet.getSheet().setRowCount(10_001)
  f.state.flags.preloadComplete = false
  const message = t('appPivotNeedsFullLoad')
  expect(handleRefreshPivot(ctx)).toBe(message)
  expect(
    handleCreatePivot(ctx, {
      ...initial,
      sourceRange: 'A1:C10001',
      targetCell: 'J1',
      groupings: [],
      labelFilters: [],
      valueFilters: [],
    }),
  ).toBe(message)
  expect(cells('J1')).toEqual([[null]])
})

it('a date with a custom number format has a member in the new pivot cache', async () => {
  f.worksheet.getRange('J1:K2').setValues([
    ['Day', 'Sales'],
    [45292, 7],
  ])
  f.worksheet.getRange('J2').setNumberFormat('yyyy-mm-dd')
  await f.runOps([
    {
      op: 'add_pivot',
      sheetId: 'data',
      sourceRange: 'J1:K2',
      targetCell: 'M1',
      rowFields: ['Day'],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  ])
  const { parts } = await f.saved()
  expect(parts['xl/pivotCache/pivotCacheDefinition2.xml']).toMatch(
    /<cacheField name="Day" numFmtId="[1-9]\d*"><sharedItems[^>]*><d v="2024-01-01T00:00:00"\/>/,
  )
  // the cell has the date itself
  expect(f.worksheet.getRange('M2').getRawValues()).toEqual([[45292]])
  expect(f.worksheet.getRange('M2').getNumberFormats()).toEqual([['yyyy-mm-dd']])
  expect(parts['xl/pivotCache/pivotCacheRecords2.xml']).toContain('<r><x v="0"/><n v="7"/></r>')
})

it('a date counted in Rows and a number formatted as a date later keep their cache members', async () => {
  f.worksheet.getRange('J1:K3').setValues([
    ['Day', 'Due'],
    [45292, 45300],
    [45293, 45301],
  ])
  f.worksheet.getRange('J2:J3').setNumberFormat('yyyy-mm-dd')
  expect(
    handleCreatePivot(ctx, {
      sourceRange: 'J1:K3',
      targetCell: 'M1',
      rowFieldIndices: [0, 1],
      colFieldIndices: [],
      groupings: [],
      labelFilters: [],
      valueFilters: [],
      values: [{ fieldIndex: 0, agg: 'count' }],
    }),
  ).toBeNull()
  f.worksheet.getRange('K2:K3').setNumberFormat('yyyy-mm-dd')
  const { parts } = await f.saved()
  expect(parts['xl/pivotCache/pivotCacheRecords2.xml']).toContain(
    '<r><x v="0"/><x v="0"/></r><r><x v="1"/><x v="1"/></r>',
  )
})

const cells = (a1: string) => f.worksheet.getRange(a1).getValues()
const slicer = async () => {
  await handleOpenSlicerPicker(ctx)
  expect(messages.at(-1) ?? '', 'the picker opens').toBe('')
  expect(handleCreateSlicer(ctx, pickers.at(-1)!, pickers.at(-1)!.fields[0]!.field)).toBeNull()
  return slicers.at(-1)!
}
/** the file's pivots as a reader finds them: area, source, and the members shown per row field */
async function saved() {
  const { parts } = await f.saved()
  return Object.keys(parts)
    .filter((name) => /^xl\/pivotTables\/[^/]+\.xml$/.test(name))
    .map((name) => {
      const cache = /pivotCacheDefinition\d+\.xml/.exec(
        parts[name.replace('pivotTables/', 'pivotTables/_rels/') + '.rels']!,
      )![0]
      const pivot = parsePivotDefinition(parts[name]!, parts[`xl/pivotCache/${cache}`]!)
      return {
        at: pivot.outputRef,
        source: `${pivot.sourceSheet}!${pivot.sourceRef}`,
        rows: pivot.rowFields.map((field) =>
          pivot.fieldItems[field]!.filter((item) => item.x !== null && !item.hidden).map(
            (item) => pivot.fields[field]!.sharedItems[item.x!],
          ),
        ),
      }
    })
}

it('Subtotal beside a PivotTable or in its source is refused before it writes', async () => {
  const refused = async () => {
    const before = cells('A1:C9')
    f.select('A1:C5')
    const dialog = handleCreateSubtotal(f.data, { groupCol: 0, valueCol: 2, agg: 'sum' })
    const { ok } = await f.runOps([
      {
        op: 'subtotal',
        sheetId: 'data',
        range: 'A1:C5',
        groupBy: 'A',
        columns: ['C'],
        function: 'sum',
      },
    ])
    expect(cells('A1:C9')).toEqual(before)
    return { dialog, op: ok }
  }
  const [pivot] = f.state.editJournal.pivotAdds
  f.state.editJournal.pivotAdds[0] = { ...pivot!, sourceSheetId: 'total' }
  expect(await refused()).toEqual({ dialog: t('appPivotSheetNoStructural'), op: false })
  f.state.editJournal.pivotAdds[0] = { ...pivot!, sheetId: 'total' }
  expect(await refused()).toEqual({ dialog: t('appPivotSourceStays'), op: false })
  f.messages.length = 0
  const range = { startRow: 1, endRow: 1, startColumn: 0, endColumn: 2 }
  await f.command('sheet.command.insert-range-move-down', { range })
  const row = (at: number) => ({ startRow: at, endRow: at, startColumn: 0, endColumn: 25 })
  await f.command('sheet.command.move-rows', { range: row(1), fromRange: row(1), toRange: row(4) })
  expect(f.messages).toEqual(Array(2).fill(t('appPivotSourceStays')))
  expect(cells('A2:C2')).toEqual([['East', 'Ann', 1]])
})

it('Delete, Clear All and Sort leave the cells of a PivotTable, and a whole one can be cleared', async () => {
  const before = cells('F1:G4')
  f.runtime.univer.__getInjector().get(ICommandService).registerCommand(SortRangeCommand)
  const over = async (id: string, ...addresses: string[]) => {
    f.messages.length = 0
    const ranges = addresses.map((address) => f.worksheet.getRange(address).getRange())
    const orderRules = [{ colIndex: 6, type: 'desc' }]
    await f.command(id, id.endsWith('sort-range') ? { range: ranges[0], orderRules } : { ranges })
    return f.messages.at(-1)
  }
  const refusal = t('appPivotCellNoEdit')
  expect(await over('sheet.command.clear-selection-content', 'J1:J2', 'E3:F9')).toBe(refusal)
  expect(await over('sheet.command.clear-selection-all', 'G2')).toBe(refusal)
  expect(await over('sheet.command.sort-range', 'F1:G4')).toBe(refusal)
  // what the Delete key runs
  f.select('F3')
  await f.command('sheet.command.clear-selection-content')
  expect(f.messages.at(-1)).toBe(refusal)
  expect(cells('F1:G4')).toEqual(before)
  expect(await over('sheet.command.clear-selection-content', 'E1:H9')).toBeUndefined()
  expect(
    cells('F1:G4')
      .flat()
      .every((value) => value === null),
  ).toBe(true)
})

it('a PivotTable reads its source sheet by any name, not the sheet that took the old one', async () => {
  // the same as one of the file, whose definition keeps the file's name
  const [path] = sheetPivots(f.state, 'data').map((pivot) => pivot.path)
  f.state.pivotDefinitions.set('xl/pivotTables/pivotTable1.xml', pivotDefinition(f.state, path!)!)
  const rename = (subUnitId: string, name: string) =>
    f.command('sheet.command.set-worksheet-name', { subUnitId, name })
  await rename('data', 'Sales 2026')
  await rename('total', 'Data')
  f.worksheet.getRange('C5').setValue(9)
  f.select('F2')
  expect(handleRefreshPivot(ctx)).toBeNull()
  expect(cells('F2:G4').map((row) => row[1])).toEqual([3, 13, 16])
  messages.length = 0
  const { id, members } = await slicer()
  handleSlicerToggle(ctx, id, members[0]!.member)
  expect(cells('F2:G3').map((row) => row[1])).toEqual([13, 13])
  expect(pivotSourceSheetId(f.state, 'xl/pivotTables/pivotTable1.xml')).toBe('data')
  expect(readSheetFeatures(f.refs, 'data')).toContain(' source=Sales 2026!A1:C5 ')
})

const secondPivot = async () => {
  await f.runOps([
    {
      op: 'add_pivot',
      sheetId: 'data',
      sourceRange: 'A1:C5',
      targetCell: 'J1',
      rowFields: ['Region'],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  ])
  await settle()
  f.select('J2')
}

describe('a number and a text code that looks like it', () => {
  const code = { v: '007', t: CellValueType.STRING }
  const raw = (a1: string) => f.worksheet.getRange(a1).getRawValues()
  /** the members of the saved cache, a number as a number, and the member of each record */
  const cache = async () => {
    const { parts } = await f.saved()
    const [items] = /<sharedItems[^]*?<\/sharedItems>/.exec(
      parts['xl/pivotCache/pivotCacheDefinition2.xml']!,
    )!
    const records = parts['xl/pivotCache/pivotCacheRecords2.xml']!
    return [
      [...items.matchAll(/<([sn]) v="([^"]*)"/g)].map(([, kind, v]) => (kind === 'n' ? +v! : v)),
      [...records.matchAll(/<r><x v="(\d)"/g)].map(([, at]) => at).join(''),
    ]
  }

  it('Refresh parts a new text 007 from 7, whatever format 7 has since', async () => {
    f.worksheet.getRange('A2:A3').setValues([[7], [7]])
    await secondPivot()
    f.worksheet.getRange('A2').setNumberFormat('000')
    f.worksheet.getRange('A3').setValue(code)
    for (const _again of [1, 2]) {
      expect(handleRefreshPivot(ctx)).toBeNull()
      expect(raw('J2:K5')).toEqual([
        [7, 1],
        ['West', 12],
        ['007', 2],
        [expect.any(String), 15],
      ])
    }
    expect(await cache()).toEqual([[7, 'West', '007'], '0211'])
    messages.length = 0
    const { id, members } = await slicer()
    handleSlicerToggle(ctx, id, members[0]!.member)
    expect(raw('K2:K4').flat()).toEqual([12, 2, 14])
  })

  it.each([
    ['0.00', 'General', '7.00'],
    ['000', 'General', '007'],
    ['General', '000', '7'],
  ])('equal numbers shown as %s and %s are one member', async (first, second, label) => {
    f.worksheet.getRange('A2:A3').setValues([[7], [7]])
    f.worksheet.getRange('A2').setNumberFormat(first)
    f.worksheet.getRange('A3').setNumberFormat(second)
    await secondPivot()
    expect((await slicer()).members.map((member) => member.label)).toEqual([label, 'West'])
    f.worksheet.getRange('A3').setNumberFormat('0.0')
    expect(handleRefreshPivot(ctx)).toBeNull()
    expect(raw('J2:K4').slice(0, 2)).toEqual([
      [7, 3],
      ['West', 12],
    ])
    expect(await cache()).toEqual([[7, 'West'], '0011'])
  })

  it('two numbers that are shown alike are two members', async () => {
    f.worksheet
      .getRange('A2:A3')
      .setValues([[7.04], [7]])
      .setNumberFormat('0.0')
    await secondPivot()
    for (const _again of [1, 2]) {
      expect(raw('J2:K4').slice(0, 2)).toEqual([
        [7, 2],
        [7.04, 1],
      ])
      expect(handleRefreshPivot(ctx)).toBeNull()
    }
    expect(await cache()).toEqual([[7, 7.04, 'West'], '1022'])
  })

  it('a slicer that hides 7 still does when one of its cells becomes the text 007', async () => {
    f.worksheet
      .getRange('A2:A3')
      .setValues([[7], [7]])
      .setNumberFormat('000')
    await secondPivot()
    const { id, members } = await slicer()
    handleSlicerToggle(ctx, id, members[0]!.member)
    f.worksheet.getRange('A3').setValue(code)
    expect(handleRefreshPivot(ctx)).toBeNull()
    expect(raw('J2:K4')).toEqual([
      ['West', 12],
      ['007', 2],
      [expect.any(String), 14],
    ])
  })
})

it('members that differ only in case are one, on screen, after Refresh and in the records', async () => {
  f.worksheet.getRange('A3').setValue('EAST')
  await secondPivot()
  const shown = [
    ['East', 3],
    ['West', 12],
    [expect.any(String), 15],
  ]
  expect(cells('J2:K4')).toEqual(shown)
  f.select('J2')
  expect(handleRefreshPivot(ctx)).toBeNull()
  expect(cells('J2:K4')).toEqual(shown)
  const { parts } = await f.saved()
  const records = Object.keys(parts).filter((name) => name.includes('pivotCacheRecords'))
  expect(records.filter((name) => name.endsWith('.xml'))).toHaveLength(2)
  for (const name of records)
    expect([...parts[name]!.matchAll(/<r><x v="(\d)"/g)].map(([, at]) => at)).toEqual([
      '0',
      '0',
      '1',
      '1',
    ])
})

it.each(['new', "the file's"])(
  'a PivotTable is not laid over the report filters of another one: %s',
  async (whose) => {
    const add = (targetCell: string, more = {}) =>
      f.runOps([
        {
          op: 'add_pivot',
          sheetId: 'data',
          sourceRange: 'A1:C5',
          targetCell,
          rowFields: ['Region'],
          values: [{ field: 'Sales', agg: 'sum' }],
          ...more,
        },
      ])
    expect((await add('F20', { pageFields: [{ field: 'Rep' }] })).ok).toBe(true)
    const { editJournal, file, pivotDefinitions } = f.state
    if (whose !== 'new') {
      const { path, outputRef, name } = sheetPivots(f.state, 'data')[1]!
      const [sheet] = file.sheets
      const own = { path: 'xl/pivotTables/pivotTable1.xml', cachePath: null, outputRef, name }
      pivotDefinitions.set(own.path, pivotDefinition(f.state, path)!)
      editJournal.pivotAdds.pop()
      Object.assign(sheet!, { pivotTables: [own], pivotRanges: [] })
    }
    // its body begins in row 22; F20:G20 is the filter
    expect((await add('G17')).ok).toBe(false)
    expect(cells('F20')).toEqual([['Rep']])
    expect((await add('H17')).ok).toBe(true)
  },
)

describe('a PivotTable laid out anew', () => {
  /** the rows by one field, with the Sum of Sales or with that and the Count */
  const edit = (field: number, ...aggs: string[]) => {
    f.select('F2')
    const { sourceRange } = pivotEditInitial(ctx)!
    return handleEditPivotApply(ctx, {
      sourceRange,
      rowFieldIndices: [field],
      colFieldIndices: [],
      groupings: [],
      labelFilters: [],
      valueFilters: [],
      values: aggs.map((agg) => ({ fieldIndex: 2, agg })),
      targetCell: 'F1',
    } as never)
  }

  it('leaves the cells beside it that neither layout has', () => {
    expect(edit(1, 'sum')).toBeNull()
    expect(cells('F5:G5')[0]![1]).toBe(15)
    f.worksheet.getRange('H5').setValue('mine')
    // a column more and a row less: F1:G5 becomes F1:H4
    expect(edit(0, 'sum', 'count')).toBeNull()
    expect(cells('F4:H5')).toEqual([
      ['Grand Total', 15, 4],
      [null, null, 'mine'],
    ])
  })

  it('is refused over a formula that shows an empty text', async () => {
    const formula = '=IF(A3="East","","X")'
    f.worksheet.getRange('H3').setValue({ f: formula, v: '' })
    f.worksheet.getRange('F5').setValue({ f: formula, v: '' })
    await settle()
    const before = cells('F1:H5')
    expect(edit(0, 'sum', 'count')).toBe(t('appPivotRelayoutOverlap'))
    f.worksheet.getRange('A5').setValue('North')
    f.select('F2')
    expect(handleRefreshPivot(ctx)).toBe(t('appPivotGrowConflict'))
    expect(cells('F1:H5')).toEqual(before)
    expect(['H3', 'F5'].map((at) => f.worksheet.getRange(at).getFormulas()[0]![0])).toEqual([
      formula,
      formula,
    ])
  })
})

describe('a PivotTable with a column field', () => {
  const addAt = async (targetCell: string, columnField: string | string[] = 'Rep') => {
    const { ok } = await f.runOps([
      {
        op: 'add_pivot',
        sheetId: 'data',
        sourceRange: 'A1:C5',
        targetCell,
        rowFields: ['Region'],
        columnField,
        values: [{ field: 'Sales', agg: 'sum' }],
      },
    ] as never)
    expect(ok).toBe(true)
    await settle()
    f.select(targetCell)
    messages.length = 0
  }
  /** the saved PivotTable in the place of the new one, as after the file is opened again */
  const reopen = async () => {
    const { parts } = await f.saved()
    const path = 'xl/pivotTables/pivotTable2.xml'
    const cachePath = 'xl/pivotCache/pivotCacheDefinition2.xml'
    const definition = parsePivotDefinition(parts[path]!, parts[cachePath]!)
    const { outputRef, name } = definition
    f.state.editJournal.pivotAdds.length = 0
    f.state.pivotDefinitions.set(path, definition)
    const pivotTables = [{ path, cachePath, outputRef, name }]
    Object.assign(f.state.file.sheets[0]!, { pivotTables, pivotRanges: [] })
  }
  const total = 'Grand Total'
  const CAPTIONS = ['Sum of Sales', 'Rep', null, null, null, null]
  const WHOLE = [
    CAPTIONS,
    ['Region', 'Ann', 'Bob', 'Cy', total, null],
    ['East', 1, 2, null, 3, null],
    ['West', 4, null, 8, 12, null],
    [total, 5, 2, 8, 15, null],
    Array(6).fill(null),
  ]

  it.each(['new', "the file's"])(
    'is filtered by a slicer of either field and shown whole again: %s',
    async (whose) => {
      await addAt('J1')
      if (whose !== 'new') await reopen()
      expect(cells('J1:O6')).toEqual(WHOLE)
      const region = await slicer()
      handleSlicerToggle(ctx, region.id, region.members[0]!.member)
      expect(messages.at(-1)).toBe(t('appSlicerApplied', { name: 'Region' }))
      expect(cells('J1:O5')).toEqual([
        WHOLE[0],
        WHOLE[1],
        WHOLE[3],
        [total, 4, null, 8, 12, null],
        Array(6).fill(null),
      ])
      handleSlicerToggle(ctx, region.id, region.members[0]!.member)
      expect(cells('J1:O6')).toEqual(WHOLE)
      messages.length = 0
      const rep = await slicer()
      expect(rep.fieldName).toBe('Rep')
      handleSlicerToggle(ctx, rep.id, rep.members[0]!.member)
      expect(cells('J1:O5')).toEqual([
        CAPTIONS,
        ['Region', 'Bob', 'Cy', total, null, null],
        ['East', 2, null, 2, null, null],
        ['West', null, 8, 8, null, null],
        [total, 2, 8, 10, null, null],
      ])
      expect(sheetPivots(f.state, 'data').at(-1)!.outputRef).toBe('J1:M5')
      // the harness saves over the file it opened, which has no PivotTable
      if (whose !== 'new') return
      const { parts } = await f.saved()
      const file = parsePivotDefinition(
        parts['xl/pivotTables/pivotTable2.xml']!,
        parts['xl/pivotCache/pivotCacheDefinition2.xml']!,
      )
      expect([file.outputRef, file.firstDataRow]).toEqual(['J1:M5', 2])
      expect(file.colLines.map(({ t: kind, members }) => [kind, ...members])).toEqual([
        ['data', 1],
        ['data', 2],
        ['grand', 0],
      ])
    },
  )

  it.each(['new', "the file's"])(
    'takes a new member at Refresh, unless a cell beside it is in use: %s',
    async (whose) => {
      await addAt('J1')
      if (whose !== 'new') await reopen()
      f.worksheet.getRange('A5:C5').setValues([['West', 'Dan', 9]])
      // beside the captions, where the PivotTable itself writes nothing
      f.worksheet.getRange('O1').setValue('mine')
      const before = cells('J1:O6')
      expect(handleRefreshPivot(ctx)).toBe(t('appPivotGrowConflict'))
      expect(cells('J1:O6')).toEqual(before)
      f.worksheet.getRange('O1').setValue({ v: null })
      expect(handleRefreshPivot(ctx)).toBeNull()
      expect(cells('J1:O5')).toEqual([
        CAPTIONS,
        ['Region', 'Ann', 'Bob', 'Cy', 'Dan', total],
        ['East', 1, 2, null, null, 3],
        ['West', 4, null, null, 9, 13],
        [total, 5, 2, null, 9, 16],
      ])
    },
  )

  it('keeps the message with two of them', async () => {
    f.worksheet.getRange('D1:D5').setValues([['Year'], [1], [1], [2], [2]])
    const { ok } = await f.runOps([
      {
        op: 'add_pivot',
        sheetId: 'data',
        sourceRange: 'A1:D5',
        targetCell: 'J1',
        rowFields: ['Region'],
        columnField: ['Year', 'Rep'],
        values: [{ field: 'Sales', agg: 'sum' }],
      },
    ] as never)
    expect(ok).toBe(true)
    f.select('J1')
    const before = cells('J1:R8')
    const { id, members } = await slicer()
    handleSlicerToggle(ctx, id, members[0]!.member)
    expect(messages.at(-1)).toBe(t('appPivotGrowUnsupported'))
    expect(cells('J1:R8')).toEqual(before)
  })
})

it('Refresh All leaves out a PivotTable whose sheet was deleted', async () => {
  await f.runOps([
    {
      op: 'add_pivot',
      sheetId: 'data',
      targetSheetId: 'total',
      sourceRange: 'A1:C5',
      targetCell: 'F1',
      rowFields: ['Rep'],
      values: [{ field: 'Sales', agg: 'sum' }],
    },
  ])
  await settle()
  // the harness leaves the file's second sheet out of the list
  const [data] = f.state.file.sheets
  ;(f.state.file.sheets as unknown[]).push({ ...data!, id: 'total', name: 'Other' })
  expect(sheetPivots(f.state, 'total')).toHaveLength(1)
  await f.command('sheet.command.remove-sheet', { subUnitId: 'total' })
  f.worksheet.getRange('C5').setValue(9)
  expect(handleRefreshAllPivots(ctx)).toBeNull()
  expect(messages.at(-1)).toBe(t('appPivotsRefreshed', { count: 1 }))
  expect(cells('G4')).toEqual([[16]])
})

describe.each([
  ['before a save', false],
  ['after a save', true],
])('%s', (_when, first) => {
  beforeEach(async () => {
    if (first) await f.saved()
    f.select('F2')
    messages.length = 0
  })

  it('a slicer on a new PivotTable filters it, on screen and in the file', async () => {
    const { id, members } = await slicer()
    expect(members.map(({ label }) => label)).toEqual(['East', 'West'])
    handleSlicerToggle(ctx, id, members[0]!.member)
    expect(cells('F2:G4').map((row) => row[1] ?? null)).toEqual([12, 12, null])
    expect(await saved()).toEqual([{ at: 'F1:G3', source: 'Data!A1:C5', rows: [['West']] }])
  })

  it('Edit PivotTable lays a new PivotTable out anew, and the file has it once', async () => {
    const seed = pivotEditInitial(ctx)
    expect(seed?.initial, messages.join()).toMatchObject({ rowFieldIndices: [0], targetCell: 'F1' })
    expect(
      handleEditPivotApply(ctx, {
        sourceRange: seed!.sourceRange,
        rowFieldIndices: [1],
        colFieldIndices: [],
        groupings: [],
        labelFilters: [],
        valueFilters: [],
        values: [{ fieldIndex: 2, agg: 'max' }],
        targetCell: 'F1',
      } as never),
    ).toBeNull()
    expect(cells('F2:G5').map((row) => row[1])).toEqual([4, 2, 8, 8])
    expect(await saved()).toEqual([
      { at: 'F1:G5', source: 'Data!A1:C5', rows: [['Ann', 'Bob', 'Cy']] },
    ])
  })

  it.each(['dialog', 'assistant'])(
    'after Edit PivotTable its slicer shows what is shown, or goes with its field: %s',
    async (door) => {
      const edit = async (field: number) => {
        if (door === 'dialog') {
          const seed = pivotEditInitial(ctx)!
          return handleEditPivotApply(ctx, {
            sourceRange: seed.sourceRange,
            rowFieldIndices: [field],
            colFieldIndices: [],
            groupings: [],
            labelFilters: [],
            valueFilters: [],
            values: [{ fieldIndex: 2, agg: 'sum' }],
            targetCell: 'F1',
          } as never)
        }
        const op = {
          op: 'edit_pivot',
          sheetId: 'data',
          cell: 'F2',
          rowFields: [['Region', 'Rep'][field]!],
          values: [{ field: 'Sales', agg: 'sum' }],
        } as const
        const context = {
          ...f.executorContext(), // a copy, as the App's
          pivotContext: () => ({ ...ctx }),
        }
        const plan = planFromOps([op as never], f.workbook, 'Edit')
        const { ok } = await applyChangePlan(plan, context, { userFacing: true })
        return ok ? null : 'refused'
      }
      const { id, members } = await slicer()
      handleSlicerToggle(ctx, id, members[0]!.member)
      const filtered = slicers
      await settle()
      expect(await edit(0)).toBeNull()
      expect(cells('F2:G4').map((row) => row[1])).toEqual([3, 12, 15])
      expect(slicers.map(({ selected }) => selected)).toEqual([[0, 1]])
      await settle()
      await f.command('univer.command.undo')
      expect(slicers).toEqual(filtered)
      await f.command('univer.command.redo')
      expect(await edit(1)).toBeNull()
      expect(slicers).toEqual([])
    },
  )

  it('Refresh of a new PivotTable takes a region its source has since', async () => {
    f.worksheet.getRange('A5:C5').setValues([['North', 'Cy', 8]])
    expect(handleRefreshPivot(ctx)).toBeNull()
    expect(cells('F2:G5')).toEqual([
      ['East', 3],
      ['West', 4],
      ['North', 8],
      [expect.any(String), 15],
    ])
    expect(await saved()).toEqual([
      { at: 'F1:G5', source: 'Data!A1:C5', rows: [['East', 'West', 'North']] },
    ])
  })

  it('Undo takes the slicer back, then the PivotTable, which no command finds any more', async () => {
    const { id, members } = await slicer()
    handleSlicerToggle(ctx, id, members[0]!.member)
    await settle()
    await f.command('univer.command.undo')
    expect(await saved()).toEqual([{ at: 'F1:G4', source: 'Data!A1:C5', rows: [['East', 'West']] }])
    await f.command('univer.command.undo')
    expect(await saved()).toEqual([])
    expect(pivotEditInitial(ctx)).toBeNull()
    await f.command('univer.command.redo')
    expect(pivotEditInitial(ctx)).not.toBeNull()
  })

  it('GETPIVOTDATA reads a new PivotTable', async () => {
    const output = Object.fromEntries(
      cells('F1:G4').flatMap(([label, value], row) => [
        [`F${row + 1}`, label],
        [`G${row + 1}`, value],
      ]),
    )
    const formulas = {
      J1: '=GETPIVOTDATA("Sales",F1,"Region","West")',
      J2: '=GETPIVOTDATA("Sales",J9)',
    }
    const book = await computeWorkbook(
      { data: { cells: { ...output, ...formulas } } },
      (runtime) => [
        installExtraFunctions(runtime, {
          path: () => null,
          pivots: (sheetId) => pivotDefinitionsOf(f.state, sheetId),
        }),
      ],
    )
    expect([book.value('data', 'J1'), book.value('data', 'J2')]).toEqual([12, '#REF!'])
    book.dispose()
  })

  it('the assistant is told of a new PivotTable', () => {
    expect(readSheetFeatures(f.refs, 'data')).toContain(
      '- F1:G4: rows[Region] cols[] values[Sum of Sales] source=Data!A1:C5 (recomputable)',
    )
  })

  it('a new PivotTable refuses a cut and a sheet copy', async () => {
    f.messages.length = 0
    f.select('A1')
    await f.command('sheet.command.insert-row-after')
    await f.command('sheet.command.copy-sheet')
    expect(f.messages).toEqual([t('appPivotSheetNoStructural'), t('appPivotSheetNoDuplicate')])
    const outcome = await f.runOps([{ op: 'insert_rows', sheetId: 'data', row: 2, count: 1 }])
    expect(outcome.ok).toBe(false)
    expect(cells('F4:G4')[0]![1]).toBe(15)
    expect(await saved()).toEqual([{ at: 'F1:G4', source: 'Data!A1:C5', rows: [['East', 'West']] }])
  })
})
