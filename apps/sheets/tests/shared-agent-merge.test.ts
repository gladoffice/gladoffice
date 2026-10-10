// SPDX-License-Identifier: Apache-2.0
// merge_attached_workbooks on the dock path: run attachments come from the shell
// host, sheets import through the Data > Merge Workbooks core, undo is tail-only.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentHostPort, AgentAttachmentRequest, Reply } from '@gladoffice/platform'
import type { WorkbookFile } from '../src/shared/desktop-api'
import { t } from '../src/renderer/i18n/locale'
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
  const port = {
    requestAgent: vi.fn(),
    publishOutput: vi.fn(),
    prepareOutputUndo: vi.fn(),
    undoOutputs: vi.fn(),
    async readAttachment(request: AgentAttachmentRequest) {
      reads.push(request)
      const file = files[request.attachmentId]
      if (!file) return { ok: false, code: 'forbidden', message: 'unknown' }
      const extension = file.name.split('.').pop()!
      if (!request.accept.includes(extension))
        return { ok: false, code: 'unsupported', message: 'not accepted' }
      return { ok: true, value: { name: file.name, bytes: file.bytes } }
    },
  } as unknown as AgentHostPort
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
  const f = workbookFixture(true, false, undefined, undefined, port, undefined, {
    openForMerge,
  })
  fixtures.push(f)
  const begin = async () => {
    value(await f.surface.setAccess({ generation: 1, available: true }))
    const context = value(await f.surface.inspect(f.request()))
    value(
      await f.surface.beginRun({
        ...f.request(),
        runId: 'run',
        contextId: context.contextId,
        expected: context.stamp,
        policyRevision: context.manifest.policyRevision,
        accessGeneration: 1,
        attachmentIds,
      }),
    )
    return context
  }
  const merge = async (input: Record<string, unknown> = {}) =>
    f.surface.execute({
      ...f.request(),
      runId: 'run',
      operationId: `merge-${reads.length}`,
      expected: f.host.current()!,
      call: { id: 'call', name: 'merge_attached_workbooks', input },
    })
  const names = () => f.workbook.getSheets().map((sheet) => sheet.getSheetName())
  return { f, begin, merge, reads, opened, openForMerge, closeWorkbook, names }
}
const result = <T>(reply: Reply<T>) => value(reply)

describe('Sheets merge_attached_workbooks', () => {
  it('imports every sheet of the attached spreadsheets and undoes as one tail-only run', async () => {
    const ui = setup()
    const context = await ui.begin()
    expect(context.manifest.tools.map((entry) => entry.tool.name)).toContain(
      'merge_attached_workbooks',
    )
    expect(context.manifest.systemPrompt).toContain('merge_attached_workbooks FIRST')
    const reply = result(await ui.merge())
    expect(reply.execution).toMatchObject({ mutated: true })
    expect(reply.execution.isError).toBeFalsy()
    expect(reply.execution.output).toContain('Merged 2 sheets from 2 files')
    // Refused files are named by index; the model's attachment list maps them.
    expect(reply.execution.output).toContain('attachment 1 (not a spreadsheet)')
    expect(ui.names()).toEqual(['Data', 'Total', 'Sales', 'Costs'])
    const sales = ui.f.workbook.getSheetByName('Sales')!
    expect(sales.getRange('A2').getValue()).toBe('merge-source-0')
    expect(ui.reads.every((read) => read.runId === 'run')).toBe(true)
    expect(ui.reads[0]!.accept).toEqual(['xlsx', 'xlsm', 'xls', 'csv', 'tsv'])
    expect(ui.opened[0]!.map((file) => file.name)).toEqual(['Sales.csv', 'Costs.xlsx'])
    expect(ui.closeWorkbook).toHaveBeenCalledTimes(2)
    expect(reply.receipts).toEqual([
      expect.objectContaining({ kind: 'source-edit', undo: 'tail-only', runId: 'run' }),
    ])
    value(await ui.f.surface.endRun({ ...ui.f.request(), runId: 'run', outcome: 'finished' }))
    const undone = result(
      await ui.f.surface.undo({
        ...ui.f.request(),
        target: { runId: 'run' },
        expected: ui.f.host.current()!,
      }),
    )
    expect(undone.status).toBe('undone')
    expect(ui.names()).toEqual(['Data', 'Total'])
  })

  it('chosen indexes refuse a non-spreadsheet attachment without opening anything', async () => {
    const ui = setup()
    await ui.begin()
    const reply = result(await ui.merge({ indexes: [1] }))
    expect(reply.execution).toMatchObject({ isError: true, mutated: false })
    expect(reply.execution.output).toContain('not a spreadsheet')
    expect(reply.receipts).toEqual([])
    expect(ui.openForMerge).not.toHaveBeenCalled()
    expect(ui.names()).toEqual(['Data', 'Total'])
  })

  it('a locked workbook structure refuses the merge before reading or importing', async () => {
    const ui = setup()
    ui.f.state.editJournal.workbookProtection.desired = true
    await ui.begin()
    const reply = result(await ui.merge())
    expect(reply.execution).toMatchObject({ isError: true, mutated: false })
    // The same refusal Data > Merge Workbooks shows for a locked structure.
    expect(reply.execution.output).toContain(t('appMergeWorkbooksLocked'))
    expect(reply.receipts).toEqual([])
    expect(ui.reads).toEqual([])
    expect(ui.openForMerge).not.toHaveBeenCalled()
    expect(ui.names()).toEqual(['Data', 'Total'])
  })
})
