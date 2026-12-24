// SPDX-License-Identifier: Apache-2.0
// A step of the editor's own lives as long as its entry of the grid's history: every one that
// Undo can reach works, and none is held beyond that, however long the session.
import { afterEach, expect, it } from 'vitest'
import { pushVisualUndo, topUndoElement, VISUAL_UNDO_COMMAND_ID } from '../src/renderer/univer-sync'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

let f: ReturnType<typeof ribbonOpsFixture>
afterEach(() => f.dispose())

it('a long session: Undo and Redo reach the steps of the history, and nothing holds the others', async () => {
  f = ribbonOpsFixture()
  const log: string[] = []
  for (let at = 0; at < 150; at++)
    pushVisualUndo(f.runtime, {
      undo: () => log.push(`undo ${at}`),
      redo: () => log.push(`redo ${at}`),
    })
  const press = async (id: string) => {
    await f.runtime.univerAPI.executeCommand(id)
    await settle()
  }
  const last = topUndoElement(f.runtime) as { undoMutations: { id: string; params: unknown }[] }
  expect(last.undoMutations).toMatchObject([
    { id: VISUAL_UNDO_COMMAND_ID, params: { step: {}, direction: 'undo' } },
  ])
  // the grid keeps 20 entries
  const reached = Array.from({ length: 20 }, (_, back) => 149 - back)
  for (let n = 0; n < 25; n++) await press('univer.command.undo')
  expect(log).toEqual(reached.map((at) => `undo ${at}`))
  log.length = 0
  for (let n = 0; n < 25; n++) await press('univer.command.redo')
  expect(log).toEqual(reached.reverse().map((at) => `redo ${at}`))
})
