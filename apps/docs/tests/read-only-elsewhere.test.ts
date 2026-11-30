// SPDX-License-Identifier: Apache-2.0
// The file is edited in another window (docs/spec/shell.md, Same file in several windows):
// Docs shows it in Read mode, and Edit here leaves Read mode unless the user chose it.
import { expect, it } from 'vitest'
import { lockReadMode } from '../src/web/read-only-elsewhere'

const owner = (readMode = false) => {
  const state = {
    readMode,
    setReadMode: (value: boolean) => void (state.readMode = value),
  }
  return state
}

it("the lock's read-only opens Read mode and Edit here leaves it", () => {
  const lock = lockReadMode()
  // the shell's word can come before the editor is ready
  lock.set(true)
  const docs = owner()
  lock.ready(docs)
  expect(docs.readMode).toBe(true)
  lock.set(false)
  expect(docs.readMode).toBe(false)
})

it('Edit here keeps the Read mode the user chose', () => {
  const lock = lockReadMode()
  const docs = owner(true)
  lock.ready(docs)
  lock.set(true)
  lock.set(false)
  expect(docs.readMode).toBe(true)
})
