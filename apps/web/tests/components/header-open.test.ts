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

const { default: Header } = await import('../../src/components/Header.svelte')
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
const key = (name: string) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))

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
