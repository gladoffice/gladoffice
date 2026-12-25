// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { buildEditorBundle } from '../univer.mjs'

let dir
let editor

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sheets-fidelity-editor-'))
  const file = join(dir, 'editor.mjs')
  await buildEditorBundle(file)
  editor = await import(pathToFileURL(file).href)
})

after(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

const cell = (row, column, value, formula, names = []) => ({ row, column, value, formula, names })

test('recalculate: the editor recomputes a formula, keeps the value of one Univer lacks, and falls back from an error', async () => {
  const { results, unsupported } = await editor.recalculate({
    sheets: [
      {
        name: 'S',
        cells: [
          cell(0, 0, 2),
          cell(0, 1, 3),
          cell(0, 2, 999, '=A1+B1'),
          cell(0, 3, 13, '=SUMPRODUCT(A1:B1,A1:B1)', ['SUMPRODUCT']),
          cell(0, 4, 5, '=FOO(1)', ['FOO']),
          cell(0, 5, 'abc', '=1+"x"'),
          cell(0, 6, '#DIV/0!', '=1/0'),
        ],
      },
    ],
    timeoutMs: 30_000,
  })
  const at = (column) => results.get(`S\u00000\u0000${column}`)
  assert.equal(at(2).kind, 'computed')
  assert.equal(at(2).raw.number, 5)
  assert.equal(at(3).raw.number, 13)
  assert.equal(at(4).kind, 'kept')
  assert.deepEqual(unsupported, ['FOO'])
  // plain arithmetic's own #VALUE! is not hidden; an error over a usable cached value is
  assert.equal(at(5).kind, 'computed')
  assert.equal(at(5).raw.formatted, '#VALUE!')
  assert.equal(at(6).kind, 'computed')
  assert.equal(at(6).raw.formatted, '#DIV/0!')
}, 60_000)

test('recalculate: a table reference is computed, and a formula with one result takes its own row', async () => {
  const cells = [
    cell(0, 0, 'Cost'),
    cell(1, 0, 2),
    cell(2, 0, 3),
    cell(1, 1, 999, '=SUM(Items[Cost])'),
    cell(1, 2, 999, '=Items[[#This Row],[Cost]]*10'),
    cell(2, 3, 999, '=A2:A3*2'),
    // an array of the file is kept with its results
    { ...cell(1, 4, 4, '=A2:A3*2'), arrayRef: 'E2:E3' },
  ]
  const range = { startRow: 0, endRow: 2, startColumn: 0, endColumn: 0 }
  const tables = [{ name: 'Items', range, columns: ['Cost'], headerRowCount: 1 }]
  const { results } = await editor.recalculate({
    sheets: [{ name: 'S', tables, cells }],
    timeoutMs: 30_000,
  })
  const answers = cells
    .filter(({ formula }) => formula)
    .map(({ row, column }) => results.get(`S\u0000${row}\u0000${column}`))
  assert.deepEqual(
    answers.map(({ raw }) => raw?.number),
    [5, 20, 6, undefined],
  )
  assert.equal(answers[3].kind, 'kept')
}, 60_000)

test('editorText: Univer pass and the editor fixes', () => {
  assert.equal(editor.editorText(0.0595, '0.0%'), '6.0%')
  assert.equal(editor.editorText(1.8744045912597986e-8, '0.0000000000'), '0.0000000187')
  assert.equal(editor.editorText('abc', '0;0;0;"T: "@'), 'T:\u00a0abc')
  assert.equal(editor.editorText(45000, 'm/d/yyyy'), '3/15/2023')
  assert.equal(editor.editorText(45000, 'm/d/yyyy', true), '3/16/2027')
  assert.equal(editor.editorText(1272057.8878000018, 'General'), '1272057.888')
  assert.equal(editor.editorText(true, 'General'), 'TRUE')
  assert.equal(editor.editorText('#N/A', '0.00'), '#N/A')
  assert.equal(editor.editorText(null, '0.00'), '')
})
