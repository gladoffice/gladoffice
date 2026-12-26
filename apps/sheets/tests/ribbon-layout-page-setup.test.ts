// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Page Layout ribbon commands on an opened file: each one goes through the real
// handlePageLayoutCommand; the print fields run as set_page_setup ops through the shared
// executor (runOps), breaks and print titles journal directly. The page-setup journal is
// what the save writes (toSavePageSetupStates), so each test checks it. Every op is one
// undo step (docs/spec/sheets-agent.md, Undo), set_page_setup included.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toSavePageSetupStates } from '../src/renderer/edit-journal'
import { openErrorText } from '@gladoffice/ui/open-errors'
import { getLang, t } from '../src/renderer/i18n/locale'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import {
  handleExportPdf,
  handlePageLayoutCommand,
  handlePrint,
  sheetPrintPayload,
} from '../src/renderer/page-layout-actions'
import { setInstalledVisualFrames } from '../src/renderer/visual-state'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
/**
 * The harness, with `run` going through the real dispatcher and handlePageLayoutCommand
 * while it keeps the status the executor shows when an op lands (the harness executor's
 * own status line is silent).
 */
const fixture = () => {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  const runOps: typeof f.runOps = (ops, successMessage) =>
    f.runOps(ops, successMessage).then((outcome) => {
      if (outcome.ok && successMessage) f.messages.push(successMessage)
      return outcome
    })
  const ribbon = {
    ...f.ribbon,
    handlePageLayoutCommand: (rest: string) =>
      handlePageLayoutCommand({ ...f.pageLayout, runOps }, rest),
  }
  const run = async (command: string) => {
    handleRibbonCommand(ribbon, command)
    await settle()
  }
  return { ...f, run }
}
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})

type Fixture = ReturnType<typeof fixture>

/** What the save writes for a sheet's page setup (undefined: nothing). */
const saved = (f: Fixture, sheetId = 'data') =>
  toSavePageSetupStates(f.state.editJournal).find((entry) => entry.sheetId === sheetId)

const undo = async (f: Fixture) => {
  await f.runtime.univerAPI.undo()
  await settle()
}

const recorded = (note: string) => t('appPageSetupRecorded', { note })

describe('Page Layout print settings run set_page_setup on an opened file', () => {
  it('page-layout:orientation:portrait and landscape journal the orientation', async () => {
    const f = fixture()
    f.select('A1')
    await f.run('page-layout:orientation:landscape')
    expect(f.applied).toEqual([
      [{ op: 'set_page_setup', sheetId: 'data', orientation: 'landscape' }],
    ])
    expect(saved(f)).toEqual({ sheetId: 'data', orientation: 'landscape' })
    await f.run('page-layout:orientation:portrait')
    expect(saved(f)).toEqual({ sheetId: 'data', orientation: 'portrait' })
    expect(f.messages.at(-1)).toBe(recorded(t('appOrientationPortrait')))
    // an unknown value does nothing
    await f.run('page-layout:orientation:sideways')
    expect(f.applied).toHaveLength(2)
  })

  it('page-layout:orientation acts on the ACTIVE sheet only', async () => {
    const f = fixture()
    f.select('A1', 'total')
    await f.run('page-layout:orientation:landscape')
    expect(saved(f, 'total')).toEqual({ sheetId: 'total', orientation: 'landscape' })
    expect(saved(f, 'data')).toBeUndefined()
  })

  it('page-layout:margins journals each preset', async () => {
    const f = fixture()
    f.select('A1')
    await f.run('page-layout:margins:narrow')
    expect(saved(f)).toEqual({ sheetId: 'data', margins: 'narrow' })
    expect(f.messages.at(-1)).toBe(recorded(t('appMarginsNarrow')))
    await f.run('page-layout:margins:wide')
    expect(saved(f)?.margins).toBe('wide')
    await f.run('page-layout:margins:normal')
    expect(saved(f)?.margins).toBe('normal')
    await f.run('page-layout:margins:huge')
    expect(f.applied).toHaveLength(3)
  })

  it('page-layout:paper journals the paper code and refuses codes out of range', async () => {
    const f = fixture()
    f.select('A1')
    await f.run('page-layout:paper:9')
    expect(f.applied).toEqual([[{ op: 'set_page_setup', sheetId: 'data', paperSize: 9 }]])
    expect(saved(f)).toEqual({ sheetId: 'data', paperSize: 9 })
    expect(f.messages.at(-1)).toMatch(/A4/)
    await f.run('page-layout:paper:0')
    await f.run('page-layout:paper:119')
    await f.run('page-layout:paper:x')
    expect(f.applied).toHaveLength(1)
  })

  it('page-layout:fit-width and fit-height engage fit-to-page, keep the other axis', async () => {
    const f = fixture()
    f.select('A1')
    await f.run('page-layout:fit-width:1')
    expect(saved(f)).toEqual({ sheetId: 'data', fitToWidth: 1, fitToHeight: 0, fitToPage: true })
    await f.run('page-layout:fit-height:2')
    expect(saved(f)).toEqual({ sheetId: 'data', fitToWidth: 1, fitToHeight: 2, fitToPage: true })
    // both axes back to Automatic: fit-to-page off
    await f.run('page-layout:fit-width:0')
    await f.run('page-layout:fit-height:0')
    expect(saved(f)).toMatchObject({ fitToWidth: 0, fitToHeight: 0, fitToPage: false })
    expect(f.messages.at(-1)).toBe(recorded(t('appFitHeightNote', { value: t('appFitAutomatic') })))
    await f.run('page-layout:fit-width:-1')
    expect(f.applied).toHaveLength(4)
  })

  it('changing fit height keeps the file’s width', async () => {
    const f = fixture()
    f.state.sheetFilePageSetups.set('data', { fitToPage: true, fitToHeight: 0 })
    await f.run('page-layout:fit-height:2')
    expect(saved(f)).toMatchObject({ fitToWidth: 1, fitToHeight: 2 })
  })

  it('page-layout:scale turns fit-to-page off', async () => {
    const f = fixture()
    f.select('A1')
    await f.run('page-layout:fit-width:1')
    await f.run('page-layout:scale:75')
    expect(saved(f)).toMatchObject({ scale: 75, fitToPage: false })
  })

  it('page-layout:print-gridlines journals on and off for the save', async () => {
    const f = fixture()
    f.select('A1')
    await f.run('page-layout:print-gridlines:1')
    expect(saved(f)).toEqual({ sheetId: 'data', printGridlines: true })
    expect(f.messages.at(-1)).toBe(recorded(t('appGridlinesWillPrint')))
    await f.run('page-layout:print-gridlines:0')
    expect(saved(f)).toEqual({ sheetId: 'data', printGridlines: false })
    expect(f.messages.at(-1)).toBe(recorded(t('appGridlinesWontPrint')))
  })

  it('page-layout:print-headings journals on and off for the save', async () => {
    const f = fixture()
    f.select('A1')
    await f.run('page-layout:print-headings:1')
    expect(saved(f)).toEqual({ sheetId: 'data', printHeadings: true })
    expect(f.messages.at(-1)).toBe(recorded(t('appHeadingsWillPrint')))
    await f.run('page-layout:print-headings:0')
    expect(saved(f)).toEqual({ sheetId: 'data', printHeadings: false })
  })

  it('page-layout:print-area:set journals the selection as the print area', async () => {
    const f = fixture()
    f.select('B2:D5')
    await f.run('page-layout:print-area:set')
    expect(f.applied).toEqual([[{ op: 'set_page_setup', sheetId: 'data', printArea: 'B2:D5' }]])
    expect(saved(f)).toEqual({ sheetId: 'data', printArea: 'B2:D5' })
    expect(f.messages.at(-1)).toBe(recorded(t('appPrintAreaNote', { area: 'B2:D5' })))
  })

  it('page-layout:print-area:clear journals no print area for the save', async () => {
    const f = fixture()
    f.select('A1:B2')
    await f.run('page-layout:print-area:set')
    await f.run('page-layout:print-area:clear')
    expect(f.applied.at(-1)).toEqual([{ op: 'set_page_setup', sheetId: 'data', printArea: null }])
    expect(saved(f)).toEqual({ sheetId: 'data', printArea: null })
    expect(f.messages.at(-1)).toBe(recorded(t('appPrintAreaCleared')))
  })

  it('refuses page setup on a workbook that is not a file', async () => {
    const f = fixture()
    f.refs.lazyWorkbookRef.current = null
    f.select('A1')
    await f.run('page-layout:orientation:landscape')
    expect(f.applied).toEqual([])
    expect(f.messages.at(-1)).toBe(t('appPageSetupNeedsFile'))
    // dispose still needs the state
    f.refs.lazyWorkbookRef.current = f.state
  })
})

describe('Page Layout print titles on an opened file', () => {
  it('page-layout:print-titles:first-row journals row 1 as the repeated title', async () => {
    const f = fixture()
    f.select('C3')
    await f.run('page-layout:print-titles:first-row')
    expect(saved(f)).toEqual({ sheetId: 'data', printTitles: '1:1' })
    expect(f.messages.at(-1)).toBe(t('appPageSetupRecorded', { note: t('appRow1Repeats') }))
  })

  it('page-layout:print-titles:selection journals the selected rows as titles', async () => {
    const f = fixture()
    f.select('B2:C4')
    await f.run('page-layout:print-titles:selection')
    expect(saved(f)).toEqual({ sheetId: 'data', printTitles: '2:4' })
    expect(f.messages.at(-1)).toBe(
      t('appPageSetupRecorded', { note: t('appRowsRepeat', { rows: '2:4' }) }),
    )
  })

  it('page-layout:print-titles:clear journals no titles for the save', async () => {
    const f = fixture()
    f.select('A1')
    await f.run('page-layout:print-titles:first-row')
    await f.run('page-layout:print-titles:clear')
    expect(saved(f)).toEqual({ sheetId: 'data', printTitles: null })
    expect(f.messages.at(-1)).toBe(t('appPageSetupRecorded', { note: t('appPrintTitlesCleared') }))
  })
})

it('charts are measured again before a print, as a filter resizes none', async () => {
  const f = fixture()
  const visual = { id: 'v1', sheetId: 'data' } as never
  Object.assign(f.state.file, { visuals: [visual] })
  const measured = (height: number) => {
    const at = { fromRow: 0, fromColumn: 0, toRow: 4, toColumn: 2, marginX: 0, marginY: 0 }
    setInstalledVisualFrames('data', [{ visual, ...at, width: 100, height }])
  }
  measured(80)
  document.body.innerHTML = '<div data-print-visual="v1"><i>chart</i></div>'
  const box = vi
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: 1 } as DOMRect)
  try {
    const { html } = await sheetPrintPayload(
      { requestVisualInstall: () => measured(40) },
      f.sheet(),
      f.state,
    )
    const printed = new DOMParser().parseFromString(html, 'text/html')
    expect(printed.querySelector<HTMLElement>('.pv')!.style.height).toBe('30pt')
  } finally {
    box.mockRestore()
    document.body.innerHTML = ''
    setInstalledVisualFrames('data', [])
  }
})

it('Export PDF says which words are in the page picture only', async () => {
  const f = fixture()
  f.sheet().getRange('A1').setValue(1)
  const exportPdf = async () => ({ canceled: false, path: 'a.pdf', pictureTexts: ['0', 'North'] })
  vi.stubGlobal('desktopApi', { exportPdf })
  try {
    await handleExportPdf(f.pageLayout, f.sheet())
    const words = await openErrorText(getLang(), 'textInPdfPicture', { texts: '"North", "0"' })
    expect(f.messages.at(-1)).toBe(`${t('appPdfExported', { path: 'a.pdf' })} ${words}`)
  } finally {
    vi.unstubAllGlobals()
  }
}, 30_000)

it('a print waits for the install it asked for: the first one, one that comes after charts were there, and one that brings none', async () => {
  const f = fixture()
  // a sheet no other test installs in
  const id = f.sheet('total').getSheetId()
  const visual = { id: 'v2', sheetId: id, anchor: {} } as never
  Object.assign(f.state.file, { visuals: [visual] })
  const at = { fromRow: 0, fromColumn: 0, toRow: 4, toColumn: 2, marginX: 0, marginY: 0 }
  document.body.innerHTML = '<div data-print-visual="v2"><i>chart</i></div>'
  const box = vi
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: 1 } as DOMRect)
  /** The chart's height on paper when the asked install comes after 300 ms with `heights`. */
  const printed = async (...heights: number[]) => {
    const requestVisualInstall = () =>
      void setTimeout(
        () =>
          setInstalledVisualFrames(
            id,
            heights.map((height) => ({ visual, ...at, width: 100, height })),
          ),
        300,
      )
    const payload = await sheetPrintPayload({ requestVisualInstall }, f.sheet('total'), f.state)
    const page = new DOMParser().parseFromString(payload.html, 'text/html')
    return page.querySelector<HTMLElement>('.pv')?.style.height
  }
  try {
    expect(await printed(80)).toBe('60pt')
    expect(await printed(40)).toBe('30pt')
    const start = Date.now()
    // the chart's rows are all hidden
    expect(await printed()).toBeUndefined()
    expect(await printed()).toBeUndefined()
    // hang guard: the installs take 0.6 s, two waits to the limit 6 s
    expect(Date.now() - start).toBeLessThan(5000)
    expect(await printed(80)).toBe('60pt')
  } finally {
    box.mockRestore()
    document.body.innerHTML = ''
  }
}, 20_000)

it('the assistant prints without waiting again when all charts are hidden', async () => {
  const f = fixture()
  f.sheet().getRange('A1').setValue('Sales')
  const anchor = { fromRow: 1, fromColumn: 0, toRow: 4, toColumn: 2 }
  Object.assign(f.state.file, { visuals: [{ id: 'v1', sheetId: 'data', kind: 'chart', anchor }] })
  f.sheet().hideRows(1, 4)
  setInstalledVisualFrames('data', [])
  const start = Date.now()
  expect((await sheetPrintPayload({}, f.sheet(), f.state)).html).toContain('Sales')
  // hang guard: the payload must not wait for a chart that is hidden
  expect(Date.now() - start).toBeLessThan(2000)
})

it('a chart that is not ready is said to be missing from Print and Export PDF, unless it is outside the print area', async () => {
  const f = fixture()
  f.sheet().getRange('A1').setValue(1)
  const anchor = { fromRow: 0, fromColumn: 4, toRow: 9, toColumn: 8 }
  Object.assign(f.state.file, { visuals: [{ id: 'v1', sheetId: 'data', kind: 'chart', anchor }] })
  const exportPdf = vi.fn(async (_request: { visualsMissing?: boolean }) => ({
    canceled: false,
    path: 'a.pdf',
  }))
  vi.stubGlobal('desktopApi', { exportPdf, printWorkbook: async () => ({ ok: true }) })
  try {
    await handleExportPdf(f.pageLayout, f.sheet())
    expect(f.messages.at(-1)).toBe(
      `${t('appPdfExported', { path: 'a.pdf' })} ${t('appVisualsNotReady')}`,
    )
    expect(exportPdf.mock.lastCall![0].visualsMissing).toBe(true)
    await handlePrint(f.pageLayout, f.sheet())
    expect(f.messages.at(-1)).toBe(`${t('appPrintSent')} ${t('appVisualsNotReady')}`)
    f.state.editJournal.pageSetup.set('data', { printArea: 'A1:B4' })
    await handleExportPdf(f.pageLayout, f.sheet())
    expect(f.messages.at(-1)).toBe(t('appPdfExported', { path: 'a.pdf' }))
  } finally {
    vi.unstubAllGlobals()
  }
}, 30_000)

describe('Page Layout page breaks on an opened file', () => {
  it("the file's page breaks and the user's reach the print, but not with fit to pages", async () => {
    const f = fixture()
    f.sheet()
      .getRange('A1:C4')
      .setValues(Array.from({ length: 4 }, () => [1, 2, 3]))
    withFileBreaks(f, [1])
    f.select('B3')
    await f.run('page-layout:breaks:insert')
    const marked = async () => {
      const { html } = await sheetPrintPayload({}, f.sheet(), f.state)
      const doc = new DOMParser().parseFromString(html, 'text/html')
      const at = (selector: string) =>
        Array.from(doc.querySelectorAll(selector)).flatMap((line, index) =>
          line.hasAttribute('data-page-break') ? [index] : [],
        )
      return { rows: at('tbody > tr'), columns: at('col') }
    }
    expect(await marked()).toEqual({ rows: [1, 2], columns: [1] })
    await f.run('page-layout:fit-width:1')
    expect(await marked()).toEqual({ rows: [], columns: [] })
  })

  /** The file's own breaks, as the open read them (screen rows/columns). */
  const withFileBreaks = (f: Fixture, rowBreaks: number[] = [], colBreaks: number[] = []) => {
    f.state.sheetPageBreaks.set('data', { rowBreaks, colBreaks } as never)
  }

  it('page-layout:breaks:insert adds a row and a column break at the active cell', async () => {
    const f = fixture()
    withFileBreaks(f, [20])
    f.select('C5')
    await f.run('page-layout:breaks:insert')
    expect(saved(f)).toEqual({ sheetId: 'data', rowBreaks: [4, 20], colBreaks: [2] })
    expect(f.messages.at(-1)).toBe(t('appPageSetupRecorded', { note: t('appBreakInserted') }))
  })

  it('page-layout:breaks:insert on a full row places only the horizontal break', async () => {
    const f = fixture()
    withFileBreaks(f)
    f.select('A6:J6')
    await f.run('page-layout:breaks:insert')
    expect(saved(f)).toEqual({ sheetId: 'data', rowBreaks: [5], colBreaks: [] })
  })

  it('page-layout:breaks:insert at A1 has nowhere to break and changes nothing', async () => {
    const f = fixture()
    withFileBreaks(f)
    f.select('A1')
    await f.run('page-layout:breaks:insert')
    expect(saved(f)).toBeUndefined()
    expect(f.messages.at(-1)).toBe(t('appBreaksNeedCell'))
  })

  it('page-layout:breaks:remove removes the breaks at the active cell', async () => {
    const f = fixture()
    withFileBreaks(f, [4, 20], [2])
    f.select('C5')
    await f.run('page-layout:breaks:remove')
    expect(saved(f)).toEqual({ sheetId: 'data', rowBreaks: [20], colBreaks: [] })
    expect(f.messages.at(-1)).toBe(t('appPageSetupRecorded', { note: t('appBreakRemoved') }))
  })

  it('page-layout:breaks:remove where there is no break says so and changes nothing', async () => {
    const f = fixture()
    withFileBreaks(f, [20])
    f.select('C5')
    await f.run('page-layout:breaks:remove')
    expect(saved(f)).toBeUndefined()
    expect(f.messages.at(-1)).toBe(t('appBreakNoneHere'))
  })

  it('page-layout:breaks:reset journals no manual breaks for the save', async () => {
    const f = fixture()
    withFileBreaks(f, [4, 20], [2])
    f.select('C5')
    await f.run('page-layout:breaks:reset')
    expect(saved(f)).toEqual({ sheetId: 'data', rowBreaks: [], colBreaks: [] })
    expect(f.messages.at(-1)).toBe(t('appPageSetupRecorded', { note: t('appBreaksReset') }))
  })

  it('page-layout:breaks waits for a sheet whose breaks are not indexed yet', async () => {
    const f = fixture()
    f.select('C5')
    await f.run('page-layout:breaks:insert')
    expect(saved(f)).toBeUndefined()
    expect(f.messages.at(-1)).toBe(t('appBreaksNeedIndexed'))
  })
})

// set_page_setup takes one undo step (sheets-agent.md, Undo), so Undo takes the setting back
// for the save.
describe('Undo after a Page Layout print setting', () => {
  it.each([
    ['page-layout:orientation:landscape', 'orientation'],
    ['page-layout:margins:narrow', 'margins'],
    ['page-layout:paper:9', 'paperSize'],
    ['page-layout:fit-width:1', 'fitToWidth'],
    ['page-layout:print-gridlines:1', 'printGridlines'],
    ['page-layout:print-headings:1', 'printHeadings'],
    ['page-layout:print-area:set', 'printArea'],
    ['page-layout:print-area:clear', 'printArea'],
  ])('Undo takes back %s for the save', async (command, field) => {
    const f = fixture()
    f.select('B2:C3')
    await f.run(command)
    expect(saved(f)).toHaveProperty(field)
    await undo(f)
    expect(saved(f)).toBeUndefined()
  })
})
