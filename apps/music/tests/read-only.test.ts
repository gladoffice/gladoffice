// SPDX-License-Identifier: Apache-2.0
// A score open in another window is read-only here (docs/spec/shell.md, Same file in several
// windows): the controller refuses every edit, Undo and Redo included, until Edit here.
import { expect, it } from 'vitest'
import { newScore } from '@gladoffice/music-core'
import { MusicController, READ_ONLY } from '../src/controller.svelte'

it('a score open in another window refuses edits, Undo and Redo', () => {
  const controller = new MusicController(newScore())
  expect(controller.apply([{ op: 'addBar', section: 'a' }])).toHaveProperty('step')
  const edited = controller.doc
  controller.lockedElsewhere = true
  const refused = controller.apply([{ op: 'addBar', section: 'a' }])
  // not the newer-file refusal: the shell's strip says why
  expect(refused).toHaveProperty('failure')
  expect(refused).not.toMatchObject({ failure: { error: READ_ONLY } })
  expect(controller.undo()).toBe(false)
  expect(controller.redo()).toBe(false)
  expect(controller.doc).toBe(edited)
  controller.lockedElsewhere = false
  expect(controller.undo()).toBe(true)
  expect(controller.doc).not.toBe(edited)
})
