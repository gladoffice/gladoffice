// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { cells, parts, slides, TASKS } from '../agent-evals/tasks.mjs'

const fixtures = join(import.meta.dirname, '../../fixtures')

test('an agent that does nothing solves no task', (t) => {
  for (const task of TASKS) {
    const dir = mkdtempSync(join(tmpdir(), 'agent-evals-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const before = {}
    for (const [name, from] of Object.entries(task.input ?? {})) {
      cpSync(join(fixtures, from), join(dir, name))
      before[name] = parts(fixtures, from)
    }
    const checks = Object.entries(task.checks(dir, before))
    assert.ok(
      checks.some(([, passed]) => !passed),
      task.id,
    )
    // what must stay as it is holds in an untouched file
    if (/over|in the file/.test(task.prompt))
      for (const [name, passed] of checks)
        if (name.endsWith('kept')) assert.ok(passed, task.id + ': ' + name)
  }
})

test('a formula of the wrong cells earns no credit', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-evals-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const scored = (revenue, total) => {
    const formulas = {
      ...Object.fromEntries([2, 3, 4, 5].map((r) => ['E' + r, revenue(r)])),
      E7: total,
    }
    const xml = Object.entries(formulas).map(([at, f]) => `<c r="${at}"><f>${f}</f></c>`)
    const sheet = `<worksheet><sheetData>${xml.join('')}</sheetData></worksheet>`
    writeFileSync(join(dir, 'sales.xlsx'), zipSync({ 'xl/worksheets/sheet1.xml': strToU8(sheet) }))
    const checks = TASKS.find(({ id }) => id === 'sheet-new').checks(dir)
    return [checks['revenue formulas'], checks['total formula']]
  }
  const own = (row) => `C${row}*$D${row}`
  assert.deepEqual(scored(own, 'SUM(E2:E5)'), [true, true])
  assert.deepEqual(
    scored(() => '[@Units]*[@Price]', 'SUM(Sales[Revenue])'),
    [true, true],
  )
  assert.deepEqual(scored(own, 'SUMPRODUCT(C2:C5,D2:D5)'), [true, true])
  assert.deepEqual(
    scored(() => 'C2*D2', 'SUM(E2:E4)'),
    [false, false],
  )
  assert.deepEqual(
    scored((row) => `C${row}*D${row}0`, 'SUM(E2:E50)'),
    [false, false],
  )
})

test('the readers of the scores find the text, the notes and the cells', () => {
  const deck = slides(parts(fixtures, 'slides/10-notes-sections-links.pptx'))
  assert.equal(deck.length, 7)
  assert.equal(deck[5].text[0], 'Support')
  const sheet = cells(parts(fixtures, 'sheets/08-formulas-basic-shared.xlsx'))
  assert.equal(Object.values(sheet).filter((c) => c.value === 'Laptops').length, 1)
})
