// SPDX-License-Identifier: Apache-2.0
// The desktop app's title bar (docs/spec/shell.md, Header, The bar is the title bar;
// docs/spec/desktop.md, Window frame): the bar drags the window and ends in the window's
// own buttons, which call the app's window commands.
import { afterEach, expect, it } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { topBarLabels } from '../../src/topbar'

const { default: TopBar } = await import('../../src/components/TopBar.svelte')
const { default: WindowControls } = await import('../../src/components/WindowControls.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  delete (globalThis as Record<string, unknown>).gladofficeDesktop
})

/** A fake desktop window (Electron's preload): records the window commands. */
function fakeWindow() {
  const state = { maximized: false, calls: [] as string[] }
  ;(globalThis as Record<string, unknown>).gladofficeDesktop = {
    async invoke(command: string) {
      state.calls.push(command)
      if (command === 'window_is_maximized') return state.maximized
      if (command === 'window_toggle_maximize') state.maximized = !state.maximized
      return null
    },
    on: () => () => undefined,
    computePort: async () => undefined,
  }
  return state
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  await tick()
  flushSync()
}

// Tauri 2.12's rule for `data-tauri-drag-region` (tauri/src/window/scripts/drag.js): the
// nearest marked ancestor decides, and a clickable element without the mark stops the walk.
const CLICKABLE = new Set(['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SUMMARY'])
const ROLES = new Set([
  'button',
  'link',
  'menuitem',
  'tab',
  'checkbox',
  'radio',
  'switch',
  'option',
])
function dragsWindow(target: Element): boolean {
  for (let el: Element | null = target; el; el = el.parentElement) {
    const attr = el.getAttribute('data-tauri-drag-region')
    const clickable =
      CLICKABLE.has(el.tagName) ||
      (el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1') ||
      ROLES.has(el.getAttribute('role') ?? '')
    if (clickable && attr === null) return false
    if (attr === null) continue
    if (attr === 'false') return false
    if (attr === 'deep') return true
    return el === target
  }
  return false
}

it("the bar's empty parts drag the window while its tabs and buttons stay controls", () => {
  const labels = topBarLabels((key) => key)
  const props = {
    labels,
    version: '1.0.0',
    lang: 'en' as const,
    languages: [{ code: 'en' as const, href: '#/home' }],
    homeHref: './',
    aiHref: '#/ai-settings',
    installHref: '#/install',
  }
  // a browser tab: no drag region at all
  component = mount(TopBar, { target: document.body, props })
  flushSync()
  expect(document.querySelector('[data-tauri-drag-region="deep"]')).toBeNull()
  void unmount(component)
  document.body.replaceChildren()

  component = mount(TopBar, { target: document.body, props: { ...props, dragRegion: true } })
  flushSync()
  const bar = document.querySelector('.shell-bar')!
  expect(bar.getAttribute('data-tauri-drag-region')).toBe('deep')
  // the empty parts
  for (const empty of [bar, bar.querySelector('.tab-strip')!, bar.querySelector('.shell-tools')!])
    expect(dragsWindow(empty), empty.className).toBe(true)
  // the controls, and the language menu's open list
  const controls = [
    ...bar.querySelectorAll('a, button, summary'),
    bar.querySelector('.language-list')!,
    ...bar.querySelectorAll('.language-list *'),
  ]
  expect(controls.length).toBeGreaterThan(5)
  for (const control of controls) expect(dragsWindow(control), control.outerHTML).toBe(false)
})

it('the window buttons minimize, maximize and close the window', async () => {
  const window = fakeWindow()
  component = mount(WindowControls, { target: document.body })
  await settle()
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.window-control')]
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
    'Minimize',
    'Maximize',
    'Close',
  ])
  // keyboard reachable buttons with a tooltip
  for (const button of buttons) {
    expect(button.tagName).toBe('BUTTON')
    expect(button.type).toBe('button')
    expect(button.tabIndex).toBe(0)
    expect(button.title).toBe(button.getAttribute('aria-label'))
  }
  window.calls.length = 0
  for (const button of buttons) button.click()
  await settle()
  expect(window.calls.filter((call) => call !== 'window_is_maximized')).toEqual([
    'window_minimize',
    'window_toggle_maximize',
    'window_close',
  ])
})

it('the maximize button reads Restore while the window is maximized', async () => {
  const window = fakeWindow()
  window.maximized = true
  component = mount(WindowControls, { target: document.body })
  await settle()
  const toggle = () => document.querySelectorAll<HTMLButtonElement>('.window-control')[1]!
  expect(toggle().getAttribute('aria-label')).toBe('Restore Down')
  expect(toggle().querySelector('[data-icon="restore"]')).not.toBeNull()
  // restored by the system (a double-click on the bar, a keyboard shortcut): the window resizes
  window.maximized = false
  globalThis.dispatchEvent(new Event('resize'))
  await settle()
  expect(toggle().getAttribute('aria-label')).toBe('Maximize')
  expect(toggle().querySelector('[data-icon="maximize"]')).not.toBeNull()
  toggle().click()
  await settle()
  expect(toggle().getAttribute('aria-label')).toBe('Restore Down')
})
