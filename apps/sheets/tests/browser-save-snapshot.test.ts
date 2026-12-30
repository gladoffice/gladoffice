// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSave, type SaveContext } from '../src/renderer/save-actions'
import {
  createEditJournal,
  recordSetRangeValues,
  toSaveEdits,
  journalSize,
} from '../src/renderer/edit-journal'

import { selectWorkbookSnapshot } from '../src/web/snapshot-bytes'
import { t } from '../src/renderer/i18n/locale'
import { buildEditFixture } from './fixture-builder'
import { applyCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'

const saveWorkbookEdits = vi.fn()
const ORIGINAL_SESSION = '11111111-1111-4111-8111-111111111111'
const SNAPSHOT_SESSION = '22222222-2222-4222-8222-222222222222'
beforeEach(() => {
  saveWorkbookEdits.mockReset()
  Object.assign(globalThis, {
    window: { desktopApi: { saveWorkbookEdits } },
  })
})
function createContext() {
  const journal = createEditJournal()
  recordSetRangeValues(journal, 'sheet-1', { 0: { 0: { v: 'first' } } })
  const state = {
    editJournal: journal,
    filterOrigins: new Map(),
    recalc: { overlay: new Map() },
    flags: { preloadComplete: true },
    file: { sessionId: ORIGINAL_SESSION, sheets: [] },
  }
  const ctx: SaveContext = {
    univerRef: { current: null },
    lazyWorkbookRef: { current: state } as never,
    setMessage: vi.fn(),
  }
  return { ctx, state, journal }
}
const result = () => ({
  file: { sessionId: SNAPSHOT_SESSION, path: 'file-id', sha256: 'f'.repeat(64) },
})

describe('non-destructive browser spreadsheet save snapshots', () => {
  it('keeps later edits while a delayed worker save is in flight', async () => {
    let complete!: (value: ReturnType<typeof result>) => void
    saveWorkbookEdits.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve
        }),
    )
    const { ctx, state, journal } = createContext()
    const saving = handleSave(ctx)
    await vi.waitFor(() => expect(saveWorkbookEdits).toHaveBeenCalledOnce())
    expect(saveWorkbookEdits.mock.calls[0]![0].edits[0].value).toBe('first')
    recordSetRangeValues(journal, 'sheet-1', {
      0: { 0: { v: 'late same-cell edit' } },
      1: { 1: { v: 'late second cell' } },
    })
    complete(result())
    expect(await saving).toBe('saved')
    expect(ctx.lazyWorkbookRef.current).toBe(state)
    expect(toSaveEdits(journal).map((edit) => edit.value)).toEqual([
      'late same-cell edit',
      'late second cell',
    ])
  })
  it('repeated saves retain the original base and include the entire current journal', async () => {
    saveWorkbookEdits.mockResolvedValue(result())
    const { ctx, journal } = createContext()
    expect(await handleSave(ctx)).toBe('saved')
    recordSetRangeValues(journal, 'sheet-1', { 0: { 1: { v: 'second' } } })
    expect(await handleSave(ctx)).toBe('saved')
    expect(saveWorkbookEdits.mock.calls[1]![0].sessionId).toBe(ORIGINAL_SESSION)
    expect(
      saveWorkbookEdits.mock.calls[1]![0].edits.map((edit: { value: unknown }) => edit.value),
    ).toEqual(['first', 'second'])
  })
  it('leaves the live model and all edits intact on a failed save', async () => {
    saveWorkbookEdits.mockRejectedValue(new Error('Worker save failed'))
    const { ctx, state, journal } = createContext()
    expect(await handleSave(ctx)).toBe('failed')
    expect(ctx.lazyWorkbookRef.current).toBe(state)
    expect(toSaveEdits(journal)[0]!.value).toBe('first')
  })
  it('does not replace the editor when the second phase of a structural save fails', async () => {
    saveWorkbookEdits
      .mockResolvedValueOnce(result())
      .mockRejectedValueOnce(new Error('second phase failed'))
    const { ctx, state, journal } = createContext()
    journal.structuralOps.set('sheet-1', [{ kind: 'insert-rows', index: 0, count: 1 }])
    journal.tableAdds.push({
      sheetId: 'sheet-1',
      area: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 },
      name: 'AddedTable',
      columnNames: ['ColumnA'],
      bandedRows: true,
    })
    expect(await handleSave(ctx)).toBe('failed')
    expect(saveWorkbookEdits).toHaveBeenCalledTimes(2)
    expect(ctx.lazyWorkbookRef.current).toBe(state)
    expect(journal.structuralOps.get('sheet-1')).toHaveLength(1)
    expect(journal.tableAdds).toHaveLength(1)
  })
  it('keeps the journal after a successful two-phase structural snapshot', async () => {
    saveWorkbookEdits.mockResolvedValue(result())
    const { ctx, journal } = createContext()
    journal.structuralOps.set('sheet-1', [{ kind: 'insert-rows', index: 0, count: 1 }])
    journal.tableAdds.push({
      sheetId: 'sheet-1',
      area: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 },
      name: 'AddedTable',
      columnNames: ['ColumnA'],
      bandedRows: true,
    })
    expect(await handleSave(ctx)).toBe('saved')
    expect(saveWorkbookEdits).toHaveBeenCalledTimes(2)
    expect(journal.structuralOps.get('sheet-1')).toHaveLength(1)
  })
  it('exports original ZIP bytes after edit, save, and undo back to an empty journal', async () => {
    const original = {
      id: 'fixture',
      name: 'fixture.xlsx',
      bytes: await buildEditFixture(),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      lastModified: 1,
    }
    const { journal } = createContext()
    const edited = await applyCellEditsToXlsx(original.bytes, [
      { sheetName: 'Data', row: 0, column: 0, writeValue: true, cell: { value: 'saved edit' } },
    ])
    const serialized = { ...original, bytes: edited.buffer, lastModified: 2 }
    expect(selectWorkbookSnapshot(original, serialized, false).bytes).toEqual(
      new Uint8Array(edited.buffer),
    )
    journal.cells.clear()
    expect(journalSize(journal)).toBe(0)
    const undone = selectWorkbookSnapshot(original, serialized, journalSize(journal) === 0)
    expect(undone.bytes).toEqual(new Uint8Array(original.bytes))
    expect(undone.lastModified).toBe(1)
    expect(undone.bytes).not.toBe(original.bytes)
  })

  it('an empty journal saves the original file', async () => {
    const { ctx, journal } = createContext()
    journal.cells.clear()
    expect(await handleSave(ctx)).toBe('unchanged')
    expect(saveWorkbookEdits).not.toHaveBeenCalled()
  })
})

describe('the save request and its status', () => {
  const split = (journal: ReturnType<typeof createEditJournal>) => {
    journal.structuralOps.set('sheet-1', [{ kind: 'insert-rows', index: 0, count: 1 }])
    journal.tableAdds.push({
      sheetId: 'sheet-1',
      area: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 },
      name: 'AddedTable',
      columnNames: ['ColumnA'],
      bandedRows: true,
    })
  }

  it('only the first phase of a split save asks for its output as a session', async () => {
    saveWorkbookEdits.mockResolvedValue({})
    const { ctx } = createContext()
    expect(await handleSave(ctx)).toBe('saved')
    expect(saveWorkbookEdits.mock.calls[0]![0].reopen).toBeUndefined()

    saveWorkbookEdits.mockReset().mockResolvedValue(result())
    const second = createContext()
    split(second.journal)
    expect(await handleSave(second.ctx)).toBe('saved')
    expect(saveWorkbookEdits.mock.calls.map(([request]) => request.reopen)).toEqual([
      true,
      undefined,
    ])
    expect(saveWorkbookEdits.mock.calls[1]![0].sessionId).toBe(SNAPSHOT_SESSION)
  })

  it('a table on a new sheet is saved at once beside a column width, held only by moved lines', async () => {
    saveWorkbookEdits.mockResolvedValue({})
    const { ctx, journal } = createContext()
    const workbook = {
      getId: () => 'b',
      getSheets: () => [{ getSheetId: () => 'sheet-1' }],
      getSheetBySheetId: () => null,
    }
    const injector = { get: () => ({ getArrayFormulaRange: () => ({}) }) }
    const runtime = {
      univer: { __getInjector: () => injector },
      univerAPI: { getActiveWorkbook: () => workbook },
    }
    const save = () => handleSave({ ...ctx, univerRef: { current: runtime as never } }, true)
    split(journal)
    journal.sheets.added.set('sheet-1', { name: 'New' })
    saveWorkbookEdits.mockResolvedValueOnce({
      file: { sessionId: SNAPSHOT_SESSION, sheets: [{ id: 'sheet-2' }] },
    })
    expect(await save()).toBe('saved')
    expect(saveWorkbookEdits.mock.calls[1]![0].tableAdditions[0].sheetId).toBe('sheet-2')
    saveWorkbookEdits.mockClear()
    journal.structuralOps.set('sheet-1', [{ kind: 'set-col-size', start: 0, end: 0, size: 12 }])
    expect(await save()).toBe('saved')
    expect(saveWorkbookEdits).toHaveBeenCalledTimes(1)
    expect(saveWorkbookEdits.mock.calls[0]![0].tableAdditions).toHaveLength(1)
  })

  it('a save clears its "Saving N edit(s)" status once the bytes are ready', async () => {
    saveWorkbookEdits.mockResolvedValue({})
    const { ctx } = createContext()
    await handleSave(ctx)
    expect(vi.mocked(ctx.setMessage).mock.calls).toEqual([
      [t('appSavingEdits', { count: 1 })],
      [''],
    ])
  })

  it('a background capture shows no status, even when it fails', async () => {
    saveWorkbookEdits.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('worker died'))
    const { ctx } = createContext()
    expect(await handleSave(ctx, true)).toBe('saved')
    expect(await handleSave(ctx, true)).toBe('failed')
    expect(ctx.setMessage).not.toHaveBeenCalled()
  })
})
