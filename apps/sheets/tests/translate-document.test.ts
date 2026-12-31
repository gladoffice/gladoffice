// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Translate document in Sheets (docs/spec/translate-document.md, Workbooks): the copy through the
// real engine, Replace on the live grid.
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { DocumentChangedError } from '@gladoffice/ai-web/translate-document'
import { acceptTexts } from '@gladoffice/i18n/translate-texts'
import { createPlatform } from '@gladoffice/platform'
import type { WorkbookTextEdits } from '@gladoffice/sheets-core/workbook-texts'
import { createSheetsBridge } from '../src/web/bridge'
import { captureTexts, type CapturedTexts } from '../src/web/workbook-texts'
import { linkHost } from '../src/renderer/link-host'
import { translateOpenWorkbook, type TranslateContext } from '../src/renderer/translate-document'
import { InProcessWorker } from './helpers/in-process-worker'
import { value, workbookFixture } from './shared-agent-fixture'

const cleanups: (() => void)[] = []
beforeAll(() => vi.stubGlobal('Worker', InProcessWorker))
afterEach(() => cleanups.splice(0).forEach((clean) => clean()))
afterAll(() => vi.unstubAllGlobals())

/** The provider: the texts in capitals, their marks kept. */
const capitals = async ({ text }: { text: string }) =>
  JSON.stringify(
    (JSON.parse(text) as { id: string; text: string }[]).map(({ id, text }) => ({
      id,
      text: text.toUpperCase(),
    })),
  )
const progress = { signal: new AbortController().signal, onProgress() {} }

const NONE: WorkbookTextEdits = {
  sheets: ['Data', 'Total'],
  cells: [],
  names: [],
  charts: [],
  notes: [],
  pages: [],
}

/** The live grid with a capture whose texts are the names of its sheets and one cell. */
function grid(edits: Partial<WorkbookTextEdits> = {}) {
  let changed = false
  const captured = {
    texts: [
      { id: 's1/name', place: 'sheetName', at: 'Data', text: 'Data', runs: [{ text: 'Data' }] },
      { id: 's1/B1', place: 'cell', at: 'Data!B1', text: 'Work', runs: [{ text: 'Work' }] },
    ],
    kept: [{ place: 'cell', at: 'Data!C1', text: 'open', why: 'compared' }],
    sheets: ['Data', 'Total'],
    name: 'Test.xlsx',
    mimeType: '',
    unchanged: () => !changed,
    edits: async (given: Record<string, string>) => {
      acceptTexts(captured.texts, given)
      return {
        edits: {
          ...NONE,
          cells: [{ sheet: 'Data', row: 0, column: 1, value: given['s1/B1']! }],
          names: [{ sheet: 'Data', name: given['s1/name']! }],
          pages: [{ sheet: 'Data', header: { left: 'PLAN' } }],
          ...edits,
        },
        tooLong: [],
      }
    },
    copy: async () => ({ bytes: new Uint8Array(), tooLong: [] }),
  } as CapturedTexts
  const f = workbookFixture(true, false, undefined, undefined, undefined, {
    captureTexts: () => async () => captured,
  })
  cleanups.push(() => f.dispose())
  const sheet = f.workbook.getSheetBySheetId('data')!
  sheet.getRange('B1').setValue('Work')
  const ctx = {
    ...f.executorContext(),
    commitActiveEditor: async () => true,
    fullLoad: async () => {},
    askAi() {},
  } as TranslateContext
  const run = (replace = true) =>
    translateOpenWorkbook(
      ctx,
      async () => captured,
      'en',
      { lang: 'de', terms: '', replace },
      progress,
      undefined,
      capitals,
    )
  const now = () => ({
    name: sheet.getSheetName(),
    cell: sheet.getRange('B1').getValue(),
    formula: f.workbook.getSheetBySheetId('total')!.getRange('A1').getFormula(),
    header: ctx.state.editJournal.pageSetup.get('data')?.header,
  })
  return { f, ctx, run, now, change: () => (changed = true) }
}

it('a CSV is translated into a new .xlsx, and the tab stays', async () => {
  const bytes = strToU8('Task,Days\nPaint,3\n')
  const bridge = await createSheetsBridge({
    file: { id: 'p', name: 'Plan.csv', bytes, mimeType: 'text/csv', lastModified: 0 },
    platform: createPlatform(),
    lang: 'en',
    onDirty: () => {},
    onTitle: () => {},
    exportFile: async () => false,
  })
  cleanups.push(() => bridge.dispose())
  const openNew = vi.fn()
  linkHost.openNew = openNew
  cleanups.push(() => (linkHost.openNew = undefined))
  const { ctx } = grid()
  const done = await translateOpenWorkbook(
    ctx,
    () => captureTexts(bridge),
    'en',
    { lang: 'ar', terms: '', replace: false },
    progress,
    undefined,
    capitals,
  )
  expect(done).toMatchObject({ count: 4, failed: [], kept: [] })
  expect(openNew).not.toHaveBeenCalled()
  await done.open!()
  const file = openNew.mock.calls[0]![0] as { name: string; bytes: Uint8Array }
  expect(file.name).toBe('Plan-ar.xlsx')
  const parts = unzipSync(file.bytes)
  const xml = Object.values(parts)
    .map((part) => strFromU8(part))
    .join('\n')
  for (const text of ['TASK', 'DAYS', 'PAINT']) expect(xml).toContain(text)
  expect(strFromU8(parts['xl/worksheets/sheet1.xml']!)).toContain('rightToLeft="1"')
}, 60_000)

it('Replace is one undo step, with the sheet names in the formulas', async () => {
  const { f, run, now } = grid()
  const was = now()
  const done = await run()
  expect(done).toMatchObject({ count: 2, failed: [], kept: [{ at: 'Data!C1' }] })
  expect(done.open).toBeUndefined()
  expect(now()).toMatchObject({ name: 'DATA', cell: 'WORK', header: { left: 'PLAN' } })
  await f.runtime.univerAPI.undo()
  expect(now()).toEqual(was)
  await f.runtime.univerAPI.redo()
  expect(now()).toMatchObject({ name: 'DATA', cell: 'WORK', header: { left: 'PLAN' } })
})

it('Replace writes nothing into a workbook that could not be loaded in full', async () => {
  const { ctx, run, now } = grid()
  const was = now()
  ctx.state.flags.preloadComplete = false
  await expect(run()).rejects.toThrow('not loaded')
  expect(now()).toEqual(was)
})

it('formats within a cell are written as rich text', async () => {
  const plain = { bold: false, italic: false, underline: false, strikethrough: false }
  const rich = [
    { ...plain, text: 'TWO ' },
    { ...plain, text: 'words', bold: true },
  ]
  const { ctx, run } = grid({
    cells: [{ sheet: 'Data', row: 0, column: 1, value: 'TWO words', rich }],
  })
  await run()
  const entry = [...ctx.state.editJournal.cells.get('data')!.values()].find(
    (cell) => cell.value === 'TWO words',
  )
  expect(entry?.rich?.at(-1)).toMatchObject({ text: 'words', bold: true })
})

it('a workbook that changed meanwhile, or is protected, is not replaced', async () => {
  const { ctx, run, now, change } = grid()
  const was = now()
  change()
  await expect(run()).rejects.toThrow(DocumentChangedError)
  ctx.state.sheetProtections.set('total', { protected: true, hasPassword: false })
  await expect(run()).rejects.toThrow('protected')
  expect(now()).toEqual(was)
})

it('a chart made in this session keeps its title and is named', async () => {
  const text = { id: 's1/chart1/title', place: 'chart', text: 'Sales', runs: [{ text: 'Sales' }] }
  const { run } = grid({
    charts: [{ chartPath: 'xl/charts/chart1.xml', title: 'SALES', texts: [text as never] }],
  })
  expect((await run()).failed).toMatchObject([{ place: 'chart', text: 'Sales' }])
})

it('the assistant reads the texts and writes them alone, and Undo run takes them back', async () => {
  const { f, now, change } = grid()
  const was = now()
  await f.begin()
  const read = value(
    await f.surface.execute({
      runId: 'run',
      call: { id: 'ctx', name: 'get_workbook_context', input: { texts: 0 } },
    }),
  )
  expect(JSON.parse(read.output)).toEqual({
    texts: [
      { id: 's1/name', place: 'sheetName', text: 'Data' },
      { id: 's1/B1', place: 'cell', text: 'Work' },
    ],
  })
  const op = { op: 'writeTexts', texts: { 's1/name': 'Daten', 's1/B1': 'Arbeit' }, lang: 'de' }
  const write = async (...operations: unknown[]) =>
    value(await f.execute({ summary: 'Translate', operations }))
  expect((await write(op, { op: 'setCell', address: 'A1', value: 1 })).output).toMatch(/alone/)
  expect((await write({ ...op, texts: { x: 'y' } })).isError).toBe(true)
  expect(now()).toEqual(was)
  expect(await write(op)).toMatchObject({ mutated: true, output: 'The texts were written.' })
  expect(now()).toMatchObject({ name: 'Daten', cell: 'Arbeit' })
  await f.end()
  await f.undo()
  expect(now()).toEqual(was)
  change()
  await f.begin('again')
  const late = value(await f.execute({ summary: 'Translate', operations: [op] }, 'again'))
  expect(late.output).toMatch(/changed meanwhile/)
})
