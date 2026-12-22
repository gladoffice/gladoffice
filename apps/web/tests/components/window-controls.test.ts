// SPDX-License-Identifier: Apache-2.0
// The desktop app's title bar (docs/spec/shell.md, Header, The bar is the title bar;
// docs/spec/desktop.md, Window frame): the bar ends in the window's own buttons, which call
// the app's window commands; its drag region is in e2e/web/title-bar.spec.ts.
import { afterEach, expect, it } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'

const { default: WindowControls } = await import('../../src/components/WindowControls.svelte')

let component: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
  delete (globalThis as Record<string, unknown>).gladofficeDesktop
})

/**
 * A fake desktop window (Electron's preload): records the window commands and tells the page
 * of each maximise and restore, as the main process does.
 */
function fakeWindow() {
  let hear = (_maximized: boolean) => {}
  const state = {
    maximized: false,
    calls: [] as string[],
    set(maximized: boolean) {
      state.maximized = maximized
      hear(maximized)
    },
  }
  ;(globalThis as Record<string, unknown>).gladofficeDesktop = {
    async invoke(command: string) {
      state.calls.push(command)
      if (command === 'window_is_maximized') return state.maximized
      if (command === 'window_toggle_maximize') state.set(!state.maximized)
      return null
    },
    on(event: string, listener: (payload: unknown) => void) {
      if (event === 'window-maximized') hear = listener
      return () => (hear = () => {})
    },
    computePort: async () => undefined,
  }
  return state
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  await tick()
  flushSync()
}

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
  // restored by the system (a double-click on the bar, a keyboard shortcut); the page gets no
  // `resize` when its size is again what it was
  window.set(false)
  await settle()
  expect(toggle().getAttribute('aria-label')).toBe('Maximize')
  expect(toggle().querySelector('[data-icon="maximize"]')).not.toBeNull()
  toggle().click()
  await settle()
  expect(toggle().getAttribute('aria-label')).toBe('Restore Down')
})

it('a restore heard before the first answer about the window is kept', async () => {
  const window = fakeWindow()
  window.maximized = true
  component = mount(WindowControls, { target: document.body })
  flushSync()
  // the answer (maximised) is on its way
  window.set(false)
  await settle()
  expect(document.querySelectorAll('.window-control')[1]!.getAttribute('aria-label')).toBe(
    'Maximize',
  )
})
