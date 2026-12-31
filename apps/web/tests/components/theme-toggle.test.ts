// SPDX-License-Identifier: Apache-2.0
// The theme toggle and its growing circle (docs/spec/shell.md, Theme toggle).
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  delete (document as { startViewTransition?: unknown }).startViewTransition
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('an imported theme is the choice at once, also when it is the one the system shows', async () => {
  let system: () => void = () => {}
  const scheme = { matches: false, addEventListener: (_: string, on: () => void) => (system = on) }
  vi.stubGlobal('matchMedia', () => scheme)
  vi.resetModules()
  const { applyOnScreen } = await import('../../src/settings/transfer-app')
  const { theme } = await import('../../src/lib/theme.svelte')
  expect([theme.choice, theme.effective]).toEqual(['system', 'light'])
  localStorage.setItem('gladoffice.ui.theme', 'light')
  await applyOnScreen(['appearance'])
  scheme.matches = true
  system()
  expect([theme.choice, theme.effective]).toEqual(['light', 'light'])
})

it('the theme switches at once until the circle is loaded, then spreads', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }))
  const start = vi.fn((update: () => Promise<void>) => {
    const done = update()
    return { updateCallbackDone: done, ready: new Promise(() => {}), finished: done }
  })
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start })
  const { loadThemeReveal, theme, toggleTheme } = await import('../../src/lib/theme.svelte')
  const shown = theme.effective
  const other = shown === 'dark' ? 'light' : 'dark'

  toggleTheme()
  expect(theme.effective).toBe(other)
  expect(document.documentElement.dataset.theme).toBe(other)
  expect(localStorage.getItem('gladoffice.ui.theme')).toBe(other)
  expect(start).not.toHaveBeenCalled()

  await loadThemeReveal()
  toggleTheme()
  expect(start).toHaveBeenCalledTimes(1)
  await vi.waitFor(() => expect(theme.effective).toBe(shown))
})
