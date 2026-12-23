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

// opens the menu and waits for its first item to take the focus
async function openMenu(): Promise<void> {
  fireEvent.click(plus())
  flushSync()
  await tick()
  await tick()
  expect(document.activeElement).toBe(menuItems()[0])
}
const isOpen = () => document.getElementById('new-tab-menu') !== null

it('the "+" menu closes as the other menus do: the "+", a press outside, Escape, Tab', async () => {
  component = mount(Header, { target: document.body })
  flushSync()
  const outside = document.body.appendChild(document.createElement('input'))
  // the "+" toggles it, even when (Safari) its press takes the focus from the item to nowhere
  await openMenu()
  fireEvent.pointerDown(plus())
  menuItems()[0]!.blur()
  fireEvent.click(plus())
  flushSync()
  expect(isOpen()).toBe(false)
  expect(plus().getAttribute('aria-expanded')).toBe('false')
  // a press outside closes it
  await openMenu()
  fireEvent.pointerDown(outside)
  flushSync()
  expect(isOpen()).toBe(false)
  // Escape closes it and gives the focus back to the "+"
  await openMenu()
  key('Escape')
  flushSync()
  expect(isOpen()).toBe(false)
  expect(document.activeElement).toBe(plus())
  // Tab closes it
  await openMenu()
  key('Tab')
  flushSync()
  expect(isOpen()).toBe(false)
})

it('a cancelled press on the "+" leaves its menu open and still closable', async () => {
  component = mount(Header, { target: document.body })
  flushSync()
  await openMenu()
  // pressed on the "+", the focus gone from the item, released elsewhere: no click
  fireEvent.pointerDown(plus())
  menuItems()[0]!.blur()
  fireEvent.pointerUp(document.body)
  fireEvent.pointerCancel(plus())
  flushSync()
  expect(isOpen()).toBe(true)
  expect(plus().getAttribute('aria-expanded')).toBe('true')
  // Escape still closes it and gives the focus back to the "+"
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
  flushSync()
  expect(isOpen()).toBe(false)
  expect(document.activeElement).toBe(plus())
})

it('the "+" menu closes when the focus moves to another control, and stays on the "+"', async () => {
  component = mount(Header, { target: document.body })
  flushSync()
  const other = document.body.appendChild(document.createElement('button'))
  await openMenu()
  // the focus going back to the "+" keeps it open (its own press toggles it)
  plus().focus()
  flushSync()
  expect(isOpen()).toBe(true)
  // the focus moving anywhere else, as Ctrl+F6 does, closes it and stays there
  other.focus()
  flushSync()
  expect(isOpen()).toBe(false)
  expect(document.activeElement).toBe(other)
})

it('the "+" menu takes only its own keys', async () => {
  component = mount(Header, { target: document.body })
  flushSync()
  // another control over the bar, such as the command palette
  const palette = document.body.appendChild(document.createElement('input'))
  await openMenu()
  const elsewhere = new KeyboardEvent('keydown', {
    key: 'ArrowDown',
    bubbles: true,
    cancelable: true,
  })
  palette.dispatchEvent(elsewhere)
  expect(elsewhere.defaultPrevented).toBe(false)
  expect(document.activeElement).toBe(menuItems()[0])
})

it('the AI button opens the key tab until a usable configuration exists, history or not', async () => {
  const { agentDock } = await import('../../src/lib/agent-dock.svelte')
  const { ai } = await import('../../src/lib/workspace.svelte')
  component = mount(Header, { target: document.body })
  flushSync()
  const button = document.getElementById('ai-button')!
  ai.available = false
  fireEvent.click(button)
  expect(agentDock).toMatchObject({ open: true, tab: 'key' })
  fireEvent.click(button)
  expect(agentDock.open).toBe(false)
  ai.available = true
  fireEvent.click(button)
  expect(agentDock).toMatchObject({ open: true, tab: 'assistant' })
  fireEvent.click(button)
  ai.available = false
})

it('the AI button pressed before the settings are read moves to the assistant once they prove usable', async () => {
  vi.resetModules()
  const { default: FreshHeader } = await import('../../src/components/Header.svelte')
  const { agentDock } = await import('../../src/lib/agent-dock.svelte')
  const { setUsable } = await import('../../src/lib/ai-in-use.svelte')
  const { flushSync: flush, mount: add, unmount: remove } = await import('svelte')
  const header = add(FreshHeader, { target: document.body })
  flush()
  const button = document.getElementById('ai-button')!
  fireEvent.click(button)
  expect(agentDock).toMatchObject({ open: true, tab: 'key' })
  const { focusRequest } = agentDock
  setUsable(true)
  expect(agentDock).toMatchObject({ open: true, tab: 'assistant', focusRequest: focusRequest + 1 })
  // later settings changes move nothing: the user, or the ready offer, chooses the tab
  setUsable(false)
  fireEvent.click(button)
  fireEvent.click(button)
  expect(agentDock).toMatchObject({ open: true, tab: 'key' })
  setUsable(true)
  expect(agentDock.tab).toBe('key')
  await remove(header)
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
