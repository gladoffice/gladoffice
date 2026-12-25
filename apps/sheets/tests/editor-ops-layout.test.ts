// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Editor operations on an opened file through the shared executor
// (op-executor/execute-op.ts), the path both the AI dock and the ribbon take
// (sheets-agent.md, Editor operations): the live grid, the edit journal the save
// writes from, and Undo.
import { afterEach, describe, expect, it } from 'vitest'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { toSaveStructuralOps } from '../src/renderer/edit-journal-moves'
import { toSavePageSetupStates, toSaveSheetOps } from '../src/renderer/edit-journal'
import { collectDefinedNamesState } from '../src/renderer/univer-sync'
import { proposeOperations } from '../src/renderer/plan-operations'
import { en } from '../src/renderer/i18n/app/en'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
const fixture = () => {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  return f
}
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})
type Fixture = ReturnType<typeof ribbonOpsFixture>

const apply = async (f: Fixture, ...ops: WorkbookOperation[]) => {
  const outcome = await f.runOps(ops)
  await settle()
  return outcome
}
const undo = async (f: Fixture) => {
  await f.runtime.univerAPI.undo()
  await settle()
}
/** the core worksheet model, for what the facade does not expose (row/column visibility) */
const model = (f: Fixture) => f.sheet().getSheet()
const names = (f: Fixture) => f.workbook.getSheets().map((sheet) => sheet.getSheetName())
const column = (f: Fixture, a1: string) =>
  f
    .sheet()
    .getRange(a1)
    .getValues()
    .map((row) => row[0] ?? null)

describe('rows and columns', () => {
  it('delete_rows removes several rows from the grid and the save, and undo brings them back', async () => {
    const f = fixture()
    f.sheet()
      .getRange('B1:B5')
      .setValues([[1], [2], [3], [4], [5]])
    expect(await apply(f, { op: 'delete_rows', sheetId: 'data', row: 2, count: 2 })).toMatchObject({
      ok: true,
    })
    expect(column(f, 'B1:B3')).toEqual([1, 4, 5])
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([
      { sheetId: 'data', kind: 'remove-rows', index: 1, count: 2 },
    ])
    await undo(f)
    expect(column(f, 'B1:B5')).toEqual([1, 2, 3, 4, 5])
  })

  it('insert_cols on another sheet than the active one lands on that sheet', async () => {
    const f = fixture()
    f.sheet('total').getRange('B1').setValue('x')
    expect(
      await apply(f, { op: 'insert_cols', sheetId: 'total', column: 'A', count: 2 }),
    ).toMatchObject({ ok: true })
    expect(f.sheet('total').getRange('D1').getValue()).toBe('x')
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([
      { sheetId: 'total', kind: 'insert-cols', index: 0, count: 2 },
    ])
  })

  it('set_row_height converts points to pixels for the grid and journals the size', async () => {
    const f = fixture()
    await apply(f, { op: 'set_row_height', sheetId: 'data', row: 3, count: 2, heightPoints: 30 })
    expect(f.sheet().getRowHeight(2)).toBe(40)
    expect(f.sheet().getRowHeight(3)).toBe(40)
    // the file keeps points
    expect(toSaveStructuralOps(f.state.editJournal)).toEqual([
      { sheetId: 'data', kind: 'set-row-size', start: 2, end: 2, size: 30 },
      { sheetId: 'data', kind: 'set-row-size', start: 3, end: 3, size: 30 },
    ])
    await undo(f)
    expect(f.sheet().getRowHeight(2)).not.toBe(40)
  })

  it('set_col_width sets the pixel width for the grid and journals the size', async () => {
    const f = fixture()
    await apply(f, { op: 'set_col_width', sheetId: 'data', column: 'C', count: 1, widthPx: 150 })
    expect(f.sheet().getColumnWidth(2)).toBe(150)
    expect(toSaveStructuralOps(f.state.editJournal)).toContainEqual(
      expect.objectContaining({ sheetId: 'data', kind: 'set-col-size', start: 2, end: 2 }),
    )
    await undo(f)
    expect(f.sheet().getColumnWidth(2)).not.toBe(150)
  })

  it('set_rows_hidden hides and shows rows in the grid and the save', async () => {
    const f = fixture()
    await apply(f, { op: 'set_rows_hidden', sheetId: 'data', row: 2, count: 2, hidden: true })
    expect(model(f).getRowVisible(1)).toBe(false)
    expect(model(f).getRowVisible(2)).toBe(false)
    expect(toSaveStructuralOps(f.state.editJournal).at(-1)).toMatchObject({
      kind: 'set-rows-hidden',
      start: 1,
      end: 2,
      hidden: true,
    })
    await apply(f, { op: 'set_rows_hidden', sheetId: 'data', row: 2, count: 2, hidden: false })
    expect(model(f).getRowVisible(1)).toBe(true)
    expect(toSaveStructuralOps(f.state.editJournal).at(-1)).toMatchObject({
      kind: 'set-rows-hidden',
      hidden: false,
    })
    await undo(f)
    expect(model(f).getRowVisible(1)).toBe(false)
  })

  it('set_cols_hidden hides and shows columns in the grid and the save', async () => {
    const f = fixture()
    await apply(f, { op: 'set_cols_hidden', sheetId: 'data', column: 'B', count: 1, hidden: true })
    expect(model(f).getColVisible(1)).toBe(false)
    expect(toSaveStructuralOps(f.state.editJournal).at(-1)).toMatchObject({
      kind: 'set-cols-hidden',
      start: 1,
      end: 1,
      hidden: true,
    })
    await undo(f)
    expect(model(f).getColVisible(1)).toBe(true)
  })
})

describe('sheets', () => {
  it('delete_sheet removes the sheet for the grid and the save, and undo restores it', async () => {
    const f = fixture()
    expect(await apply(f, { op: 'delete_sheet', sheetId: 'total' })).toMatchObject({ ok: true })
    expect(names(f)).toEqual(['Data'])
    expect(f.state.editJournal.sheets.removed.has('total')).toBe(true)
    expect(toSaveSheetOps(f.state.editJournal)).toEqual([
      { kind: 'remove-sheet', sheetId: 'total' },
    ])
    await undo(f)
    expect(names(f)).toEqual(['Data', 'Total'])
    expect(toSaveSheetOps(f.state.editJournal)).toEqual([])
  })

  it('duplicate_sheet copies cells under the given name and journals a duplicate', async () => {
    const f = fixture()
    f.sheet().getRange('B2').setValue('kept')
    await apply(f, { op: 'duplicate_sheet', sheetId: 'data', name: 'Data copy' })
    expect(names(f)).toContain('Data copy')
    const copy = f.workbook.getSheets().find((sheet) => sheet.getSheetName() === 'Data copy')!
    expect(copy.getRange('B2').getValue()).toBe('kept')
    const added = [...f.state.editJournal.sheets.added.entries()]
    expect(added).toEqual([[copy.getSheetId(), { name: 'Data copy', sourceSheetId: 'data' }]])
    expect(toSaveSheetOps(f.state.editJournal)).toEqual([
      {
        kind: 'duplicate-sheet',
        sheetId: copy.getSheetId(),
        name: 'Data copy',
        sourceSheetId: 'data',
      },
    ])
  })

  it('a sheet a save cannot duplicate is refused in the grid with its reason', async () => {
    const f = fixture()
    const reason = 'Sheet "Data" carries slicers'
    Object.assign(f.state, { sheetCopyProblems: new Map([['data', reason]]) })
    const planned = proposeOperations(
      { ...f.executorContext(), univerRef: f.refs.univerRef } as never,
      [{ op: 'duplicate_sheet', sheetId: 'data' }],
      'test',
    )
    expect(planned).toEqual({ ok: false, error: reason })
    await f.runtime.univerAPI
      .executeCommand('sheet.command.copy-sheet', { subUnitId: 'data' })
      .catch(() => false)
    await settle()
    expect(names(f)).toEqual(['Data', 'Total'])
    expect(f.messages).toEqual([en.appDuplicateObjects])
  })

  it('a sheet is copied, or deleted, once the workbook has loaded', async () => {
    const f = fixture()
    const flags = Object.assign(f.state.flags, { preloadComplete: false, preloadRunning: true })
    const gridEdit = (id: string, subUnitId: string) =>
      f.runtime.univerAPI.executeCommand(id, { subUnitId }).catch(() => false)
    await gridEdit('sheet.command.copy-sheet', 'data')
    expect(f.messages).toEqual(['Loading Data for copy…'])
    await gridEdit('sheet.command.remove-sheet', 'total')
    const asked = apply(f, { op: 'duplicate_sheet', sheetId: 'data', name: 'Asked for' })
    await settle()
    expect(names(f)).toEqual(['Data', 'Total'])
    f.sheet().getRange('B9').setValue('loaded last')
    Object.assign(flags, { preloadComplete: true, preloadRunning: false })
    expect(await asked).toMatchObject({ ok: true })
    const copies = f.workbook.getSheets().slice(1)
    expect(names(f)).toHaveLength(3)
    expect(names(f)).toContain('Asked for')
    expect(copies.map((copy) => copy.getRange('B9').getValue())).toEqual(
      Array(2).fill('loaded last'),
    )
  })

  it('a workbook too large to load keeps its sheets from being copied, and one made here not', async () => {
    const f = fixture()
    Object.assign(f.state, { formulaMode: false })
    const refused = { ok: false, reason: en.appDuplicateNeedsFullLoad }
    expect(await apply(f, { op: 'duplicate_sheet', sheetId: 'data' })).toMatchObject(refused)
    const copy = (subUnitId: string) =>
      f.runtime.univerAPI
        .executeCommand('sheet.command.copy-sheet', { subUnitId })
        .catch(() => false)
    expect(await copy('data')).toBe(false)
    expect(f.messages).toEqual([en.appDuplicateNeedsFullLoad])
    await apply(f, { op: 'add_sheet', name: 'Made' })
    expect(await copy(f.workbook.getSheetByName('Made')!.getSheetId())).toBe(true)
    expect(names(f)).toHaveLength(4)
  })

  it('a deleted sheet back in a large workbook is read as it is seen, not taken as loaded', async () => {
    const f = fixture()
    Object.assign(f.state, { formulaMode: false })
    await apply(f, { op: 'delete_sheet', sheetId: 'total' })
    expect(f.state.flags.preloadComplete).toBe(true)
    await undo(f)
    expect(names(f)).toEqual(['Data', 'Total'])
    expect(f.state.flags.preloadComplete).toBe(false)
  })

  it('duplicate_sheet says that the copy shows its charts and pictures only once reopened', async () => {
    const f = fixture()
    expect(await apply(f, { op: 'duplicate_sheet', sheetId: 'total', name: 'Bare' })).toEqual({
      ok: true,
    })
    f.state.file.visuals.push({
      id: 'picture-1',
      sheetId: 'data',
      kind: 'image',
      drawingPath: 'xl/drawings/drawing1.xml',
      drawingIndex: 0,
      anchor: {
        fromRow: 0,
        fromColumn: 3,
        toRow: 10,
        toColumn: 8,
        fromRowOffset: 0,
        fromColumnOffset: 0,
        toRowOffset: 0,
        toColumnOffset: 0,
      },
    })
    expect(await apply(f, { op: 'duplicate_sheet', sheetId: 'data' })).toEqual({
      ok: true,
      notices: [`duplicate_sheet: ${en.appDuplicateVisuals}`],
    })
    expect(f.messages).toContain(en.appDuplicateVisuals)
  })

  it('Undo after duplicate_sheet removes the copy from the grid and the save', async () => {
    const f = fixture()
    await apply(f, { op: 'duplicate_sheet', sheetId: 'data', name: 'Data copy' })
    expect(names(f)).toEqual(['Data', 'Data copy', 'Total'])
    await undo(f)
    expect(names(f)).toEqual(['Data', 'Total'])
    expect(toSaveSheetOps(f.state.editJournal)).toEqual([])
  })

  it('move_sheet reorders the tabs for the grid and the save, and undo puts it back', async () => {
    const f = fixture()
    await apply(f, { op: 'move_sheet', sheetId: 'total', position: 1 })
    expect(names(f)).toEqual(['Total', 'Data'])
    expect(f.state.editJournal.sheets.orderDirty).toBe(true)
    await undo(f)
    expect(names(f)).toEqual(['Data', 'Total'])
  })

  it('set_sheet_hidden hides and shows a sheet for the grid and the save', async () => {
    const f = fixture()
    await apply(f, { op: 'set_sheet_hidden', sheetId: 'total', hidden: true })
    expect(f.sheet('total').isSheetHidden()).toBe(true)
    expect(f.state.editJournal.sheets.hidden.get('total')).toBe(true)
    await apply(f, { op: 'set_sheet_hidden', sheetId: 'total', hidden: false })
    expect(f.sheet('total').isSheetHidden()).toBe(false)
    expect(f.state.editJournal.sheets.hidden.get('total') ?? false).toBe(false)
  })
})

describe('defined names and page setup', () => {
  it('add_defined_name and delete_defined_name change the workbook names and mark the save', async () => {
    const f = fixture()
    expect(
      await apply(f, { op: 'add_defined_name', name: 'TaxRate', ref: 'Data!$A$1' }),
    ).toMatchObject({ ok: true })
    expect(f.workbook.getDefinedName('TaxRate')?.getFormulaOrRefString()).toBe('Data!$A$1')
    expect(f.state.editJournal.definedNames.dirty).toBe(true)
    expect(collectDefinedNamesState(f.runtime, f.state)?.names).toEqual([
      { name: 'TaxRate', formula: 'Data!$A$1' },
    ])
    await apply(f, { op: 'delete_defined_name', name: 'TaxRate' })
    expect(f.workbook.getDefinedName('TaxRate')).toBeNull()
    expect(collectDefinedNamesState(f.runtime, f.state)?.names).toEqual([])
  })

  it('Undo after add_defined_name removes the name from the workbook and the save', async () => {
    const f = fixture()
    await apply(f, { op: 'add_defined_name', name: 'TaxRate', ref: 'Data!$A$1' })
    await undo(f)
    expect(f.workbook.getDefinedName('TaxRate')).toBeNull()
    expect(collectDefinedNamesState(f.runtime, f.state)?.names ?? []).toEqual([])
  })

  it('add_defined_name refuses a name that is a cell and takes one spelled like a function', async () => {
    const f = fixture()
    const add = (name: string) => apply(f, { op: 'add_defined_name', name, ref: 'Data!$A$1' })
    expect(await add('AB12')).toMatchObject({ ok: false })
    expect(f.workbook.getDefinedNames()).toEqual([])
    expect(await add('Rate')).toMatchObject({ ok: true })
  })

  it('set_page_setup records every field the save writes, fit replacing scale', async () => {
    const f = fixture()
    await apply(f, {
      op: 'set_page_setup',
      sheetId: 'data',
      orientation: 'landscape',
      paperSize: 9,
      margins: 'narrow',
      printGridlines: true,
      printArea: 'A1:D20',
      header: { center: 'Report' },
      scale: 80,
    })
    const setup = () =>
      toSavePageSetupStates(f.state.editJournal).find((entry) => entry.sheetId === 'data')
    expect(setup()).toMatchObject({
      orientation: 'landscape',
      paperSize: 9,
      margins: 'narrow',
      printGridlines: true,
      printArea: 'A1:D20',
      header: { center: 'Report' },
      scale: 80,
      fitToPage: false,
    })
    await apply(f, { op: 'set_page_setup', sheetId: 'data', fitToWidth: 1 })
    expect(setup()).toMatchObject({ fitToWidth: 1, fitToHeight: 0, fitToPage: true })
  })
})
