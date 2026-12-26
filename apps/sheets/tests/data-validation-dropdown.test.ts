// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { DOCS_NORMAL_EDITOR_UNIT_ID_KEY } from '@univerjs/core'
import { installActiveCellDataValidationChrome } from '../src/renderer/data-validation-dropdown'
import type { UniverRuntime } from '../src/renderer/univer-state'

const SCROLL = 'sheet.operation.scroll-to-range'
const SHOW = 'sheet.operation.show-data-validation-dropdown'
const HIDE = 'sheet.operation.hide-data-validation-dropdown'

let dispose = () => {}
afterEach(() => dispose())

/** The active cell C4, with a rule of `type`, beside an open list of two choices. */
function boot(type = 'list') {
  const executeCommand = vi.fn()
  const focus = vi.fn()
  const nothing = { dispose() {} }
  let editing = false
  const range = {
    getRow: () => 3,
    getLastRow: () => 3,
    getDataValidation: () => ({ getCriteriaType: () => type }),
  }
  const freeze = { startColumn: 0 }
  const chrome = installActiveCellDataValidationChrome({
    univerAPI: {
      Event: {},
      addEvent: () => nothing,
      registerComponent: () => nothing,
      getActiveWorkbook: () => ({
        getId: () => 'book',
        isCellEditing: () => editing,
        getActiveCell: () => ({ getRow: () => 3, getColumn: () => 2 }),
        getActiveSheet: () => ({
          getFreeze: () => freeze,
          getVisibleRange: () => ({ startRow: 40, startColumn: 8 }),
          getSheetId: () => 'sheet',
          getCellMergeData: () => range,
          getRowHeight: () => 20,
          addFloatDomToRange: () => nothing,
        }),
      }),
      executeCommand,
    },
    univer: { __getInjector: () => ({ get: () => ({ focus }) }) },
  } as unknown as UniverRuntime)
  dispose = chrome.dispose
  const row = '<div class="univer-cursor-pointer"></div>'
  document.body.innerHTML =
    `<div id="${DOCS_NORMAL_EDITOR_UNIT_ID_KEY}" contenteditable="true" tabindex="0"></div>` +
    `<input id="elsewhere"><div data-u-comp="sheets-dropdown-list"><input>${row}${row}</div>`
  const list = document.querySelector('[data-u-comp="sheets-dropdown-list"]')!
  const press = (target: Element, key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    target.dispatchEvent(event)
    return event
  }
  return {
    executeCommand,
    focus,
    freeze,
    press,
    edit: () => (editing = true),
    grid: document.getElementById(DOCS_NORMAL_EDITOR_UNIT_ID_KEY)!,
    elsewhere: document.querySelector('#elsewhere')!,
    search: list.querySelector('input')!,
    rows: [...list.querySelectorAll<HTMLElement>('div')],
  }
}

it("Escape in the search field of a cell's list closes the list and goes back to the grid", () => {
  const { executeCommand, focus, press, elsewhere, search } = boot()
  press(elsewhere, 'Escape')
  press(search, 'G')
  expect(executeCommand).not.toHaveBeenCalled()
  press(search, 'Escape')
  expect(executeCommand).toHaveBeenCalledWith(HIDE, {})
  expect(focus).toHaveBeenCalledTimes(1)
  dispose()
  press(search, 'Escape')
  expect(executeCommand).toHaveBeenCalledTimes(1)
})

it('Alt+Down in the grid opens the list of a list cell', () => {
  const { executeCommand, press, grid, elsewhere, edit } = boot()
  const alt = { altKey: true }
  press(grid, 'ArrowDown')
  press(grid, 'ArrowDown', { altKey: true, shiftKey: true })
  press(elsewhere, 'ArrowDown', alt)
  // a ribbon button, or nothing at all
  press(document.body, 'ArrowDown', alt)
  expect(executeCommand).not.toHaveBeenCalled()
  expect(press(grid, 'ArrowDown', alt).defaultPrevented).toBe(true)
  const cell = { unitId: 'book', subUnitId: 'sheet', row: 3, column: 2 }
  const range = { startRow: 3, endRow: 3, startColumn: 2, endColumn: 2 }
  // in view first: over a cell that is not, the list is hidden and has the focus all the same
  const opened = [
    [SCROLL, { range }],
    [SHOW, cell],
  ]
  expect(executeCommand.mock.calls).toEqual(opened)
  // the open editor's own key
  edit()
  press(grid, 'ArrowDown', alt)
  expect(executeCommand.mock.calls).toEqual(opened)
})

it('Alt+Down reveals a scrolled-away row in a frozen column', () => {
  const { grid, press, executeCommand, freeze } = boot()
  freeze.startColumn = 3
  press(grid, 'ArrowDown', { altKey: true })
  expect(executeCommand.mock.calls).toEqual([
    [SCROLL, { range: { startRow: 3, endRow: 3, startColumn: 8, endColumn: 8 } }],
    [SHOW, { unitId: 'book', subUnitId: 'sheet', row: 3, column: 2 }],
  ])
})

it('Down while the list opens cannot move the grid selection', () => {
  const { grid, press } = boot()
  const move = vi.fn()
  grid.addEventListener('keydown', move)
  grid.focus()
  press(grid, 'ArrowDown', { altKey: true })
  press(document.activeElement!, 'ArrowDown')
  expect(move).toHaveBeenCalledTimes(1)
})

it('an input method starts in the search field from a list choice', () => {
  const { search, rows, press } = boot()
  search.focus()
  press(search, 'ArrowDown')
  const key = press(rows[0]!, 'Process', { keyCode: 229 })
  expect(document.activeElement).toBe(search)
  expect(key.defaultPrevented).toBe(false)
})

it('Alt+Down on a cell without a list opens nothing', () => {
  const { executeCommand, press, grid } = boot('whole')
  press(grid, 'ArrowDown', { altKey: true })
  expect(executeCommand).not.toHaveBeenCalled()
})

it("the keys choose from a cell's list: arrows, Enter and a letter back to the search", () => {
  const { focus, press, search, rows } = boot()
  const picked: number[] = []
  rows.forEach((row, index) => row.addEventListener('click', () => picked.push(index)))
  search.focus()
  press(search, 'Enter')
  expect(picked).toEqual([])
  press(search, 'ArrowDown')
  expect(document.activeElement).toBe(rows[0])
  press(rows[0]!, 'ArrowDown')
  expect(document.activeElement).toBe(rows[1])
  press(rows[1]!, 'g')
  expect(document.activeElement).toBe(search)
  press(search, 'ArrowUp')
  press(rows[1]!, 'Enter')
  expect(picked).toEqual([1])
  expect(focus).toHaveBeenCalledTimes(1)
  // the first match of what is searched for
  search.focus()
  search.value = 'gi'
  press(search, 'Enter')
  expect(picked).toEqual([1, 0])
})
