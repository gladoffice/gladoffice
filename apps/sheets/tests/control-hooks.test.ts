// SPDX-License-Identifier: Apache-2.0
// The workspace control's history and exports of a workbook (docs/spec/agent-rpc.md,
// Workspace control): the QAT's Undo and Redo, File › Export PDF, Export CSV and
// Export HTML.
import { PDFDocument } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import { hasOpenEntry } from '../src/renderer/cell-entry'
import { toSaveEdits } from '../src/renderer/edit-journal'
import { activeSheetCsvRequest } from '../src/renderer/csv-export'
import { activeSheetJsonRequest, workbookHtmlRequest } from '../src/renderer/table-export'
import {
  activeSheetPdfRequest,
  workbookSheets,
  type PageLayoutContext,
} from '../src/renderer/page-layout-actions'
import type { ChromeActions } from '../src/chrome/types'
import type { WorkbookExportPdfRequest } from '../src/shared/desktop-api'
import { csvBytes } from '../src/web/bridge'
import { sheetsControlHooks, type SheetsExportWriter } from '../src/web/control-hooks'
import { value, workbookFixture } from './shared-agent-fixture'

// the fixture has no calculating engine: each test says when Calculate Now's results apply
const calculation = vi.hoisted(() => ({ applied: vi.fn(async () => {}) }))
vi.mock('../src/renderer/calc-settle', async (original) => {
  const { calculateNow } = await import('../src/renderer/calc-options')
  return {
    ...(await original<typeof import('../src/renderer/calc-settle')>()),
    calculateNowApplied: (runtime: Parameters<typeof calculateNow>[0]) => {
      calculateNow(runtime)
      return calculation.applied()
    },
  }
})

const fixtures: ReturnType<typeof workbookFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
  vi.unstubAllGlobals()
  calculation.applied.mockReset().mockImplementation(async () => {})
})
function fixture(full = true) {
  const result = workbookFixture(full)
  Object.assign(result.workbook, { isCellEditing: () => false })
  fixtures.push(result)
  return result
}

/** The App's actions the hooks use, over the fixture's real Univer and journal. */
function appActions(f: ReturnType<typeof workbookFixture>): ChromeActions {
  const layout = {
    ...f.refs,
    setMessage() {},
    setPendingEdits() {},
    runOps: async () => ({ ok: true }),
  } as unknown as PageLayoutContext
  return {
    // App.handleUndo/handleRedo on a file-backed workbook: Univer's own history
    undo: () => f.runtime.univerAPI.undo(),
    redo: () => f.runtime.univerAPI.redo(),
    pdfExportRequest: (sheet) => activeSheetPdfRequest(layout, sheet),
    pdfSheets: async () => workbookSheets(layout),
    csvExportRequest: (format) => activeSheetCsvRequest(f.refs, format),
    htmlExportRequest: async () => workbookHtmlRequest(f.refs),
    // the fixture is loaded or not as it was made; a test may load it in full
    fullLoad: async () => {},
    hasOpenEntry: () => hasOpenEntry(f.workbook, f.runtime),
  } as ChromeActions
}
const writer: SheetsExportWriter = {
  renderPdf: async (_request, onPage) => {
    onPage?.(1, 2)
    onPage?.(2, 2)
    return { bytes: new TextEncoder().encode('%PDF-'), pictureTexts: [], layer: '' }
  },
  csvBytes,
}
/** What a save would write for a cell of the Data sheet: its journaled value, if any. */
const saved = (f: ReturnType<typeof workbookFixture>, row: number, column: number) =>
  toSaveEdits(f.state.editJournal).find(
    (edit) => edit.sheetId === 'data' && edit.row === row && edit.column === column,
  )?.value ?? null

describe('Sheets workspace control hooks', () => {
  it("the workspace control runs the Sheets QAT's own Undo and Redo", async () => {
    const actions = {
      undo: vi.fn(async () => true),
      redo: vi.fn(async () => false),
    } as unknown as ChromeActions
    let closed = false
    const hooks = sheetsControlHooks(
      () => actions,
      writer,
      () => closed,
    )
    expect(await hooks.undo()).toBe(true)
    expect(await hooks.redo()).toBe(false)
    expect(actions.undo).toHaveBeenCalledOnce()
    // before the controller connects, its idle actions answer null: nothing happened
    const idle = sheetsControlHooks(
      () => new Proxy({} as ChromeActions, { get: () => () => null }),
      writer,
      () => false,
    )
    expect(await idle.undo()).toBe(false)
    await expect(idle.exportAs('csv')).rejects.toThrow('still opening')
    closed = true
    expect(await hooks.undo()).toBe(false)
    expect(actions.undo).toHaveBeenCalledOnce()
  })

  it('the workspace control undoes a user edit, then an AI run, and each save follows', async () => {
    const f = fixture()
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    const sheet = f.workbook.getSheetBySheetId('data')!
    await f.begin()
    value(
      await f.execute({
        summary: 'Write B1',
        operations: [{ op: 'set_cell', sheetId: 'data', address: 'B1', value: 7 }],
      }),
    )
    await f.end()
    // the user's own edit after the AI run, through Univer's command as typing does
    sheet.getRange('C1').setValue(99)
    expect(saved(f, 0, 1)).toBe(7)
    expect(saved(f, 0, 2)).toBe(99)
    // the latest change first: the user's edit goes, the AI's value stays in the save
    expect(await hooks.undo()).toBe(true)
    expect(sheet.getRange('C1').getValue()).toBeFalsy()
    expect(saved(f, 0, 2)).toBeNull()
    expect(saved(f, 0, 1)).toBe(7)
    // then the AI run: nothing of it is saved
    expect(await hooks.undo()).toBe(true)
    expect(sheet.getRange('B1').getValue()).toBeFalsy()
    expect(saved(f, 0, 1)).toBeNull()
    expect(await hooks.undo()).toBe(false)
    // Redo brings the AI's value back into the save, and the user's after it
    expect(await hooks.redo()).toBe(true)
    expect(saved(f, 0, 1)).toBe(7)
    expect(saved(f, 0, 2)).toBeNull()
    expect(await hooks.redo()).toBe(true)
    expect(saved(f, 0, 2)).toBe(99)
    expect(await hooks.redo()).toBe(false)
  })

  it('the workspace control exports the active sheet as File › Export writes it', async () => {
    // the print layout snapshots the (here absent) floating visuals of this document
    vi.stubGlobal('document', {})
    const f = fixture()
    f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('a,b')
    const render = vi.spyOn(writer, 'renderPdf')
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    expect(hooks.exportFormats().map((format) => format.id)).toEqual(['pdf', 'csv', 'tsv', 'html'])
    const csv = await hooks.exportAs('csv')
    expect(csv).toMatchObject({ name: 'Test.csv', mimeType: 'text/csv' })
    // UTF-8 with a byte-order mark, quoted as Export CSV writes it
    expect([...csv.bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder().decode(csv.bytes.slice(3))).toBe('2,"a,b"\r\n')
    const progress = vi.fn()
    const pdf = await hooks.exportAs('pdf', { onProgress: progress })
    expect(pdf).toMatchObject({ name: 'Test.pdf', mimeType: 'application/pdf' })
    expect(new TextDecoder().decode(pdf.bytes)).toBe('%PDF-')
    const request = render.mock.calls[0]![0] as WorkbookExportPdfRequest
    expect(request.html).toContain('<table')
    expect(progress.mock.calls).toEqual([[{ done: 1, total: 2 }], [{ done: 2, total: 2 }]])
    await expect(hooks.exportAs('xlsx')).rejects.toMatchObject({ code: 'unsupported' })
  })

  it('a PDF of a named sheet makes it the active one and recalculates before the layout', async () => {
    vi.stubGlobal('document', {})
    const f = fixture()
    f.workbook.getSheetBySheetId('total')!.getRange('B1').setValue('grand')
    const render = vi.spyOn(writer, 'renderPdf')
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    const pdf = await hooks.exportAs('pdf', { settings: { sheet: 'Total' } })
    expect(pdf.notices).toBeUndefined()
    expect((render.mock.calls.at(-1)![0] as WorkbookExportPdfRequest).html).toContain('grand')
    // the user is left on their own sheet
    expect(f.workbook.getActiveSheet().getSheetName()).toBe('Data')
    expect(f.formula.executeCalculation).toHaveBeenCalledTimes(1)
    expect(calculation.applied).toHaveBeenCalledTimes(1)
    // the next sheet of the same export is not recalculated again
    await hooks.exportAs('pdf', { settings: { sheet: 'Data' } })
    expect(f.formula.executeCalculation).toHaveBeenCalledTimes(1)
    await expect(hooks.exportAs('pdf', { settings: { sheet: 'Nope' } })).rejects.toMatchObject({
      code: 'invalid',
    })
  })

  it('a PDF of a named sheet prints it though the opening makes another sheet active meanwhile', async () => {
    vi.stubGlobal('document', {})
    const f = fixture()
    f.workbook.getSheetBySheetId('total')!.getRange('B1').setValue('grand')
    // the workbook finishing its open goes back to its own active sheet during the recalculation
    calculation.applied.mockImplementation(async () => {
      f.workbook.setActiveSheet(f.workbook.getSheetBySheetId('data')!)
    })
    const render = vi.spyOn(writer, 'renderPdf')
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    await hooks.exportAs('pdf', { settings: { sheet: 'Total' } })
    expect((render.mock.calls.at(-1)![0] as WorkbookExportPdfRequest).html).toContain('grand')
    expect(f.workbook.getActiveSheet().getSheetName()).toBe('Data')
  })

  it('a PDF of the whole workbook holds its visible sheets in order and names the hidden ones', async () => {
    vi.stubGlobal('document', {})
    const f = fixture()
    const sheet = (id: string) => f.workbook.getSheetBySheetId(id)!
    sheet('total').getRange('B1').setValue('grand')
    // each sheet on a page of its own width, two for the first
    const pages = { ...writer }
    pages.renderPdf = async ({ html }, onPage) => {
      const pdf = await PDFDocument.create()
      const total = html.includes('grand')
      for (let at = 0; at < (total ? 1 : 2); at++) pdf.addPage([total ? 300 : 200, 400])
      onPage?.(1, pdf.getPageCount())
      return {
        bytes: await pdf.save(),
        pictureTexts: total ? ['Total', 'West'] : ['North', 'Grand'],
        layer: total ? 'grand' : 'West',
      }
    }
    const hooks = sheetsControlHooks(
      () => appActions(f),
      pages,
      () => false,
    )
    const widths = async () => {
      const file = await hooks.exportAs('pdf', { settings: { workbook: true }, onProgress })
      const pdf = await PDFDocument.load(file.bytes)
      return [file.notices, ...pdf.getPages().map((page) => page.getWidth())]
    }
    const onProgress = vi.fn()
    f.workbook.setActiveSheet(sheet('total'))
    expect(await widths()).toEqual([undefined, 200, 200, 300])
    const whole = await hooks.exportAs('pdf', { settings: { workbook: true } })
    expect(whole.pictureTexts).toEqual(['North', 'Total'])
    expect(onProgress).toHaveBeenLastCalledWith({ done: 1, total: 1 })
    // the user is left on their own sheet
    expect(f.workbook.getActiveSheet().getSheetName()).toBe('Total')
    // an empty sheet prints no page, as in Excel, nor does one with its rows hidden
    f.workbook.create('Empty', 40, 10)
    expect(await widths()).toEqual([undefined, 200, 200, 300])
    sheet('total').hideRows(0, 5)
    expect(await widths()).toEqual([undefined, 200, 200])
    f.workbook.setActiveSheet(sheet('data'))
    sheet('total').hideSheet()
    expect(await widths()).toEqual([['Hidden sheets are not in the PDF: Total'], 200, 200])
  })

  it('a PDF of a workbook without formulas prints at once, with no recalculation to wait for', async () => {
    vi.stubGlobal('document', {})
    const f = fixture()
    f.workbook.getSheetBySheetId('total')!.getRange('A1').setValue(4)
    // a recalculation that never reports would hold the export for 30 seconds
    calculation.applied.mockReturnValue(new Promise<void>(() => {}))
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    const pdf = await hooks.exportAs('pdf')
    expect(pdf.notices).toBeUndefined()
    expect(f.formula.executeCalculation).not.toHaveBeenCalled()
    expect(calculation.applied).not.toHaveBeenCalled()
  })

  it('a PDF whose formulas do not settle in 30 seconds prints what there is and says so', async () => {
    vi.stubGlobal('document', {})
    const f = fixture()
    let apply = () => {}
    calculation.applied.mockReturnValue(
      new Promise<void>((resolve) => {
        apply = resolve
      }),
    )
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    // the 30-second wait runs out at once; Univer's own timers keep their time
    const realTimeout = globalThis.setTimeout
    const timeout = vi
      .spyOn(globalThis, 'setTimeout')
      .mockImplementation(((run: () => void, ms?: number) =>
        realTimeout(run, ms === 30_000 ? 0 : ms)) as typeof setTimeout)
    try {
      const pdf = await hooks.exportAs('pdf')
      expect(pdf.notices?.[0]).toContain('30 seconds')
      // the next sheet waits for the same recalculation and says so too, never silent
      const next = await hooks.exportAs('pdf', { settings: { sheet: 'Total' } })
      expect(next.notices?.[0]).toContain('30 seconds')
      expect(f.formula.executeCalculation).toHaveBeenCalledTimes(1)
      // once the results are applied, exports print without a notice or another recalculation
      apply()
      const settled = await hooks.exportAs('pdf')
      expect(settled.notices).toBeUndefined()
      expect(f.formula.executeCalculation).toHaveBeenCalledTimes(1)
    } finally {
      timeout.mockRestore()
    }
  })

  it('a recalculation whose wait fails prints with the notice and the next export recalculates', async () => {
    vi.stubGlobal('document', {})
    const f = fixture()
    // the workbook closed before Univer reached its Rendered stage
    calculation.applied.mockReturnValueOnce(Promise.reject(new Error('disposed')))
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    const pdf = await hooks.exportAs('pdf')
    expect(pdf.notices?.[0]).toContain('30 seconds')
    expect(f.formula.executeCalculation).toHaveBeenCalledTimes(1)
    const again = await hooks.exportAs('pdf')
    expect(again.notices).toBeUndefined()
    expect(f.formula.executeCalculation).toHaveBeenCalledTimes(2)
  })

  it('the workspace control exports the visible sheets as one HTML page', async () => {
    const f = fixture()
    f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('<b>')
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    const html = await hooks.exportAs('html')
    expect(html).toMatchObject({ name: 'Test.html', mimeType: 'text/html' })
    const page = new TextDecoder().decode(html.bytes)
    expect(page.match(/<table/g)).toHaveLength(2)
    expect(page).toContain('<h2>Data</h2>')
    expect(page).toContain('&lt;b&gt;')
    expect(page).toMatch(/<h2>Data<\/h2>[\s\S]*>2<\/td>/)
  })

  it('Save As JSON writes the active sheet as typed records', async () => {
    const f = fixture()
    const sheet = f.workbook.getSheetBySheetId('data')!
    sheet.getRange('B1').setValue('Name')
    sheet.getRange('A2').setValue(3.5)
    sheet.getRange('B2').setValue('Ada')
    const request = await activeSheetJsonRequest(f.refs)
    expect(request).toMatchObject({ fileName: 'Test.json', activeSheetName: 'Data' })
    expect(JSON.parse((request as { content: string }).content)).toEqual([
      { '2': 3.5, Name: 'Ada' },
    ])
  })

  it('the workspace control exports the active sheet as TSV', async () => {
    const f = fixture()
    f.workbook.getSheetBySheetId('data')!.getRange('B1').setValue('a\tb')
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    const tsv = await hooks.exportAs('tsv')
    expect(tsv).toMatchObject({ name: 'Test.tsv', mimeType: 'text/tab-separated-values' })
    expect([...tsv.bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(new TextDecoder().decode(tsv.bytes.slice(3))).toBe('2\t"a\tb"\r\n')
  })

  it('the workspace control says why a workbook still loading cannot export', async () => {
    const f = fixture(false)
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    for (const format of ['pdf', 'csv', 'tsv']) {
      const failure = await hooks.exportAs(format).catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(AgentSurfaceError)
      // a PDF can be asked for again once the workbook has loaded (docs/spec/agent-rpc.md)
      expect(failure).toMatchObject({ code: format === 'pdf' ? 'stale' : 'invalid' })
      expect((failure as Error).message).toMatch(/load/i)
    }
  })

  it('the workspace control refuses export during a cell entry', async () => {
    const f = fixture()
    const editing = vi.spyOn(f.workbook, 'isCellEditing').mockReturnValue(true)
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    await expect(hooks.exportAs('csv')).rejects.toMatchObject({
      code: 'busy',
      message: expect.stringMatching(/try again/i),
    })
    editing.mockReturnValue(false)
    expect((await hooks.exportAs('csv')).name).toBe('Test.csv')
  })

  it('an export through the workspace control waits for the full load', async () => {
    const f = fixture(false)
    let loaded!: () => void
    const fullLoad = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          loaded = () => {
            f.state.flags.preloadComplete = true
            resolve()
          }
        }),
    )
    const hooks = sheetsControlHooks(
      () => ({ ...appActions(f), fullLoad }),
      writer,
      () => false,
    )
    let csv: unknown
    const exporting = hooks.exportAs('csv').then((file) => (csv = file))
    await vi.waitFor(() => expect(fullLoad).toHaveBeenCalledOnce())
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(csv).toBeUndefined()
    loaded()
    await exporting
    expect(csv).toMatchObject({ mimeType: 'text/csv' })
  })

  it('a PDF asked for before the workbook has a sheet can be asked for again', async () => {
    const f = fixture()
    const ref = f.refs.univerRef as { current: unknown }
    const runtime = ref.current
    // the editor answers before Univer has made the workbook (a slower browser)
    ref.current = null
    const hooks = sheetsControlHooks(
      () => appActions(f),
      writer,
      () => false,
    )
    const failure = await hooks.exportAs('pdf').catch((error: unknown) => error)
    expect(failure).toMatchObject({ code: 'stale' })
    ref.current = runtime
  })
})
