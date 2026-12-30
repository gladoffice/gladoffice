// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, How far Undo goes back
import { IUndoRedoService } from '@univerjs/core'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { installJournalSuppressionUndoFilter } from '../src/renderer/univer-state'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

let f: ReturnType<typeof ribbonOpsFixture>
beforeEach(() => {
  installJournalSuppressionUndoFilter()
  f = ribbonOpsFixture()
  f.sheet().getSheet().getConfig().rowCount = 5000
})
afterEach(() => f.dispose())

const undos = async () => {
  await settle()
  let steps = 0
  const history = f.runtime.univer.__getInjector().get(IUndoRedoService)
  history.undoRedoStatus$.subscribe((status) => (steps = status.undos)).unsubscribe()
  return steps
}
const type = (count: number) => {
  for (let i = 1; i <= count; i++) f.sheet().getRange('B9').setValue(i)
}

it('Undo goes back 100 steps, not further', async () => {
  type(105)
  expect(await undos()).toBe(100)
  for (let i = 0; i < 100; i++) await f.runtime.univerAPI.undo()
  expect(f.sheet().getRange('B9').getValue()).toBe(5)
  await f.runtime.univerAPI.redo()
  expect(f.sheet().getRange('B9').getValue()).toBe(6)
}, 60_000)

it('of steps that write many cells, the newest 20 stay and older ones while they are small', async () => {
  const values = (i: number) => Array.from({ length: 4000 }, (_, r) => Array(10).fill(r + i))
  // 40,000 cells each, held as they were and as they are
  for (let i = 0; i < 23; i++) f.sheet().getRange(100, 0, 4000, 10).setValues(values(i))
  expect(await undos()).toBe(22)
  type(20)
  expect(await undos()).toBe(22)
  type(30)
  expect(await undos()).toBe(52)
}, 120_000)
