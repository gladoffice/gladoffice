// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Former spills come from the original sheet (round 12):
// every cell inside an array range of the file as it was opened, other than the anchor and
// the cells the save wrote, loses its stored value, through the browser's own save path
// and in bands of rows alike; row operations move the ranges first.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import { workbookMetadata } from '../src/web/bridge'
import { requestBatch, withoutFormulaValues } from '../src/web/formula-results'
import type { WorkbookSaveRequest } from '../src/shared/desktop-api'
import { parts, save, saveRequest } from './helpers/browser-save'
import { nodeWorker } from './helpers/node-worker'

const FIXTURES = path.join(__dirname, '../../../fixtures/sheets')
const client = new XlsxWorkerClient({ workerFactory: nodeWorker, timeoutMs: 60_000 })
afterAll(() => client.dispose())

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
// A1 spills 1, 2, 3 down to A3; C5 is a plain value
const SPILL = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><f t="array" ref="A1:A3">SEQUENCE(3)</f><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c></row><row r="3"><c r="A3"><v>3</v></c></row><row r="5"><c r="C5"><v>7</v></c></row></sheetData></worksheet>`

const text = (bytes: Uint8Array, part: string) => new TextDecoder().decode(parts(bytes)[part])
const cell = (xml: string, address: string) =>
  new RegExp(`<c r="${address}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xml)?.[0]

/** The basic fixture with its first worksheet replaced by the spill sheet. */
async function spillBook() {
  const bytes = new Uint8Array(
    fs.readFileSync(path.join(FIXTURES, '08-formulas-basic-shared.xlsx')),
  )
  const meta = await workbookMetadata(
    await client.open<Record<string, unknown>>(bytes, 'b.xlsx', 'en'),
    {
      id: 'b',
      name: 'b.xlsx',
      bytes,
    },
  )
  await client.close(meta.sessionId)
  const sheet = Object.keys(parts(bytes))
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort()[0]!
  const book = await client.saveArchive(bytes, {
    replacements: [{ name: sheet, bytes: new TextEncoder().encode(SPILL) }],
  })
  return { book, sheet }
}

async function saved(
  edit: (sheetId: string) => {
    edits: unknown[]
    structuralOps?: WorkbookSaveRequest['structuralOps']
  },
  limits: { wholePartBytes?: number; bandRows?: number } = {},
) {
  const { book, sheet } = await spillBook()
  const meta = await workbookMetadata(
    await client.open<Record<string, unknown>>(book, 'b.xlsx', 'en'),
    {
      id: 'b',
      name: 'b.xlsx',
      bytes: book,
    },
  )
  try {
    const sheetId = meta.sheets[0]!.id
    const { edits, structuralOps = [] } = edit(sheetId)
    const request = { ...saveRequest(meta.sessionId, edits), structuralOps }
    const { saved: planned } = await save(client, book, meta, request)
    const sheetNames = new Map(meta.sheets.map((s) => [s.id, s.name]))
    const out = await withoutFormulaValues(client, planned, {
      ...limits,
      original: book,
      batch: requestBatch(request, sheetNames),
    })
    return text(out, sheet)
  } finally {
    await client.close(meta.sessionId)
  }
}

const writeA2 = (sheetId: string) => ({
  edits: [
    { sheetId, row: 1, column: 0, writeValue: true, value: 99 },
    { sheetId, row: 4, column: 2, writeValue: true, value: 8 },
  ],
})

it.each([
  ['whole', {}],
  ['in bands', { wholePartBytes: 0, bandRows: 1 }],
])(
  'a cell written inside a former spill keeps it; the rest lose theirs (%s)',
  async (_, limits) => {
    const xml = await saved(writeA2, limits)
    expect(cell(xml, 'A2')).toMatch(/<v>99<\/v>/)
    expect(cell(xml, 'A3') ?? '').not.toMatch(/<v[\s/>]/)
    expect(cell(xml, 'C5')).toMatch(/<v>8<\/v>/)
  },
  60_000,
)

it('a removed anchor row leaves the spill it had without values', async () => {
  const xml = await saved((sheetId) => ({
    edits: [{ sheetId, row: 3, column: 2, writeValue: true, value: 8 }],
    structuralOps: [{ sheetId, kind: 'remove-rows' as const, index: 0, count: 1 }],
  }))
  // old A2 and A3 are now A1 and A2: spilled values, never literals
  expect(cell(xml, 'A1') ?? '').not.toMatch(/<v[\s/>]/)
  expect(cell(xml, 'A2') ?? '').not.toMatch(/<v[\s/>]/)
  expect(cell(xml, 'C4')).toMatch(/<v>8<\/v>/)
}, 60_000)
