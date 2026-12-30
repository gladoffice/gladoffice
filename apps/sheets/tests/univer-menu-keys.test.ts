// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Menus from the keyboard. Univer's menus are drawn here by
// hand as its ContextMenuPanel draws them; sheets-menu-keys.spec.ts runs the real ones.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DOCS_NORMAL_EDITOR_UNIT_ID_KEY } from '@univerjs/core'
import {
  ContextMenuPosition,
  IContextMenuHostService,
  IContextMenuService,
  ILayoutService,
  IShortcutService,
} from '@univerjs/ui'
import { installUniverMenuKeys } from '../src/renderer/univer-menu-keys'

const row = (label: string, more = '') => `<div><button>${label}${more}</button></div>`
const owner = (label: string) =>
  `<div><button aria-haspopup="menu" aria-controls="sub-${label}">${label}</button></div>`
let dispose = () => {}
let grid: HTMLElement
let tab: HTMLElement
let popup: HTMLElement
const menus = { activeMenuId: null as string | null, hideActiveMenu: () => {} }
const trigger = vi.fn()
let editing = false
/** Univer's own shortcuts, which move the cell: its listener comes before ours */
let univerKeys = true

/** what Univer does when a menu opens: the popup comes into view a frame later */
function show(id: string): void {
  menus.activeMenuId = id
  requestAnimationFrame(() => (popup.style.left = '40px'))
}

beforeEach(() => {
  document.body.innerHTML = `<div id="univer-container">
      <div id="__editor_${DOCS_NORMAL_EDITOR_UNIT_ID_KEY}" tabindex="-1" contenteditable="true"></div>
      <div data-u-comp="slide-tab-item" tabindex="0" aria-selected="true"><span>Sheet1</span></div>
    </div>
    <section class="univer-popup" style="left: -9997px">
      ${row('Copy')}${owner('Clear')}<div><button disabled>Cut</button></div>${row('Удалить')}${owner('Sort')}
    </section>`
  grid = document.querySelector('[contenteditable]')!
  tab = document.querySelector('[data-u-comp]')!
  popup = document.querySelector('section')!
  menus.hideActiveMenu = () => {
    menus.activeMenuId = null
    popup.style.left = '-9997px'
  }
  trigger.mockReset().mockImplementation(() => show('desktop-context-menu'))
  tab.addEventListener('contextmenu', () => show('sheetbar-tabs-context-menu-1'))
  const services = new Map<unknown, unknown>([
    [IContextMenuHostService, menus],
    [IContextMenuService, { triggerContextMenu: trigger }],
    [ILayoutService, { focus: () => grid.focus() }],
    [
      IShortcutService,
      {
        forceDisable: () => {
          univerKeys = false
          return { dispose: () => (univerKeys = true) }
        },
      },
    ],
  ])
  editing = false
  univerKeys = true
  const runtime = {
    univer: { __getInjector: () => ({ get: (id: unknown) => services.get(id) }) },
    univerAPI: { getActiveWorkbook: () => ({ isCellEditing: () => editing }) },
  }
  dispose = installUniverMenuKeys(runtime as never, () => ({
    type: ContextMenuPosition.ROW_HEADER,
    clientX: 7,
    clientY: 9,
  })).dispose
})
afterEach(() => {
  dispose()
  menus.activeMenuId = null
})

const focused = () => document.activeElement?.textContent
function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  document.activeElement!.dispatchEvent(event)
  return event
}
function submenu(owner: string, rows: string): HTMLElement {
  const sub = document.createElement('div')
  sub.setAttribute('data-u-context-menu-submenu', 'true')
  sub.id = `sub-${owner}`
  sub.style.visibility = 'hidden'
  sub.innerHTML = rows
  document.body.append(sub)
  return sub
}
async function open(from: HTMLElement): Promise<void> {
  from.focus()
  expect(press('F10', { shiftKey: true }).defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(focused()).toBe('Copy'))
}

it('Sheets grid opens the active cell menu by Shift+F10 and the Menu key, and Escape goes back', async () => {
  await open(grid)
  expect(trigger.mock.calls[0]![0]).toMatchObject({ clientX: 7, clientY: 9 })
  expect(trigger.mock.calls[0]![1]).toBe(ContextMenuPosition.ROW_HEADER)
  press('Escape')
  expect(menus.activeMenuId).toBeNull()
  expect(document.activeElement).toBe(grid)
  press('ContextMenu')
  expect(trigger).toHaveBeenCalledTimes(2)
})

it('Sheets menu keys: arrows go round, Home and End, letters in any script, no disabled row', async () => {
  let now = 0
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  await open(grid)
  press('ArrowUp')
  expect(focused()).toBe('Sort')
  press('ArrowDown')
  expect(focused()).toBe('Copy')
  press('c')
  expect(focused()).toBe('Clear')
  press('c')
  expect(focused()).toBe('Copy')
  // letters typed together spell a name; after a pause a new one starts
  now += 1000
  press('c')
  expect(focused()).toBe('Clear')
  press('o')
  expect(focused()).toBe('Copy')
  now += 1000
  press('у')
  expect(focused()).toBe('Удалить')
  // a Russian layout under an English label: the key's Latin place
  now += 1000
  press('ы', { code: 'KeyS' })
  expect(focused()).toBe('Sort')
  press('Home')
  expect(focused()).toBe('Copy')
  press('End')
  expect(focused()).toBe('Sort')
  vi.restoreAllMocks()
})

it('Sheets submenu: → opens it on its count box, which keeps the digits, and ← closes it alone', async () => {
  await open(grid)
  press('ArrowDown')
  const clear = document.activeElement!
  // the pointer rests on another row, whose submenu is open
  const hovered = submenu('Sort', row('Ascending'))
  hovered.style.visibility = 'visible'
  let left: EventTarget | null = null
  let other: EventTarget | null = null
  hovered.addEventListener('mouseout', (event) => (other = event.relatedTarget))
  clear.addEventListener('click', () => {
    const sub = submenu('Clear', row('Insert', '<input value="1" />') + row('Formats'))
    sub.addEventListener('mouseout', (event) => (left = event.relatedTarget))
    requestAnimationFrame(() => (sub.style.visibility = 'visible'))
  })
  press('ArrowRight')
  expect(other).toBe(popup)
  await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'))
  expect(press('3').defaultPrevented).toBe(false)
  press('ArrowDown')
  expect(focused()).toBe('Formats')
  press('ArrowLeft')
  expect(document.activeElement).toBe(clear)
  expect(left).toBe(popup)
  expect(menus.activeMenuId).not.toBeNull()
  // right to left, the arrows change places
  popup.style.direction = 'rtl'
  expect(press('ArrowRight').defaultPrevented).toBe(false)
  expect(press('ArrowLeft').defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'))
})

it('keys pressed before a Sheets menu is drawn reach neither the grid nor a row', async () => {
  grid.focus()
  press('F10', { shiftKey: true })
  // placed but not visible yet, the menu refuses the focus once
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementationOnce(() => {})
  const grids = vi.fn()
  grid.addEventListener('keydown', grids)
  expect(press('ArrowDown').defaultPrevented).toBe(true)
  expect(grids).not.toHaveBeenCalled()
  expect(univerKeys).toBe(false)
  await vi.waitFor(() => expect(focused()).toBe('Copy'))
  expect(univerKeys).toBe(true)
  press('ArrowDown')
  expect(focused()).toBe('Clear')
})

it('a Sheets menu opened by the pointer takes the keys from the first arrow', async () => {
  grid.focus()
  show('desktop-context-menu')
  await vi.waitFor(() => expect(popup.style.left).toBe('40px'))
  press('c')
  expect(document.activeElement).toBe(grid)
  press('ArrowDown')
  expect(focused()).toBe('Copy')
})

it('Sheets tab menu: Escape, a command and a new name leave the focus on the tab', async () => {
  await open(tab)
  press('Escape')
  expect(document.activeElement).toBe(tab)
  await open(tab)
  popup.addEventListener('click', () => menus.hideActiveMenu())
  ;(document.activeElement as HTMLElement).click()
  await vi.waitFor(() => expect(document.activeElement).toBe(tab))
  // renaming, the tab is a text field
  const name = tab.querySelector('span')!
  name.setAttribute('contenteditable', 'true')
  name.tabIndex = -1
  name.focus()
  expect(press('F10', { shiftKey: true }).defaultPrevented).toBe(false)
  name.addEventListener('keydown', () => name.blur())
  press('Enter')
  expect(document.activeElement).toBe(document.body)
  await vi.waitFor(() => expect(document.activeElement).toBe(tab))
})

it('Shift+F6 goes from the Sheets grid to the sheet tabs and leaves the next one to the shell, and Escape back', () => {
  const region = () => dispatchEvent(new Event('gladoffice-previous-region', { cancelable: true }))
  grid.focus()
  expect(region()).toBe(false)
  expect(document.activeElement).toBe(tab)
  // not taken: the status bar is next (@gladoffice/ui/region-keys)
  expect(region()).toBe(true)
  press('Escape')
  expect(document.activeElement).toBe(grid)
  // an open cell editor leaves it to the shell: the status bar
  editing = true
  expect(region()).toBe(true)
  expect(document.activeElement).toBe(grid)
})
