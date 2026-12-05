// SPDX-License-Identifier: Apache-2.0
// The top bar's "+" and its menu (docs/spec/shell.md, Header › New tab; Settings › Home).
import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, tick, unmount } from 'svelte'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: { get: async (_key: string, fallback: unknown) => fallback, set: async () => {} },
    autosave: {
      put: async () => {},
      remove: async () => {},
      get: async () => {},
      list: async () => [],
    },
    files: { recent: async () => [], get: async () => undefined },
  },
}))
vi.mock('../../src/lib/theme.svelte', () => ({
  theme: { choice: 'light', effective: 'light' },
  toggleTheme: vi.fn(),
}))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => 'en',
}))
vi.mock('../../src/prefetch', () => ({ prefetchEditor: vi.fn(), downloadEditor: vi.fn() }))
const openFiles = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/workspace.svelte', async (original) => ({
  ...(await original<object>()),
  openFiles,
}))
const createNew = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/new-link.svelte', async (original) => ({
  ...(await original<object>()),
  createNew,
}))
// jsdom has no top layer; browser E2E covers it
HTMLElement.prototype.showPopover ??= function (this: HTMLElement) {
  this.dataset.shown = ''
}
HTMLElement.prototype.hidePopover ??= function (this: HTMLElement) {
  delete this.dataset.shown
}

const { default: Header, tabScroll } = await import('../../src/components/Header.svelte')
const { setSetting } = await import('../../src/settings/store')
const { homeCategories } = await import('../../src/file-kind')
const { newCardRoute } = await import('../../src/new-links')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  setSetting('homeHeading', true)
  if (component) await unmount(component)
  component = undefined
  openFiles.mockReset()
  createNew.mockReset()
  document.body.replaceChildren()
})

const plus = () => document.getElementById('bar-open-button')!
const menuItems = () => [
  ...document.querySelectorAll<HTMLElement>('#new-tab-menu [role="menuitem"]'),
]
// a key pressed where the focus is, as the browser sends it
const key = (name: string) =>
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
  )

it('the "+" is always shown and opens a menu of the create cards and Open file', async () => {
  component = mount(Header, { target: document.body })
  flushSync()
  // shown whatever Settings › Home says, right after the tabs
  for (const heading of [true, false]) {
    setSetting('homeHeading', heading)
    flushSync()
    expect(plus().previousElementSibling?.classList.contains('tab-strip')).toBe(true)
  }
  expect(plus().title).toBe('newTabMenu')
  expect(plus().getAttribute('aria-label')).toBe('newTabMenu')
  expect(plus().getAttribute('aria-haspopup')).toBe('menu')
  expect(plus().getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(plus())
  flushSync()
  await tick()
  expect(plus().getAttribute('aria-expanded')).toBe('true')
  const menu = document.getElementById('new-tab-menu')!
  expect(menu.getAttribute('role')).toBe('menu')
  // one item per create card, in Home's order, icon only, named by the card's New action
  const kinds = [...menu.querySelectorAll<HTMLAnchorElement>('a.new-tab-kind')]
  expect(kinds.map((item) => item.dataset.kind)).toEqual(homeCategories.map(({ id }) => id))
  for (const [index, item] of kinds.entries()) {
    const id = homeCategories[index]!.id
    expect(item.getAttribute('href')).toBe(newCardRoute(id))
    expect(item.title).toBe(`action_${id}`)
    expect(item.getAttribute('aria-label')).toBe(`action_${id}`)
    expect(item.hasAttribute('data-opens-document')).toBe(true)
    expect(item.textContent!.trim()).toBe('')
  }
  // a plain click makes a new document of that kind and closes the menu
  fireEvent.click(kinds[1]!)
  flushSync()
  expect(createNew).toHaveBeenCalledWith(homeCategories[1])
  expect(document.getElementById('new-tab-menu')).toBeNull()
  // Open file opens the picker
  fireEvent.click(plus())
  flushSync()
  const open = menuItems().at(-1)!
  expect(open.textContent).toContain('openFile')
  fireEvent.click(open)
  flushSync()
  expect(openFiles).toHaveBeenCalledTimes(1)
  expect(document.getElementById('new-tab-menu')).toBeNull()
})

it('the "+" menu moves with the arrow keys and Escape gives the focus back', async () => {
  component = mount(Header, { target: document.body })
  flushSync()
  plus().focus()
  fireEvent.click(plus())
  flushSync()
  await tick()
  await tick()
  const items = menuItems()
  const last = items.length - 1
  expect(document.activeElement).toBe(items[0])
  key('ArrowRight')
  expect(document.activeElement).toBe(items[1])
  key('ArrowDown')
  expect(document.activeElement).toBe(items[5])
  key('End')
  expect(document.activeElement).toBe(items[last])
  key('ArrowDown')
  expect(document.activeElement).toBe(items[0])
  key('ArrowUp')
  expect(document.activeElement).toBe(items[last])
  key('Escape')
  flushSync()
  expect(document.getElementById('new-tab-menu')).toBeNull()
  expect(document.activeElement).toBe(plus())
})

it('the "+" menu takes only its own keys and closes when the focus leaves it', async () => {
  component = mount(Header, { target: document.body })
  flushSync()
  // another control that opens over the bar, such as the command palette
  const palette = document.body.appendChild(document.createElement('input'))
  fireEvent.click(plus())
  flushSync()
  await tick()
  await tick()
  expect(document.activeElement).toBe(menuItems()[0])
  // a key pressed elsewhere is not the menu's
  const elsewhere = new KeyboardEvent('keydown', {
    key: 'ArrowDown',
    bubbles: true,
    cancelable: true,
  })
  palette.dispatchEvent(elsewhere)
  expect(elsewhere.defaultPrevented).toBe(false)
  expect(document.activeElement).toBe(menuItems()[0])
  // the focus moves out: the menu closes and leaves the focus where it went
  palette.focus()
  flushSync()
  expect(document.getElementById('new-tab-menu')).toBeNull()
  expect(document.activeElement).toBe(palette)
  const after = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  palette.dispatchEvent(after)
  expect(after.defaultPrevented).toBe(false)
})

it('a second click on the "+" closes its menu, even when the item loses the focus first', async () => {
  component = mount(Header, { target: document.body })
  flushSync()
  fireEvent.click(plus())
  flushSync()
  await tick()
  await tick()
  expect(document.activeElement).toBe(menuItems()[0])
  // Safari: the press takes the focus from the item to nowhere, then the click follows
  fireEvent.pointerDown(plus())
  menuItems()[0]!.blur()
  flushSync()
  fireEvent.click(plus())
  flushSync()
  expect(document.getElementById('new-tab-menu')).toBeNull()
  expect(plus().getAttribute('aria-expanded')).toBe('false')
})

it('the active tab comes into view from its inline start, in either direction', () => {
  // the strip's box is 100 to 200, with 8 px padding; the tab's box, then the scroll step
  const area = { left: 100, right: 200 }
  for (const [rtl, box, by] of [
    // fits: the nearer edge
    [false, { left: 60, right: 140 }, -48],
    [false, { left: 180, right: 260 }, 68],
    [false, { left: 120, right: 180 }, 0],
    [true, { left: 60, right: 140 }, -48],
    [true, { left: 180, right: 260 }, 68],
    // wider than the strip: its start, the left edge in LTR, the right edge in RTL
    [false, { left: 150, right: 250 }, 42],
    [false, { left: 50, right: 150 }, -58],
    [true, { left: 150, right: 250 }, 58],
    [true, { left: 50, right: 150 }, -42],
  ] as const)
    expect(tabScroll(area, box, 8, rtl), JSON.stringify({ rtl, box })).toBe(by)
})
