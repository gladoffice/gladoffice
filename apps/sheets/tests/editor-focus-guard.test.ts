// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { DocSelectionRenderService } from '@univerjs/docs-ui'
import { installEditorFocusGuard } from '../src/web/editor-focus-guard'

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function selectionService() {
  const input = document.body.appendChild(document.createElement('textarea'))
  // The public focus method only needs its input; rendering a canvas is unnecessary.
  const service = Object.create(DocSelectionRenderService.prototype) as DocSelectionRenderService
  Object.defineProperty(service, '_input', { value: input })
  return { service, input }
}

it('Sheets cell focus stays inside the active editor window', () => {
  const { service, input } = selectionService()
  const active = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  cleanup.push(installEditorFocusGuard())
  service.focus()
  expect(document.activeElement).not.toBe(input)
  active.mockReturnValue(true)
  service.focus()
  expect(document.activeElement).toBe(input)
})

it("Sheets cell focus follows focus that arrives in the editor's page", async () => {
  // Firefox: the click that brings the window back fires focusin on the grid's canvas while
  // document.hasFocus() is still false, and Univer hands the focus to its input right then
  const { service, input } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  cleanup.push(installEditorFocusGuard())
  const canvas = document.body.appendChild(document.createElement('canvas'))
  canvas.tabIndex = 1
  canvas.dataset.uComp = 'render-canvas'
  canvas.focus()
  service.focus()
  expect(document.activeElement).toBe(input)
  // later, with the focus in another window, the grid stays out of it
  input.blur()
  await new Promise((resolve) => setTimeout(resolve))
  service.focus()
  expect(document.activeElement).not.toBe(input)
})

/** a File menu as FileMenu.svelte draws it: its trigger and its panel with one item */
function fileMenu() {
  const trigger = document.body.appendChild(document.createElement('button'))
  trigger.className = 'gladoffice-file-menu-trigger'
  const panel = document.body.appendChild(document.createElement('div'))
  panel.className = 'gladoffice-file-menu-panel'
  panel.setAttribute('role', 'menu')
  const item = panel.appendChild(document.createElement('button'))
  item.setAttribute('role', 'menuitem')
  return { trigger, item }
}
const press = (target: Element, type: 'pointerdown' | 'keydown', init: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    type === 'keydown'
      ? new KeyboardEvent(type, { bubbles: true, ...init })
      : new Event(type, { bubbles: true }),
  )

it('Sheets cell focus leaves the File menu the focus the user gave it', () => {
  // Univer's late start-up selection sync, a moment after the File menu opened or closed
  // (shell.md, File menu)
  const { service } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  cleanup.push(installEditorFocusGuard())
  const { trigger, item } = fileMenu()
  press(trigger, 'pointerdown')
  item.focus()
  service.focus()
  expect(document.activeElement).toBe(item)
  // Escape closes it and gives the focus back to File
  press(item, 'keydown')
  trigger.focus()
  service.focus()
  expect(document.activeElement).toBe(trigger)
})

it('Sheets cell focus leaves a control of the chrome the focus that the keyboard moved there', () => {
  // The start-up sync, after the shell handed the focus to File or Tab moved it on
  const { service, input } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  cleanup.push(installEditorFocusGuard())
  const header = document.body.appendChild(document.createElement('header'))
  header.className = 'excel-header'
  const { trigger } = fileMenu()
  const undo = document.createElement('button')
  header.append(trigger, undo)
  trigger.focus()
  service.focus()
  expect(document.activeElement).toBe(trigger)
  press(trigger, 'keydown', { key: 'Tab' })
  undo.focus()
  service.focus()
  expect(document.activeElement).toBe(undo)
  // the command that Enter runs on it hands the focus to the grid
  press(undo, 'keydown', { key: 'Enter' })
  service.focus()
  expect(document.activeElement).toBe(input)
  // so does a dialog's Enter, after the closing dialog gave its opener the focus
  press(document.body, 'keydown', { key: 'Enter' })
  undo.focus()
  service.focus()
  expect(document.activeElement).toBe(input)
})

it('Sheets cell focus leaves a ribbon tab the focus that an arrow key moved there', () => {
  // The start-up sync, after ArrowRight went from the Home tab to Insert (tab-keys.ts)
  const { service, input } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  cleanup.push(installEditorFocusGuard())
  const header = document.body.appendChild(document.createElement('header'))
  header.className = 'excel-header'
  const home = header.appendChild(document.createElement('button'))
  const insert = header.appendChild(document.createElement('button'))
  home.focus()
  press(home, 'keydown', { key: 'ArrowRight' })
  insert.focus()
  service.focus()
  expect(document.activeElement).toBe(insert)
  // an arrow in the grid keeps the cell's focus the grid's
  input.focus()
  press(input, 'keydown', { key: 'ArrowRight' })
  service.focus()
  expect(document.activeElement).toBe(input)
})

it('Sheets cell focus leaves an open ribbon menu the focus until a row is picked', () => {
  // The start-up sync, a moment after a press opened the Number format list: the list closes
  // when the focus goes elsewhere, so it flashed and was gone
  const { service, input } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  cleanup.push(installEditorFocusGuard())
  const header = document.body.appendChild(document.createElement('header'))
  header.className = 'excel-header'
  const trigger = header.appendChild(document.createElement('button'))
  trigger.setAttribute('aria-haspopup', 'listbox')
  const name = trigger.appendChild(document.createElement('span'))
  const row = header.appendChild(document.createElement('button'))
  press(name, 'pointerdown')
  trigger.focus()
  service.focus()
  expect(document.activeElement).toBe(trigger)
  // Safari focuses no clicked button: nothing has the focus while the list is open
  trigger.blur()
  document.documentElement.classList.add('gladoffice-popover-open')
  service.focus()
  expect(document.activeElement).toBe(document.body)
  document.documentElement.classList.remove('gladoffice-popover-open')
  service.focus()
  expect(document.activeElement).toBe(input)
  // the command of the picked row hands the focus to the grid
  press(name, 'pointerdown')
  press(row, 'pointerdown')
  trigger.focus()
  service.focus()
  expect(document.activeElement).toBe(input)
})

it('Sheets cell focus leaves an open ribbon list the focus while keys go through its rows', () => {
  // the start-up sync, after an arrow key at the list's end or a typed letter moved no focus
  const { service, input } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  cleanup.push(installEditorFocusGuard())
  const header = document.body.appendChild(document.createElement('header'))
  header.className = 'excel-header'
  const trigger = header.appendChild(document.createElement('button'))
  trigger.setAttribute('aria-haspopup', 'listbox')
  const row = header.appendChild(document.createElement('button'))
  row.setAttribute('role', 'option')
  press(trigger, 'pointerdown')
  press(trigger, 'keydown', { key: 'ArrowDown' })
  row.focus()
  for (const key of ['ArrowDown', 'c']) {
    press(row, 'keydown', { key })
    service.focus()
    expect(document.activeElement).toBe(row)
  }
  press(row, 'keydown', { key: 'Enter' })
  service.focus()
  expect(document.activeElement).toBe(input)
})

it('Sheets hands a chord pressed on File to the grid', () => {
  // chrome-key-route.ts focuses the grid for Ctrl+Z and the like pressed on the chrome
  const { service, input } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  cleanup.push(installEditorFocusGuard())
  const { trigger } = fileMenu()
  press(trigger, 'pointerdown')
  trigger.focus()
  press(trigger, 'keydown', { key: 'z', ctrlKey: true })
  service.focus()
  expect(document.activeElement).toBe(input)
  trigger.focus()
  press(trigger, 'keydown', { key: 'z', metaKey: true })
  service.focus()
  expect(document.activeElement).toBe(input)
})

it('Sheets disposal removes the press listeners with the focus guard', () => {
  const { service, input } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  installEditorFocusGuard()()
  const { trigger } = fileMenu()
  press(trigger, 'pointerdown')
  trigger.focus()
  service.focus()
  expect(document.activeElement).toBe(input)
})

it('Sheets cell focus follows a press outside the File menu', () => {
  const { service, input } = selectionService()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  cleanup.push(installEditorFocusGuard())
  const { trigger } = fileMenu()
  press(trigger, 'pointerdown')
  trigger.focus()
  // a press on a cell keeps File focused (Univer's canvas takes no focus), and the selection
  // it makes moves the focus to the cell editor
  press(document.body.appendChild(document.createElement('canvas')), 'pointerdown')
  service.focus()
  expect(document.activeElement).toBe(input)
  // Univer's own menus and any other control are the grid's to take back
  const other = document.body.appendChild(document.createElement('button'))
  other.setAttribute('role', 'menuitem')
  press(other, 'keydown')
  other.focus()
  service.focus()
  expect(document.activeElement).toBe(input)
})

it('Sheets disposal restores the original selection focus method', () => {
  const original = DocSelectionRenderService.prototype.focus
  const dispose = installEditorFocusGuard()
  expect(DocSelectionRenderService.prototype.focus).not.toBe(original)
  dispose()
  expect(DocSelectionRenderService.prototype.focus).toBe(original)
})
