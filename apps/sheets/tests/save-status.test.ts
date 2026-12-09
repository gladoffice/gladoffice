// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The App's journal count as the shell's unsaved state (App.tsx, setPendingEdits).
import { afterEach, expect, it, vi } from 'vitest'
import { pendingEditsReporter } from '../src/renderer/app/save-status'

afterEach(() => {
  delete (window as { desktopApi?: unknown }).desktopApi
})

it('a workbook opened with an empty journal is no edit, even after edits to the one before', () => {
  const notifyPendingEdits = vi.fn()
  ;(window as { desktopApi?: unknown }).desktopApi = { notifyPendingEdits }
  const setNeedsSave = vi.fn()
  const setCount = vi.fn()
  const report = pendingEditsReporter({ setNeedsSave, setCount })
  report(2)
  expect(notifyPendingEdits).toHaveBeenLastCalledWith(2)
  // Reopen as… after edits: the reopened file is not marked unsaved again
  notifyPendingEdits.mockClear()
  setNeedsSave.mockClear()
  report(0, true)
  expect(notifyPendingEdits).not.toHaveBeenCalled()
  expect(setNeedsSave).not.toHaveBeenCalled()
  expect(setCount).toHaveBeenLastCalledWith(0)
  // the first edit after it is one, and so is the same cell written again
  report(1)
  report(1)
  expect(notifyPendingEdits.mock.calls).toEqual([[1], [1]])
  expect(setNeedsSave).toHaveBeenCalledWith(true)
})
