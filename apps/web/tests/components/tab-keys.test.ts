// SPDX-License-Identifier: Apache-2.0
// Tab gestures and keys (docs/spec/shell.md, Header › Tabs): a middle click or Delete
// closes a tab, Arrow keys, Home and End switch tabs, Ctrl+Shift+Arrow, Home and End move
// the focused tab, and both follow the reading direction.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

const f = vi.hoisted(() => ({
  files: {
    save: vi.fn(async (file: unknown) => file),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
  },
  askSaveFormat: vi.fn(),
}))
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
    files: f.files,
  },
}))
vi.mock('../../src/lib/theme.svelte', () => ({
  theme: { choice: 'light', effective: 'light' },
  toggleTheme: vi.fn(),
}))
vi.mock('../../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../../src/lib/dialogs.svelte', () => ({ askSaveFormat: f.askSaveFormat }))
vi.mock('../../src/lib/ui.svelte', () => ({ ui: {}, SETTINGS_ROUTE: '#/settings' }))
vi.mock('../../src/i18n/runtime.svelte', () => ({
  t: (key: string) => key,
  currentLang: () => 'en',
}))
vi.mock('../../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

const workspace = await import('../../src/lib/workspace.svelte')
const { default: Header } = await import('../../src/components/Header.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

function strip(kinds: ('docs' | 'sheets' | 'code' | 'pdf')[]) {
  const tabs = kinds.map((kind) => workspace.createTab(kind, undefined, undefined, false))
  workspace.activate(tabs[0]!.id, false)
  component = mount(Header, { target: document.body })
  flushSync()
  return tabs
}
const button = (tab: { id: string }) => document.getElementById(`tab-${tab.id}`)!
const order = () => workspace.workspace.tabs.map((tab) => tab.id)
afterEach(() => {
  document.dir = ''
})

it('keys of an input method neither finish nor cancel a tab rename; Enter does', async () => {
  const [tab] = [workspace.createTab('docs', undefined, undefined, false)]
  workspace.activate(tab.id, false)
  const { ui } = await import('../../src/lib/ui.svelte')
  ui.renaming = tab.id
  component = mount(Header, { target: document.body })
  flushSync()
  const field = document.querySelector<HTMLInputElement>('.tab-rename')!
  const press = (init: KeyboardEventInit) =>
    field.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  press({ key: 'Enter', isComposing: true })
  press({ key: 'Enter', keyCode: 229 })
  press({ key: 'Escape', keyCode: 229 })
  expect(ui.renaming).toBe(tab.id)
  press({ key: 'Enter' })
  expect(ui.renaming).toBeUndefined()
})

it('a middle click closes the tab under the pointer', async () => {
  const [a, b] = strip(['docs', 'sheets'])
  button(b!).dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true }))
  await vi.waitFor(() => expect(workspace.workspace.tabs).toEqual([a]))
  // another button does nothing
  button(a!).dispatchEvent(new MouseEvent('auxclick', { button: 2, bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(workspace.workspace.tabs).toEqual([a])
})

it('Delete closes the focused tab', async () => {
  const [a, b] = strip(['docs', 'sheets'])
  button(a!).dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
  await vi.waitFor(() => expect(workspace.workspace.tabs).toEqual([b]))
  expect(workspace.workspace.active).toBe(b!.id)
})

it('Arrow keys, Home and End switch tabs and wrap at the ends', () => {
  const [a, b, c] = strip(['docs', 'sheets', 'code'])
  const key = (tab: { id: string }, name: string) => {
    button(tab).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
    flushSync()
  }
  key(a!, 'ArrowRight')
  expect(workspace.workspace.active).toBe(b!.id)
  expect(document.activeElement).toBe(button(b!))
  key(b!, 'End')
  expect(workspace.workspace.active).toBe(c!.id)
  key(c!, 'ArrowRight')
  expect(workspace.workspace.active).toBe(a!.id)
  key(a!, 'ArrowLeft')
  expect(workspace.workspace.active).toBe(c!.id)
  key(c!, 'Home')
  expect(workspace.workspace.active).toBe(a!.id)
  // right to left: ArrowLeft goes to the next tab
  document.dir = 'rtl'
  key(a!, 'ArrowLeft')
  expect(workspace.workspace.active).toBe(b!.id)
})

it('Ctrl+Shift+Home and End move the focused tab to the ends, and Arrow keys follow the reading direction', async () => {
  const [a, b, c] = strip(['docs', 'sheets', 'code'])
  const move = async (tab: { id: string }, key: string) => {
    button(tab).dispatchEvent(
      new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey: true, bubbles: true }),
    )
    flushSync()
    await vi.waitFor(() => expect(document.activeElement).toBe(button(tab)))
  }
  await move(a!, 'End')
  expect(order()).toEqual([b!.id, c!.id, a!.id])
  await move(a!, 'Home')
  expect(order()).toEqual([a!.id, b!.id, c!.id])
  await move(c!, 'ArrowLeft')
  expect(order()).toEqual([a!.id, c!.id, b!.id])
  // right to left: ArrowLeft moves forward
  document.dir = 'rtl'
  await move(a!, 'ArrowLeft')
  expect(order()).toEqual([c!.id, a!.id, b!.id])
  // the strip moves, the panels keep their order
  expect(workspace.panelOrder().map((tab) => tab.id)).toEqual([a!.id, b!.id, c!.id])
})

it('the strip keeps the active tab in view when its width changes, from its inline start in right-to-left text', () => {
  // docs/spec/shell.md, Tabs › The active tab stays in view (jsdom has no layout: the boxes
  // are given, the strip's resize is called by hand)
  const resize = stubStripResize()
  try {
    const [a] = strip(['docs', 'sheets'])
    const area = document.querySelector<HTMLElement>('.tab-strip')!
    let scrolled = 0
    Object.defineProperty(area, 'scrollLeft', {
      configurable: true,
      get: () => scrolled,
      set: (value: number) => (scrolled = value),
    })
    area.style.paddingLeft = '8px'
    area.getBoundingClientRect = () => ({ left: 100, right: 200 }) as DOMRect
    // the active tab is wider than the narrowed strip
    button(a!).getBoundingClientRect = () => ({ left: 50, right: 150 }) as DOMRect
    resize()
    expect(scrolled).toBe(-58)
    // right to left: its right edge, where it starts
    scrolled = 0
    area.style.direction = 'rtl'
    resize()
    expect(scrolled).toBe(-42)
  } finally {
    vi.unstubAllGlobals()
  }
})

/** the strip's observer, called by hand: its callbacks, then the frame they measure in */
function stubStripResize(): () => void {
  const resized: (() => void)[] = []
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized.push(callback)
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
  return () => {
    expect(resized.length).toBeGreaterThan(0)
    for (const callback of resized) callback()
    for (const frame of frames.splice(0)) frame(0)
  }
}

it('the strip keeps the tab being renamed in view when its width changes', async () => {
  const resize = stubStripResize()
  const { ui } = (await import('../../src/lib/ui.svelte')) as unknown as {
    ui: { renaming?: string }
  }
  try {
    const tabs = ['docs', 'sheets'].map((kind) =>
      workspace.createTab(kind as 'docs', undefined, undefined, false),
    )
    workspace.activate(tabs[1]!.id, false)
    ui.renaming = tabs[1]!.id
    component = mount(Header, { target: document.body })
    flushSync()
    const area = document.querySelector<HTMLElement>('.tab-strip')!
    const field = area.querySelector<HTMLElement>('.tab-rename')!
    expect(field).not.toBeNull()
    let scrolled = 0
    Object.defineProperty(area, 'scrollLeft', {
      configurable: true,
      get: () => scrolled,
      set: (value: number) => (scrolled = value),
    })
    area.style.paddingLeft = '8px'
    area.getBoundingClientRect = () => ({ left: 100, right: 200 }) as DOMRect
    // the field is past the narrowed strip's end
    field.getBoundingClientRect = () => ({ left: 180, right: 260 }) as DOMRect
    resize()
    expect(scrolled).toBe(68)
  } finally {
    ui.renaming = undefined
    vi.unstubAllGlobals()
  }
})
