// SPDX-License-Identifier: Apache-2.0
// merge_attached_workbooks on the dock path: run attachments come from the shell
// host, sheets import through the Data > Merge Workbooks core and undo with the run.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IUndoRedoService } from '@univerjs/core'
import { RemoveSheetMutation } from '@univerjs/sheets'
import type { AgentAttachmentRequest, AgentAttachmentFile, Reply } from '@gladoffice/platform'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { t } from '../src/renderer/i18n/locale'
import { aiBulkUndoGate } from '../src/renderer/univer-state'
import { characterWidthToPixels } from '../src/renderer/univer-sync'
import { value, workbookFixture } from './shared-agent-fixture'

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((fixture) => fixture.dispose())
  vi.unstubAllGlobals()
})
const files: Record<string, { name: string; bytes: Uint8Array }> = {
  'att-csv': { name: 'Sales.csv', bytes: new TextEncoder().encode('Region,Total\nNorth,5\n') },
  'att-xlsx': { name: 'Costs.xlsx', bytes: new Uint8Array([80, 75, 3, 4]) },
  'att-notes': { name: 'notes.txt', bytes: new TextEncoder().encode('hello') },
}
function setup(attachmentIds = ['att-csv', 'att-notes', 'att-xlsx']) {
  const reads: AgentAttachmentRequest[] = []
  const readAttachment = async (
    request: AgentAttachmentRequest,
  ): Promise<Reply<AgentAttachmentFile>> => {
    reads.push(request)
    const file = files[request.attachmentId]
    if (!file) return { ok: false, code: 'forbidden', message: 'unknown' }
    const extension = file.name.split('.').pop()!
    if (!request.accept.includes(extension))
      return { ok: false, code: 'unsupported', message: 'not accepted' }
    return { ok: true, value: { name: file.name, bytes: file.bytes } }
  }
  const opened: { name: string; bytes: Uint8Array }[][] = []
  const openForMerge = vi.fn(async (sources: { name: string; bytes: Uint8Array }[]) => {
    opened.push(sources)
    return sources.map(
      (source, index) =>
        ({
          sessionId: `merge-source-${index}`,
          name: source.name,
          styles: [],
          sheets: [
            {
              id: `s${index}`,
              name: source.name.replace(/\.[^.]+$/, ''),
              rowCount: 2,
              columnCount: 2,
              columnWidths: [],
            },
          ],
        }) as unknown as WorkbookFile,
    )
  })
  const closeWorkbook = vi.fn(async () => {})
  vi.stubGlobal('window', {
    desktopApi: {
      closeWorkbook,
      readWorkbookRange: vi.fn(async (request: { sessionId: string }) => ({
        cells: [
          { row: 0, column: 0, value: 'Region' },
          { row: 0, column: 1, value: 'Total' },
          { row: 1, column: 0, value: request.sessionId },
          { row: 1, column: 1, value: 5 },
        ],
        merges: [],
        rows: [],
        indexingComplete: true,
        indexedThroughRow: 1,
      })),
    },
  })
  const f = workbookFixture(true, false, undefined, undefined, undefined, {
    openForMerge,
    readAttachment,
  })
  fixtures.push(f)
  const begin = () => f.begin('run', attachmentIds)
  const merge = async (input: Record<string, unknown> = {}) =>
    f.surface.execute({
      runId: 'run',
      call: { id: 'call', name: 'merge_attached_workbooks', input },
    })
  const names = () => f.workbook.getSheets().map((sheet) => sheet.getSheetName())
  return { f, begin, merge, reads, opened, openForMerge, closeWorkbook, names }
}
const result = <T>(reply: Reply<T>) => value(reply)

describe('Sheets merge_attached_workbooks', () => {
  it('imports every sheet of the attached spreadsheets and undoes with the run', async () => {
    const ui = setup()
    const context = await ui.begin()
    expect(context.manifest.tools.map((tool) => tool.name)).toContain('merge_attached_workbooks')
    expect(context.manifest.systemPrompt).toContain('merge_attached_workbooks FIRST')
    const reply = result(await ui.merge())
    expect(reply).toMatchObject({ mutated: true })
    expect(reply.isError).toBeFalsy()
    expect(reply.output).toContain('Merged 2 sheets from 2 files')
    // Refused files are named by index; the model's attachment list maps them.
    expect(reply.output).toContain('attachment 1 (not a spreadsheet)')
    expect(ui.names()).toEqual(['Data', 'Total', 'Sales', 'Costs'])
    const sales = ui.f.workbook.getSheetByName('Sales')!
    expect(sales.getRange('A2').getValue()).toBe('merge-source-0')
    expect(ui.reads.every((read) => read.runId === 'run')).toBe(true)
    expect(ui.reads[0]!.accept).toEqual(['xlsx', 'xlsm', 'xls', 'csv', 'tsv'])
    expect(ui.opened[0]!.map((file) => file.name)).toEqual(['Sales.csv', 'Costs.xlsx'])
    expect(ui.closeWorkbook).toHaveBeenCalledTimes(2)
    await ui.f.end()
    expect(await ui.f.undo()).toBe('undone')
    expect(ui.names()).toEqual(['Data', 'Total'])
  })

  it('a merge after a run too large for the undo history is undone with its own run', async () => {
    const ui = setup(['att-xlsx'])
    aiBulkUndoGate.dropped = true
    await ui.begin()
    expect(result(await ui.merge()).isError).toBeFalsy()
    await ui.f.end()
    expect(await ui.f.undo()).toBe('undone')
    expect(ui.names()).toEqual(['Data', 'Total'])
  })

  it('a sheet with set column widths arrives with them', async () => {
    const ui = setup(['att-xlsx'])
    const open = ui.openForMerge.getMockImplementation()!
    ui.openForMerge.mockImplementation(async (sources) => {
      const opened = await open(sources)
      const columnWidths = [{ startColumn: 1, endColumn: 1, width: 30 }]
      Object.assign(opened[0]!.sheets[0]!, { columnWidths })
      return opened
    })
    await ui.begin()
    const reply = result(await ui.merge())
    expect(reply.isError, reply.output).toBeFalsy()
    const costs = ui.f.workbook.getSheetByName('Costs')!
    expect(costs.getColumnWidth(1)).toBe(characterWidthToPixels(30))
    expect(costs.getRange('B2').getValue()).toBe(5)
    await ui.f.end()
    expect(await ui.f.undo()).toBe('undone')
    expect(ui.names()).toEqual(['Data', 'Total'])
  })

  it("a merge's undo removes its sheets only after clearing them all", async () => {
    const ui = setup()
    await ui.begin()
    expect(result(await ui.merge())).toMatchObject({ mutated: true })
    const history = ui.f.runtime.univer.__getInjector().get(IUndoRedoService)
    const ids = history.pitchTopUndoElement()!.undoMutations.map((mutation) => mutation.id)
    // Univer's render listener needs the active sheet's layout for each value change, and
    // none is ready right after the active sheet goes (docs/spec/sheets-agent.md)
    const firstRemoval = ids.indexOf(RemoveSheetMutation.id)
    expect(ids.filter((id) => id === RemoveSheetMutation.id)).toHaveLength(2)
    expect(ids.slice(firstRemoval).every((id) => id === RemoveSheetMutation.id)).toBe(true)
  })

  it('chosen indexes refuse a non-spreadsheet attachment without opening anything', async () => {
    const ui = setup()
    await ui.begin()
    const reply = result(await ui.merge({ indexes: [1] }))
    expect(reply).toMatchObject({ isError: true, mutated: false })
    expect(reply.output).toContain('not a spreadsheet')
    expect(ui.openForMerge).not.toHaveBeenCalled()
    expect(ui.names()).toEqual(['Data', 'Total'])
  })

  it('a locked workbook structure refuses the merge before reading or importing', async () => {
    const ui = setup()
    ui.f.state.editJournal.workbookProtection.desired = true
    await ui.begin()
    const reply = result(await ui.merge())
    expect(reply).toMatchObject({ isError: true, mutated: false })
    // The same refusal Data > Merge Workbooks shows for a locked structure.
    expect(reply.output).toContain(t('appMergeWorkbooksLocked'))
    expect(ui.reads).toEqual([])
    expect(ui.openForMerge).not.toHaveBeenCalled()
    expect(ui.names()).toEqual(['Data', 'Total'])
  })
})
