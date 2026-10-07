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
import { buildEditFixture } from './fixture-builder'
import { applyCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'

const saveWorkbookEdits = vi.fn()
const ORIGINAL_SESSION = '11111111-1111-4111-8111-111111111111'
const SNAPSHOT_SESSION = '22222222-2222-4222-8222-222222222222'
beforeEach(() => {
  saveWorkbookEdits.mockReset()
  Object.assign(globalThis, {
    window: { gladofficeWeb: { snapshots: true }, desktopApi: { saveWorkbookEdits } },
  })
})
function createContext() {
  const journal = createEditJournal()
  recordSetRangeValues(journal, 'sheet-1', { 0: { 0: { v: 'first' } } })
  const openLazyWorkbook = vi.fn()
  const state = {
    editJournal: journal,
    recalc: { overlay: new Map() },
    flags: { preloadComplete: true },
    file: { sessionId: ORIGINAL_SESSION, needsSaveAs: false },
  }
  const ctx: SaveContext = {
    univerRef: { current: null },
    lazyWorkbookRef: { current: state } as never,
    openLazyWorkbook,
    stashViewRestore: vi.fn(),
    setMessage: vi.fn(),
  }
  return { ctx, state, journal, openLazyWorkbook }
}
const result = () => ({
  canceled: false,
  file: { sessionId: SNAPSHOT_SESSION, path: 'file-id', sha256: 'f'.repeat(64) },
  touchedEntries: ['xl/worksheets/sheet1.xml'],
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
    const { ctx, state, journal, openLazyWorkbook } = createContext()
    const saving = handleSave(ctx, 'save')
    await vi.waitFor(() => expect(saveWorkbookEdits).toHaveBeenCalledOnce())
    expect(saveWorkbookEdits.mock.calls[0]![0].edits[0].value).toBe('first')
    recordSetRangeValues(journal, 'sheet-1', {
      0: { 0: { v: 'late same-cell edit' } },
      1: { 1: { v: 'late second cell' } },
    })
    complete(result())
    expect((await saving).ok).toBe(true)
    expect(openLazyWorkbook).not.toHaveBeenCalled()
    expect(ctx.lazyWorkbookRef.current).toBe(state)
    expect(toSaveEdits(journal).map((edit) => edit.value)).toEqual([
      'late same-cell edit',
      'late second cell',
    ])
  })
  it('repeated saves retain the original base and include the entire current journal', async () => {
    saveWorkbookEdits.mockResolvedValue(result())
    const { ctx, journal, openLazyWorkbook } = createContext()
    expect((await handleSave(ctx, 'save')).ok).toBe(true)
    recordSetRangeValues(journal, 'sheet-1', { 0: { 1: { v: 'second' } } })
    expect((await handleSave(ctx, 'save')).ok).toBe(true)
    expect(saveWorkbookEdits.mock.calls[1]![0].sessionId).toBe(ORIGINAL_SESSION)
    expect(
      saveWorkbookEdits.mock.calls[1]![0].edits.map((edit: { value: unknown }) => edit.value),
    ).toEqual(['first', 'second'])
    expect(openLazyWorkbook).not.toHaveBeenCalled()
  })
  it('leaves the live model and all edits intact on a failed save', async () => {
    saveWorkbookEdits.mockRejectedValue(new Error('Worker save failed'))
    const { ctx, state, journal, openLazyWorkbook } = createContext()
    expect((await handleSave(ctx, 'save')).ok).toBe(false)
    expect(ctx.lazyWorkbookRef.current).toBe(state)
    expect(toSaveEdits(journal)[0]!.value).toBe('first')
    expect(openLazyWorkbook).not.toHaveBeenCalled()
  })
  it('does not replace the editor when the second phase of a structural save fails', async () => {
    saveWorkbookEdits
      .mockResolvedValueOnce(result())
      .mockRejectedValueOnce(new Error('second phase failed'))
    const { ctx, state, journal, openLazyWorkbook } = createContext()
    journal.structuralOps.set('sheet-1', [{ kind: 'insert-rows', index: 0, count: 1 }])
    journal.tableAdds.push({
      sheetId: 'sheet-1',
      area: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 },
      name: 'AddedTable',
      columnNames: ['ColumnA'],
      bandedRows: true,
    })
    expect((await handleSave(ctx, 'save')).ok).toBe(false)
    expect(saveWorkbookEdits).toHaveBeenCalledTimes(2)
    expect(openLazyWorkbook).not.toHaveBeenCalled()
    expect(ctx.lazyWorkbookRef.current).toBe(state)
    expect(journal.structuralOps.get('sheet-1')).toHaveLength(1)
    expect(journal.tableAdds).toHaveLength(1)
  })
  it('keeps the journal after a successful two-phase structural snapshot', async () => {
    saveWorkbookEdits.mockResolvedValue(result())
    const { ctx, journal, openLazyWorkbook } = createContext()
    journal.structuralOps.set('sheet-1', [{ kind: 'insert-rows', index: 0, count: 1 }])
    journal.tableAdds.push({
      sheetId: 'sheet-1',
      area: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 },
      name: 'AddedTable',
      columnNames: ['ColumnA'],
      bandedRows: true,
    })
    expect((await handleSave(ctx, 'save')).ok).toBe(true)
    expect(saveWorkbookEdits).toHaveBeenCalledTimes(2)
    expect(openLazyWorkbook).not.toHaveBeenCalled()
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
})
