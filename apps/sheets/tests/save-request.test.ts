// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The save request handleSave builds: no recalculated value (docs/spec/editors/spreadsheet.md,
 * Formula results in the saved file).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { handleSave, type SaveContext } from '../src/renderer/save-actions'
import { createEditJournal, recordSetRangeValues } from '../src/renderer/edit-journal'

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
          file: { sessionId: '11111111-1111-4111-8111-111111111111' },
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
})
