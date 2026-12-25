// SPDX-License-Identifier: Apache-2.0
// The App's journal count as the shell's unsaved state (App.tsx, setPendingEdits).
import { expect, it, vi } from 'vitest'
import { pendingEditsReporter } from '../src/renderer/app/save-status'

it('a workbook opened with an empty journal is no edit, even after edits to the one before', () => {
  const tell = vi.fn()
  const setNeedsSave = vi.fn()
  const setCount = vi.fn()
  const report = pendingEditsReporter({ setNeedsSave, setCount, tell })
  report(2, 'Data A1 one')
  expect(tell).toHaveBeenLastCalledWith('Data A1 one', undefined)
  // Reopen as… after edits: the reopened file is not marked unsaved again
  tell.mockClear()
  setNeedsSave.mockClear()
  report(0, null)
  expect(tell).not.toHaveBeenCalled()
  expect(setNeedsSave).not.toHaveBeenCalled()
  expect(setCount).toHaveBeenLastCalledWith(0)
  // the first edit after it is one, and so is the same cell written again
  report(1, 'Data A1 one')
  report(1, 'Data A1 one')
  expect(tell).toHaveBeenCalledTimes(2)
  expect(setNeedsSave).toHaveBeenCalledWith(true)
  // what follows by itself is saved, and nobody's
  report(1, '', 'sheet zoom')
  expect(tell).toHaveBeenLastCalledWith('', 'sheet zoom')
})
