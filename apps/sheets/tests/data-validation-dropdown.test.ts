// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { installActiveCellDataValidationChrome } from '../src/renderer/data-validation-dropdown'
import type { UniverRuntime } from '../src/renderer/univer-state'

it("Escape in the search field of a cell's list closes the list and goes back to the grid", () => {
  const executeCommand = vi.fn()
  const focus = vi.fn()
  const nothing = { dispose() {} }
  const chrome = installActiveCellDataValidationChrome({
    univerAPI: {
      Event: {},
      addEvent: () => nothing,
      registerComponent: () => nothing,
      getActiveWorkbook: () => null,
      executeCommand,
    },
    univer: { __getInjector: () => ({ get: () => ({ focus }) }) },
  } as unknown as UniverRuntime)
  document.body.innerHTML = '<input><div data-u-comp="sheets-dropdown-list"><input></div>'
  const [elsewhere, search] = [...document.querySelectorAll('input')]
  const press = (target: Element, key: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  press(elsewhere!, 'Escape')
  press(search!, 'G')
  expect(executeCommand).not.toHaveBeenCalled()
  press(search!, 'Escape')
  expect(executeCommand).toHaveBeenCalledWith('sheet.operation.hide-data-validation-dropdown', {})
  expect(focus).toHaveBeenCalledTimes(1)
  chrome.dispose()
  press(search!, 'Escape')
  expect(executeCommand).toHaveBeenCalledTimes(1)
})
