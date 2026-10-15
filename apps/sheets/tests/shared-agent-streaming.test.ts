// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import initXlsxWasm, {
  XlsxEngine,
} from '../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm.js'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { value, workbookFixture } from './shared-agent-fixture'

afterEach(() => vi.unstubAllGlobals())
it.each([false, true] as const)(
  'Sheets reads offscreen XLSX through WASM and undoes with target eviction=%s',
  async (evict) => {
    await initXlsxWasm({
      module_or_path: readFileSync(
        new URL(
          '../../../packages/xlsx-wasm/generated/gladoffice_xlsx_wasm_bg.wasm',
          import.meta.url,
        ),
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
          runId: 'run',
          call: { id: 'read', name: 'read_cells', input: { sheetId: 'data', addresses: ['A30'] } },
        }),
      )
      expect(result.isError).not.toBe(true)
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
      expect(edit.mutated).toBe(true)
      expect(target.getValue()).toBe(701)
      expect(f.state.editJournal.cells.get('data')?.get('29:0')?.value).toBe(701)
      if (evict) {
        value(
          await f.surface.execute({
            runId: 'run',
            call: { id: 'move', name: 'read_cells', input: { sheetId: 'data', addresses: ['A1'] } },
          }),
        )
        expect(target.getValue()).toBeNull()
      }
      await f.end()
      expect(await f.undo()).toBe('undone')
      expect(f.state.editJournal.cells.get('data')?.get('29:0')?.value).not.toBe(701)
      if (!evict) {
        expect(target.getValue()).toBe(expected)
        expect(target.getCellStyleData()?.bl).not.toBe(1)
      }
      expect(save).not.toHaveBeenCalled()
    } finally {
      f.dispose()
      engine.close(opened.sessionId)
      engine.free()
    }
  },
)
