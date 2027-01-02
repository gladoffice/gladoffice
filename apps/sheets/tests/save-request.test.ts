// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The save request handleSave builds: no recalculated value (docs/spec/editors/spreadsheet.md,
 * Formula results in the saved file).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { handleSave, type SaveContext } from '../src/renderer/save-actions'
import { createEditJournal, recordSetRangeValues } from '../src/renderer/edit-journal'
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus'

const saveWorkbookEdits = vi.fn()

beforeEach(() => {
  saveWorkbookEdits.mockReset().mockResolvedValue({})
  ;(globalThis as unknown as { window: unknown }).window = {
    desktopApi: { saveWorkbookEdits },
  }
})

describe('handleSave', () => {
  it("never sends the engine's recalculated values to the save", async () => {
    const journal = createEditJournal()
    recordSetRangeValues(journal, 'sheet-1', { 2: { 1: { f: '=2+2' } } })
    const overlay = new Map([['sheet-1', new Map([['0:2', { v: 7 }]])]])
    const ctx: SaveContext = {
      univerRef: { current: null },
      lazyWorkbookRef: {
        current: {
          editJournal: journal,
          recalc: { timer: null, generation: 0, failed: false, formulaCells: new Map(), overlay },
          file: { sessionId: '11111111-1111-4111-8111-111111111111', sheets: [] },
          formulaText: new Map(),
        },
      } as never,
      setMessage: () => {},
    }
    await handleSave(ctx)
    const payload = saveWorkbookEdits.mock.calls[0]![0] as Record<string, unknown>
    expect(payload).not.toHaveProperty('formulaValues')
    expect(payload.edits).toContainEqual(
      expect.objectContaining({ row: 2, column: 1, formula: '=2+2' }),
    )
  })

  it('says once that edited threads became notes, and nothing in a recovery copy', async () => {
    const toasts: ToastData[] = []
    setToastEmitter((toast) => toasts.push(toast))
    const journal = createEditJournal()
    journal.noteDirty.add('s')
    const thread = (row: number) => ({ row, column: 0, author: `tc={${row}}`, text: 'words' })
    const live = [0, 1].map((row) => ({
      id: `note-s-${row}-0`,
      row,
      col: 0,
      note: `tc={${row}}:\nwords`,
    }))
    const workbook = { getId: () => 'b', getSheetBySheetId: () => ({ getNotes: () => live }) }
    const injector = { get: () => ({ getArrayFormulaRange: () => ({}) }) }
    const ctx: SaveContext = {
      univerRef: {
        current: {
          univer: { __getInjector: () => injector },
          univerAPI: { getActiveWorkbook: () => workbook },
        },
      },
      lazyWorkbookRef: {
        current: {
          editJournal: journal,
          file: { sessionId: 'x', sheets: [{ id: 's', comments: [thread(0), thread(1)] }] },
        },
      },
      setMessage: () => {},
    } as never
    expect(await handleSave(ctx)).toBe('saved')
    live[0]!.note += ', edited'
    await handleSave(ctx, true)
    expect(toasts).toEqual([])
    await handleSave(ctx)
    await handleSave(ctx)
    live[1]!.note = 'other'
    await handleSave(ctx)
    setToastEmitter(null)
    expect(toasts.map(({ text, kind }) => [text.slice(-3), kind])).toEqual([
      [': 1', 'info'],
      [': 2', 'info'],
    ])
  })
})
