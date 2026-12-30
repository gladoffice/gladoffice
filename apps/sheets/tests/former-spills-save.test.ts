// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors/spreadsheet.md, Former spills come from the original sheet (rounds 12
// and 13): every cell inside an array range of the file as it was opened, other than the
// anchor and the cells the save wrote, loses its stored value, through the browser's own
// save path; row operations move the ranges first, a duplicated sheet starts with its
// source's ranges, and a dynamic-array anchor keeps only itself as its extent, so a value
// written inside the old spill survives the next save too.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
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

const fixture = (name: string) => new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)))
const text = (bytes: Uint8Array, part: string) => new TextDecoder().decode(parts(bytes)[part])
const cell = (xml: string, address: string) =>
  new RegExp(`<c r="${address}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xml)?.[0]
const worksheet = (bytes: Uint8Array, index = 0) =>
  Object.keys(parts(bytes))
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort()[index]!

/** The basic fixture with its first worksheet replaced by the spill sheet. */
async function spillBook() {
  const bytes = fixture('08-formulas-basic-shared.xlsx')
  return client.saveArchive(bytes, {
    replacements: [{ name: worksheet(bytes), bytes: new TextEncoder().encode(SPILL) }],
  })
}

type Batch = (sheets: { id: string; name: string }[]) => {
  edits: unknown[]
  structuralOps?: WorkbookSaveRequest['structuralOps']
  sheetOps?: WorkbookSaveRequest['sheetOps']
  sheetOrder?: string[]
}

/** `book` saved with `batch` through the browser's steps: plan, then the values rule. */
async function saved(book: Uint8Array, batch: Batch) {
  const meta = await workbookMetadata(
    await client.open<Record<string, unknown>>(book, 'b.xlsx', 'en'),
    { id: 'b', name: 'b.xlsx', bytes: book },
  )
  try {
    const { edits, structuralOps = [], sheetOps = [], sheetOrder = [] } = batch(meta.sheets)
    const request = {
      ...saveRequest(meta.sessionId, edits, structuralOps),
      sheetOps,
      sheetOrder,
    }
    const { saved: planned } = await save(client, book, meta, request)
    const sheetNames = new Map(meta.sheets.map((s) => [s.id, s.name]))
    return await withoutFormulaValues(client, planned, {
      original: book,
      batch: requestBatch(request, sheetNames),
    })
  } finally {
    await client.close(meta.sessionId)
  }
}

it('a number cut from another sheet replaces the array formula after saving', async () => {
  const file = fixture('12-dynamic-arrays-errors.xlsx')
  const book = await client.saveArchive(file, {
    replacements: [
      '<c r="E1"><f t="array" ref="E1">SUM(A1:A3*B1:B3)</f><v>7</v></c>',
      '<c r="D1"><v>42</v></c>',
    ].map((cells, index) => ({
      name: worksheet(file, index),
      bytes: new TextEncoder().encode(
        `<worksheet xmlns="${MAIN}"><sheetData><row r="1">${cells}</row></sheetData></worksheet>`,
      ),
    })),
  })
  const out = await saved(book, ([main, side]) => ({
    edits: [],
    structuralOps: [
      {
        sheetId: side!.id,
        kind: 'move-range',
        from: parseRange('D1'),
        toSheet: main!.id,
        into: [main!.id],
        to: parseRange('E1'),
      },
    ],
  }))
  expect(cell(text(out, worksheet(book, 1)), 'D1')).toBeUndefined()
  expect(cell(text(out, worksheet(book)), 'E1')).toContain('<v>42</v>')
}, 60_000)

it('a cell written inside a former spill keeps it; the rest lose theirs', async () => {
  const book = await spillBook()
  const out = await saved(book, ([sheet]) => ({
    edits: [
      { sheetId: sheet!.id, row: 1, column: 0, writeValue: true, value: 99 },
      { sheetId: sheet!.id, row: 4, column: 2, writeValue: true, value: 8 },
    ],
  }))
  const xml = text(out, worksheet(book))
  expect(cell(xml, 'A2')).toMatch(/<v>99<\/v>/)
  expect(cell(xml, 'A3') ?? '').not.toMatch(/<v[\s/>]/)
  expect(cell(xml, 'C5')).toMatch(/<v>8<\/v>/)
}, 60_000)

it('a removed anchor row leaves the spill it had without values', async () => {
  const book = await spillBook()
  const out = await saved(book, ([sheet]) => ({
    edits: [{ sheetId: sheet!.id, row: 3, column: 2, writeValue: true, value: 8 }],
    structuralOps: [{ sheetId: sheet!.id, kind: 'remove-rows' as const, index: 0, count: 1 }],
  }))
  const xml = text(out, worksheet(book))
  // old A2 and A3 are now A1 and A2: spilled values, never literals
  expect(cell(xml, 'A1') ?? '').not.toMatch(/<v[\s/>]/)
  expect(cell(xml, 'A2') ?? '').not.toMatch(/<v[\s/>]/)
  expect(cell(xml, 'C4')).toMatch(/<v>8<\/v>/)
}, 60_000)

// Codex review 12, P1-1: a smaller dynamic array, a value below it, then a second save
it('a value written inside a shrunk spill survives a later save of the reopened file', async () => {
  const book = fixture('12-dynamic-arrays-errors.xlsx')
  const first = await saved(book, (sheets) => {
    const id = sheets.find((s) => s.name === 'Dynamic arrays')!.id
    return {
      edits: [
        { sheetId: id, row: 1, column: 12, writeValue: true, value: null, formula: '=SEQUENCE(2)' },
        { sheetId: id, row: 5, column: 12, writeValue: true, value: 99 },
      ],
    }
  })
  const part = worksheet(book)
  expect(cell(text(first, part), 'M6')).toMatch(/<v>99<\/v>/)
  expect(cell(text(first, part), 'M2')).toMatch(/ref="M2"/)
  const second = await saved(first, (sheets) => ({
    edits: [
      {
        sheetId: sheets.find((s) => s.name === 'Dynamic arrays')!.id,
        row: 0,
        column: 0,
        writeValue: true,
        value: 5,
      },
    ],
  }))
  expect(cell(text(second, part), 'M6')).toMatch(/<v>99<\/v>/)
}, 60_000)

// Codex review 12, P1-3: a duplicate keeps a value written inside its copied spill
it('a duplicated sheet keeps a value written inside the spill it copied', async () => {
  const book = fixture('12-dynamic-arrays-errors.xlsx')
  const out = await saved(book, (sheets) => {
    const source = sheets.find((s) => s.name === 'Dynamic arrays')!.id
    return {
      edits: [{ sheetId: 'copy', row: 5, column: 12, writeValue: true, value: 99 }],
      sheetOps: [
        { kind: 'duplicate-sheet' as const, sheetId: 'copy', name: 'Copy', sourceSheetId: source },
      ],
      sheetOrder: [...sheets.map((s) => s.id), 'copy'],
    }
  })
  const copy = Object.keys(parts(out)).find(
    (name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name) && !(name in parts(book)),
  )!
  expect(cell(text(out, copy), 'M6')).toMatch(/<v>99<\/v>/)
}, 60_000)
