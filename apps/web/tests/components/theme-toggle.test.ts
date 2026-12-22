// SPDX-License-Identifier: Apache-2.0
// The theme toggle and its growing circle (docs/spec/shell.md, Theme toggle).
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  delete (document as { startViewTransition?: unknown }).startViewTransition
  vi.unstubAllGlobals()
  localStorage.clear()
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
