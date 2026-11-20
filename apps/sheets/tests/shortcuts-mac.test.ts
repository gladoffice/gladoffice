// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Shortcut display (docs/spec/quality.md): on a Mac Sheets shows ⌘ ⌥ ⇧ ⌃ in Apple's order, in
// its ribbon tips and in its Keyboard shortcuts list, and ⌃ where macOS keeps ⌘ for itself.
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/i18n', async (actual) => {
  const i18n = await actual<typeof import('@gladoffice/i18n')>()
  return {
    ...i18n,
    IS_MAC: true,
    platformShortcuts: (text: string, lang?: import('@gladoffice/i18n').Lang, mac = true) =>
      i18n.platformShortcuts(text, lang, mac),
  }
})

const { default: RibbonItem } = await import('../src/chrome/RibbonItem.svelte')
const { default: ShortcutsList } = await import('../src/chrome/shortcuts/ShortcutsList.svelte')
const { tool } = await import('../src/chrome/ribbon/model')
const { t } = await import('../src/renderer/i18n/locale')
const { mountChromePart } = await import('./chrome-harness')

let mounted: { destroy(): void } | undefined
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  document.body.replaceChildren()
})

it('Sheets shows Mac keys on a Mac', () => {
  const part = mountChromePart(RibbonItem, {
    item: tool('appInsertCells', '⊞', 'insert-cells', { kbd: '⇧⌘=' }),
  })
  expect(part.target.querySelector('button')!.getAttribute('data-tip-kbd')).toBe('⇧⌘=')
  part.destroy()

  mounted = mountChromePart(ShortcutsList, {
    lang: 'en',
    t: (key: Parameters<typeof t>[0]) => t(key),
    inApp: false,
    onClose: () => {},
  })
  const keys = (id: string) =>
    document.querySelector(`[data-shortcut-row="${id}"] .shortcuts-value`)?.textContent
  expect(keys('replace')).toBe('⌃H')
  expect(keys('show-formulas')).toBe('⌃`')
  expect(keys('zoom-reset')).toBe('⌥⌘1')
})
