// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import initXlsxWasm, {
  XlsxEngine,
} from '../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm.js'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { value, workbookFixture } from './shared-agent-fixture'

afterEach(() => vi.unstubAllGlobals())
it.each([false, true, 'replace', 'manual', 'readonly'] as const)(
  'Sheets reads offscreen XLSX through WASM and undoes with target eviction=%s',
  async (evict) => {
    await initXlsxWasm({
      module_or_path: readFileSync(
        new URL('../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm', import.meta.url),
      ),
    })
    const engine = new XlsxEngine()
    const opened = engine.open(
      readFileSync(new URL('../../../packages/xlsx-wasm/tests/fixture.xlsx', import.meta.url)),
      'Test.xlsx',
      'en',
    ) as WorkbookFile
    const sourceSheet = opened.sheets[0]!
    const f = workbookFixture(false, true)
    try {
      f.state.file = { ...opened, sheets: [{ ...sourceSheet, id: 'data', name: 'Data' }] }
      f.state.loadedRanges.set('data', { startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 })
      const read = vi.fn(async (input: { sessionId: string; sheetId: string; range: unknown }) =>
        engine.read_range(input.sessionId, sourceSheet.id, input.range),
      )
      const save = vi.fn()
      vi.stubGlobal('window', {
        desktopApi: { readWorkbookRange: read, saveWorkbook: save, saveWorkbookAs: save },
      })
      const expected = engine.read_range(opened.sessionId, sourceSheet.id, {
        startRow: 29,
        endRow: 29,
        startColumn: 0,
        endColumn: 0,
      }).cells[0].value
      const target = f.workbook.getSheetBySheetId('data')!.getRange('A30')
      expect(target.getValue()).toBeNull()
      await f.begin()
      const result = value(
        await f.surface.execute({
          ...f.request(),
          runId: 'run',
          operationId: 'read-offscreen',
          expected: f.host.current()!,
          call: { id: 'read', name: 'read_cells', input: { sheetId: 'data', addresses: ['A30'] } },
        }),
      )
      expect(result.execution.isError).not.toBe(true)
      expect(read).toHaveBeenCalled()
      expect(target.getValue()).toBe(expected)
      const edit = value(
        await f.execute({
          summary: 'Update loaded cell',
          operations: [
            { op: 'set_cell', sheetId: 'data', address: 'A30', value: 701 },
            { op: 'format_range', sheetId: 'data', range: 'A30', format: { bold: true } },
          ],
        }),
      )
      expect(edit.receipts).toHaveLength(1)
      expect(target.getValue()).toBe(701)
      expect(f.state.editJournal.cells.get('data')?.get('29:0')?.value).toBe(701)
      if (evict) {
        value(
          await f.surface.execute({
            ...f.request(),
            runId: 'run',
            operationId: 'move-window',
            expected: f.host.current()!,
            call: { id: 'move', name: 'read_cells', input: { sheetId: 'data', addresses: ['A1'] } },
          }),
        )
        expect(target.getValue()).toBeNull()
      }
      value(await f.surface.endRun({ ...f.request(), runId: 'run', outcome: 'finished' }))
      const other = f.workbook.getSheetBySheetId('data')!.getRange('B30')
      other.setValue('Manual')
      if (typeof evict === 'string') {
        let release!: () => void
        const gate = new Promise<void>((resolve) => {
          release = resolve
        })
        const readsBefore = read.mock.calls.length
        read.mockImplementationOnce(async (input) => {
          await gate
          return engine.read_range(input.sessionId, sourceSheet.id, input.range)
        })
        const pending = f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        })
        await expect.poll(() => read.mock.calls.length).toBe(readsBefore + 1)
        if (evict === 'replace')
          f.refs.lazyWorkbookRef.current = {
            ...f.state,
            editJournal: structuredClone(f.state.editJournal),
          }
        else if (evict === 'readonly') f.setEditable(false)
        else f.workbook.getSheetBySheetId('data')!.getRange('C30').setValue('New manual edit')
        release()
        expect(await pending).toMatchObject({
          ok: false,
          code: evict === 'readonly' ? 'forbidden' : 'stale',
        })
        expect(f.state.editJournal.cells.get('data')?.get('29:0')?.value).toBe(701)
        return
      }
      const undo = value(
        await f.surface.undo({
          ...f.request(),
          expected: f.host.current()!,
          target: { runId: 'run' },
        }),
      )
      expect(undo.status).toBe('undone')
      expect(target.getValue()).toBe(expected)
      expect(target.getCellStyleData()?.bl).not.toBe(1)
      expect(other.getValue()).toBe('Manual')
      expect(save).not.toHaveBeenCalled()
    } finally {
      f.dispose()
      engine.close(opened.sessionId)
      engine.free()
    }
  },
)

it('refuses a public rename while a real WASM-backed lazy read is in flight, then allows it after quiescence', async () => {
  await initXlsxWasm({
    module_or_path: readFileSync(
      new URL('../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm', import.meta.url),
    ),
  })
  const engine = new XlsxEngine()
  const opened = engine.open(
    readFileSync(new URL('../../../packages/xlsx-wasm/tests/fixture.xlsx', import.meta.url)),
    'Test.xlsx',
    'en',
  ) as WorkbookFile
  const sourceSheet = opened.sheets[0]!
  const f = workbookFixture(false, true)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const read = vi.fn(async (input: { sessionId: string; sheetId: string; range: unknown }) => {
    await gate
    return engine.read_range(input.sessionId, sourceSheet.id, input.range)
  })
  vi.stubGlobal('window', { desktopApi: { readWorkbookRange: read } })
  try {
    f.state.file = { ...opened, sheets: [{ ...sourceSheet, id: 'data', name: 'Data' }] }
    f.state.loadedRanges.clear()
    await f.begin()
    const { ensureLazyRangeLoaded } = await import('../src/renderer/univer-sync')
    const pending = ensureLazyRangeLoaded(
      f.runtime,
      f.refs.lazyWorkbookRef,
      f.workbook.getSheetBySheetId('data')!,
      { startRow: 29, endRow: 29, startColumn: 0, endColumn: 0 },
      () => {},
      true,
    )
    await vi.waitFor(() => expect(read).toHaveBeenCalled())
    const blocked = value(
      await f.execute({
        summary: 'Rename while loading',
        operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
      }),
    )
    expect(blocked.execution.isError).toBe(true)
    expect(blocked.receipts).toHaveLength(0)
    expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Data')
    release()
    expect(await pending).toBe(true)
    const ready = value(
      await f.execute({
        summary: 'Rename after loading',
        operations: [{ op: 'rename_sheet', sheetId: 'data', name: 'Input' }],
      }),
    )
    expect(ready.execution.isError).not.toBe(true)
    expect(ready.receipts).toHaveLength(1)
    expect(f.workbook.getSheetBySheetId('data')!.getSheetName()).toBe('Input')
  } finally {
    release()
    f.dispose()
    engine.close(opened.sessionId)
    engine.free()
  }
})
