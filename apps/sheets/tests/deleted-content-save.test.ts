// SPDX-License-Identifier: Apache-2.0
// What a person deletes in the editor leaves the saved file (docs/spec/editors/spreadsheet.md,
// Deleted content): the marked workbook of xlsx-gateway's tests through the browser's own save
// path, then a search of every part.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, expect, it } from 'vitest'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  planCellEditsToXlsx,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import type { WorkbookFile, WorkbookSaveRequest } from '../src/shared/desktop-api'
import { createEditJournal, recordSetRangeValues, toSaveEdits } from '../src/renderer/edit-journal'
import { workbookMetadata } from '../src/web/bridge'
import { changesValues, withoutFormulaValues } from '../src/web/formula-results'
import { parts, save, saveRequest } from './helpers/browser-save'
import { nodeWorker } from './helpers/node-worker'

const ROOT = path.join(__dirname, '../../..')
const MARKED = path.join(ROOT, 'packages/xlsx-gateway/tests/fixtures/deleted-content.xlsx')
const PIVOT = path.join(ROOT, 'fixtures/sheets/29-pivot-table.xlsx')
const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
afterAll(() => client.dispose())

type Sheet = (name: string) => string
const cleared = (sheetId: string, row: number, column: number) => ({
  sheetId,
  row,
  column,
  writeValue: true,
  value: null,
})

async function saved(
  file: string | Uint8Array,
  request: (
    sheet: Sheet,
    meta: WorkbookFile,
  ) => Partial<Record<keyof WorkbookSaveRequest, unknown>>,
): Promise<Record<string, Uint8Array>> {
  const bytes = typeof file === 'string' ? new Uint8Array(fs.readFileSync(file)) : file
  const name = typeof file === 'string' ? path.basename(file) : 'made.xlsx'
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  const meta = await workbookMetadata(raw, { id: name, name, bytes })
  try {
    const sheet: Sheet = (title) => meta.sheets.find((one) => one.name === title)!.id
    // the bridge's schema refuses a request that names no edit yet
    const base = saveRequest(meta.sessionId, [cleared(meta.sheets[0]!.id, 40, 9)])
    const full = { ...base, edits: [], ...request(sheet, meta) } as WorkbookSaveRequest
    const { saved: out } = await save(client, bytes, meta, full)
    return parts(changesValues(full) ? await withoutFormulaValues(client, out) : out)
  } finally {
    await client.close(meta.sessionId)
  }
}

const words = (package_: Record<string, Uint8Array>) =>
  Object.entries(package_)
    .map(([name, bytes]) => name + Buffer.from(bytes).toString('latin1').replaceAll('\0', ''))
    .join('\n')

const removal = (drawingIndex: number) => ({
  visualEdits: [{ drawingPath: 'xl/drawings/drawing1.xml', drawingIndex, remove: true }],
})

it.each<[string, Parameters<typeof saved>[1], string[]]>([
  [
    'cells (X1)',
    (sheet) => ({ edits: [2, 3, 4].map((row) => cleared(sheet('Main'), row, 0)) }),
    ['TKcelloverKT', 'TKcellreplKT', 'TKcellrichKT', 'TKphoneticKT'],
  ],
  [
    'rows, a hidden one too (X1)',
    (sheet) => ({
      structuralOps: [{ sheetId: sheet('Main'), kind: 'remove-rows', index: 8, count: 2 }],
    }),
    ['TKcellrowKT', 'TKcellhiddenKT'],
  ],
  [
    'every note and thread (X2, X6)',
    (sheet) => ({ noteStates: [{ sheetId: sheet('Main'), notes: [] }] }),
    ['TKthreadKT', 'TKreplyKT', 'TKthreadkeepKT', 'TKnoteKT', 'TKnotepicKT'],
  ],
  [
    'a chart’s category and series name (X3)',
    (sheet) => ({ edits: [cleared(sheet('Main'), 1, 0), cleared(sheet('Main'), 0, 2)] }),
    ['TKcellplainKT', 'TKseriesnameKT'],
  ],
  ['a shape filled with a picture (X4)', () => removal(4), ['TKfillpicKT']],
  ['a group of pictures (X4)', () => removal(5), ['TKgrouponeKT', 'TKgrouptwoKT']],
  ['a linked picture', () => removal(6), ['TKlinkedpicKT', 'TKpiclinkKT']],
  [
    'the header’s picture (X5)',
    (sheet) => ({ pageSetupStates: [{ sheetId: sheet('Main'), header: null }] }),
    ['TKheaderpicKT', 'TKheadertitleKT'],
  ],
  [
    'a row with a thread and a link (X7)',
    (sheet) => ({
      structuralOps: [{ sheetId: sheet('Main'), kind: 'remove-rows', index: 1, count: 1 }],
      noteStates: [
        {
          sheetId: sheet('Main'),
          notes: [{ row: 1, column: 2, author: 'TKnoteauthorKT', text: 'TKnoteKT' }],
        },
      ],
    }),
    ['TKthreadKT', 'TKreplyKT', 'TKlinkurlKT', 'TKlinktipKT', 'TKcellplainKT'],
  ],
  [
    'a sheet',
    (sheet, meta) => ({
      sheetOps: [{ kind: 'remove-sheet', sheetId: sheet('TKsheetnameKT') }],
      sheetOrder: meta.sheets.slice(0, 2).map(({ id }) => id),
    }),
    [
      ...['TKsheetcellKT', 'TKsheetnameKT', 'TKsheetlinkKT', 'TKsheetchartKT', 'TKprinterKT'],
      ...['TKsheetpictureKT', 'TKsheetchartcacheKT', 'TKsheetthreadKT'],
    ],
  ],
])(
  'the editor’s save drops %s',
  async (_name, request, gone) => {
    const before = words(parts(new Uint8Array(fs.readFileSync(MARKED))))
    const after = words(await saved(MARKED, request))
    expect(gone.filter((word) => !before.includes(word))).toEqual([])
    expect(gone.filter((word) => after.includes(word))).toEqual([])
    expect(after).toContain('TKpicturekeepKT')
  },
  60_000,
)

it('Refresh on a pivot table drops the records of deleted source rows (X8)', async () => {
  const cache = 'xl/pivotCache/pivotCacheDefinition1.xml'
  const after = await saved(PIVOT, () => ({ pivotCacheRefreshPaths: [cache] }))
  const records = Buffer.from(after['xl/pivotCache/pivotCacheRecords1.xml']!).toString()
  expect(records).toMatch(/<pivotCacheRecords\b[^>]* count="0"\/>$/)
})

it('a picture in a cell goes with the cleared cell, and Undo before the save keeps it', async () => {
  const marked = fs.readFileSync(MARKED)
  const none = Array.from({ length: 26 }, () => undefined)
  type Rest =
    Parameters<typeof planCellEditsToXlsx> extends [unknown, unknown, ...infer R] ? R : never
  const added = [
    {
      sheetName: 'Main',
      row: 29,
      column: 0,
      mediaType: 'image/png' as const,
      base64: Buffer.from('TKcellpictureKT').toString('base64'),
    },
  ]
  const rest = [...none.slice(0, 25), added] as unknown as Rest
  const plan = await planCellEditsToXlsx(await createBufferEntrySource(marked), [], ...rest)
  const bytes = new Uint8Array((await assembleWithJsZip(marked, plan)).buffer)
  const raw = await client.open<{ sessionId: string; sheets: { id: string }[] }>(
    bytes,
    'p.xlsx',
    'en',
  )
  const range = { startRow: 29, endRow: 29, startColumn: 0, endColumn: 0 }
  const sheetId = raw.sheets[0]!.id
  const read = await client.readRange<{ cells: { value: unknown }[] }>({
    sessionId: raw.sessionId,
    sheetId,
    range,
  })
  await client.close(raw.sessionId)
  const edits = async (...values: unknown[]) => {
    const journal = createEditJournal()
    for (const v of values) recordSetRangeValues(journal, 'sheet', { 29: { 0: { v } } })
    return words(
      await saved(bytes, (sheet) => ({
        edits: toSaveEdits(journal).map((edit) => ({ ...edit, sheetId: sheet('Main') })),
      })),
    )
  }
  expect(await edits(null)).not.toContain('TKcellpictureKT')
  const undone = await edits(null, read.cells[0]!.value)
  expect(undone).toContain('TKcellpictureKT')
  expect(undone).toMatch(/<c r="A30"[^>]* vm="1"/)
})
