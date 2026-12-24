// SPDX-License-Identifier: Apache-2.0
// What a person deletes in the editor leaves the saved file (docs/spec/editors/spreadsheet.md,
// Deleted content): the marked workbook of xlsx-gateway's tests through the browser's own save
// path, then a search of every part.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import type { WorkbookFile, WorkbookSaveRequest } from '../src/shared/desktop-api'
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
  file: string,
  request: (
    sheet: Sheet,
    meta: WorkbookFile,
  ) => Partial<Record<keyof WorkbookSaveRequest, unknown>>,
): Promise<Record<string, Uint8Array>> {
  const bytes = new Uint8Array(fs.readFileSync(file))
  const name = path.basename(file)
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
    'a cell of a sheet and of its copy made in the same save',
    (sheet, meta) => ({
      sheetOps: [
        { kind: 'duplicate-sheet', sheetId: 'copy', name: 'Copy', sourceSheetId: sheet('Main') },
      ],
      sheetOrder: [...meta.sheets.map(({ id }) => id), 'copy'],
      edits: [cleared(sheet('Main'), 1, 0), cleared('copy', 1, 0)],
    }),
    ['TKcellplainKT'],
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
