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
} from '@univerjs/ui'
import { installUniverMenuKeys } from '../src/renderer/univer-menu-keys'

const row = (label: string, more = '') => `<div><button>${label}${more}</button></div>`
const ARROW = '<svg></svg>'
let dispose = () => {}
let grid: HTMLElement
let tab: HTMLElement
let popup: HTMLElement
const menus = { activeMenuId: null as string | null, hideActiveMenu: () => {} }
const trigger = vi.fn()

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
      ${row('Copy')}${row('Clear', ARROW)}<div><button disabled>Cut</button></div>${row('Удалить')}${row('Sort')}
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
  ])
  const runtime = { univer: { __getInjector: () => ({ get: (id: unknown) => services.get(id) }) } }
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
  await open(grid)
  press('ArrowUp')
  expect(focused()).toBe('Sort')
  press('ArrowDown')
  expect(focused()).toBe('Copy')
  press('c')
  expect(focused()).toBe('Clear')
  press('c')
  expect(focused()).toBe('Copy')
  press('у')
  expect(focused()).toBe('Удалить')
  // a Russian layout under an English label: the key's Latin place
  press('ы', { code: 'KeyS' })
  expect(focused()).toBe('Sort')
  press('Home')
  expect(focused()).toBe('Copy')
  press('End')
  expect(focused()).toBe('Sort')
})

it('Sheets submenu: → opens it on its count box, which keeps the digits, and ← closes it alone', async () => {
  await open(grid)
  press('ArrowDown')
  const owner = document.activeElement!
  let left = false
  owner.addEventListener('mouseover', () => {
    const sub = document.createElement('div')
    sub.setAttribute('data-u-context-menu-submenu', 'true')
    sub.style.visibility = 'hidden'
    sub.innerHTML = row('Insert', '<input value="1" />') + row('Formats')
    sub.addEventListener('mouseout', (event) => (left = event.relatedTarget === popup))
    document.body.append(sub)
    requestAnimationFrame(() => (sub.style.visibility = 'visible'))
  })
  press('ArrowRight')
  await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'))
  expect(press('3').defaultPrevented).toBe(false)
  press('ArrowDown')
  expect(focused()).toBe('Formats')
  press('ArrowLeft')
  expect(document.activeElement).toBe(owner)
  expect(left).toBe(true)
  expect(menus.activeMenuId).not.toBeNull()
  // right to left, the arrows change places
  popup.style.direction = 'rtl'
  expect(press('ArrowRight').defaultPrevented).toBe(false)
  expect(press('ArrowLeft').defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'))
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

it('Shift+F6 goes from the Sheets grid to the sheet tabs, on to the top bar, and Escape back', () => {
  const region = () => dispatchEvent(new Event('gladoffice-previous-region', { cancelable: true }))
  grid.focus()
  expect(region()).toBe(false)
  expect(document.activeElement).toBe(tab)
  // not taken: the shell's top bar is next
  expect(region()).toBe(true)
  press('Escape')
  expect(document.activeElement).toBe(grid)
})
