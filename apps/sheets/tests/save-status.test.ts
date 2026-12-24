// SPDX-License-Identifier: Apache-2.0
// The App's journal count as the shell's unsaved state (App.tsx, setPendingEdits).
import { expect, it, vi } from 'vitest'
import { pendingEditsReporter } from '../src/renderer/app/save-status'

it('a workbook opened with an empty journal is no edit, even after edits to the one before', async () => {
  const tell = vi.fn()
  let place: string | null = 'Data A1 one'
  const setNeedsSave = vi.fn()
  const setCount = vi.fn()
  const report = pendingEditsReporter({ setNeedsSave, setCount, said: () => place, tell })
  report(2)
  expect(tell).toHaveBeenLastCalledWith('Data A1 one', false)
  // Reopen as… after edits: the reopened file is not marked unsaved again
  tell.mockClear()
  setNeedsSave.mockClear()
  report(0, true)
  expect(tell).not.toHaveBeenCalled()
  expect(setNeedsSave).not.toHaveBeenCalled()
  expect(setCount).toHaveBeenLastCalledWith(0)
  // the first edit after it is one, and so is the same cell written again
  report(1)
  report(1)
  expect(tell).toHaveBeenCalledTimes(2)
  expect(setNeedsSave).toHaveBeenCalledWith(true)
  // the command's own report, after the listener's, is the same change
  place = null
  report(1)
  expect(tell).toHaveBeenCalledTimes(2)
  // later it is a change whose place nobody said
  await Promise.resolve()
  report(1)
  expect(tell).toHaveBeenLastCalledWith(null, false)
})
