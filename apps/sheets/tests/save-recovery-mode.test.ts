// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The save request handleSave builds: formula caches and restored sessions.
 */
import JSZip from 'jszip'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { applyCellEditsToXlsx } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { handleSave, type SaveContext } from '../src/renderer/save-actions'
import { createEditJournal, recordSetRangeValues } from '../src/renderer/edit-journal'
import { buildEditFixture } from './fixture-builder'

const saveWorkbookEdits = vi.fn()

beforeEach(() => {
  saveWorkbookEdits.mockReset().mockResolvedValue({ canceled: true })
  ;(globalThis as unknown as { window: unknown }).window = {
    desktopApi: { saveWorkbookEdits },
  }
})

function ctxWith(opts: { dirty: boolean; needsSaveAs?: boolean; restoredFromRecovery?: boolean }): {
  ctx: SaveContext
  messages: string[]
  journal: ReturnType<typeof createEditJournal>
  overlay: Map<string, Map<string, { v?: string | number | boolean | null }>>
} {
  const journal = createEditJournal()
  if (opts.dirty) recordSetRangeValues(journal, 'sheet-1', { 0: { 0: { v: 'edited' } } })
  const messages: string[] = []
  const overlay = new Map<string, Map<string, { v?: string | number | boolean | null }>>()
  return {
    messages,
    journal,
    overlay,
    ctx: {
      univerRef: { current: null },
      stashViewRestore: () => {},
      lazyWorkbookRef: {
        current: {
          editJournal: journal,
          recalc: {
            timer: null,
            generation: 0,
            failed: false,
            formulaCells: new Map(),
            overlay,
          },
          file: {
            sessionId: '11111111-1111-4111-8111-111111111111',
            needsSaveAs: !!opts.needsSaveAs,
            restoredFromRecovery: !!opts.restoredFromRecovery,
          },
        },
      } as never,
      setMessage: (m: string) => messages.push(m),
      openLazyWorkbook: () => {},
    },
  }
}

describe('handleSave formula cache overlay', () => {
  it('never pairs an immediately saved replacement formula with the previous cached value', async () => {
    const { ctx, journal, overlay } = ctxWith({ dirty: false })
    recordSetRangeValues(journal, 'sheet-1', { 2: { 1: { f: '=2+2' } } })
    overlay.set(
      'sheet-1',
      new Map([
        // B3 used to be SUM(C1:C2), whose cached value was 5.
        ['2:1', { v: 5 }],
        ['0:2', { v: 7 }],
      ]),
    )
    let savedWorksheet = ''
    saveWorkbookEdits.mockImplementationOnce(async (payload) => {
      const request = payload as {
        edits: {
          row: number
          column: number
          writeValue: boolean
          value: string | number | boolean | null
          formula?: string
        }[]
        formulaValues: {
          sheetId: string
          row: number
          column: number
          value: string | number | boolean | null
        }[]
      }
      const mutation = await applyCellEditsToXlsx(
        await buildEditFixture(),
        request.edits.map((edit) => ({
          sheetName: 'Data',
          row: edit.row,
          column: edit.column,
          writeValue: edit.writeValue,
          cell: {
            value: edit.value,
            ...(edit.formula === undefined ? {} : { formula: edit.formula }),
          },
        })),
        [],
        [],
        undefined,
        [],
        [],
        [],
        [],
        [],
        null,
        [],
        [],
        [
          {
            sheetName: 'Data',
            cells: request.formulaValues.map(({ row, column, value }) => ({
              row,
              column,
              value,
            })),
          },
        ],
      )
      const zip = await JSZip.loadAsync(mutation.buffer)
      savedWorksheet = await zip.file('xl/worksheets/sheet1.xml')!.async('text')
      return { canceled: true }
    })

    await handleSave(ctx, 'save')

    const payload = saveWorkbookEdits.mock.calls[0]![0] as {
      edits: { row: number; column: number; formula?: string }[]
      formulaValues: { row: number; column: number; value: unknown }[]
    }
    expect(payload.edits).toContainEqual(
      expect.objectContaining({ row: 2, column: 1, formula: '=2+2' }),
    )
    expect(payload.formulaValues).toEqual([{ sheetId: 'sheet-1', row: 0, column: 2, value: 7 }])
    const savedB3 = /<c r="B3"[^>]*>[\s\S]*?<\/c>/.exec(savedWorksheet)?.[0]
    expect(savedB3).toContain('<f>2+2</f>')
    expect(savedB3).not.toContain('<v>')
  })

  it("never writes IronCalc's #ERROR! into a cached <v> (issue 235)", async () => {
    const { ctx, journal, overlay } = ctxWith({ dirty: false })
    recordSetRangeValues(journal, 'sheet-1', { 5: { 5: { v: 1 } } })
    overlay.set(
      'sheet-1',
      new Map([
        ['0:0', { v: '#ERROR!' }],
        ['0:1', { v: '#N/A' }],
        ['0:2', { v: 7 }],
      ]),
    )
    await handleSave(ctx, 'save')
    const payload = saveWorkbookEdits.mock.calls[0]![0] as {
      formulaValues: { row: number; column: number; value: unknown }[]
    }
    expect(payload.formulaValues).toEqual([
      { sheetId: 'sheet-1', row: 0, column: 1, value: '#N/A' },
      { sheetId: 'sheet-1', row: 0, column: 2, value: 7 },
    ])
  })
})

describe('handleSave restored-recovery write-back', () => {
  it('a clean restored session still saves: the workbook bytes are the change', async () => {
    const { ctx } = ctxWith({ dirty: false, restoredFromRecovery: true })
    await handleSave(ctx, 'save')
    expect(saveWorkbookEdits).toHaveBeenCalledTimes(1)
    const payload = saveWorkbookEdits.mock.calls[0]![0] as Record<string, unknown>
    expect(payload.mode).toBe('save')
    expect(payload.restoreWriteBack).toBe(true)
  })

  it('a clean ordinary session still refuses a pointless save', async () => {
    const { ctx, messages } = ctxWith({ dirty: false })
    await handleSave(ctx, 'save')
    expect(saveWorkbookEdits).not.toHaveBeenCalled()
    expect(messages.length).toBe(1)
  })
})
