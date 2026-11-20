// SPDX-License-Identifier: Apache-2.0
// Shortcut display (docs/spec/quality.md): on a Mac the music editor shows ⌘ ⌥ ⇧ in Apple's
// order, in its tooltips and in its Keyboard shortcuts list.
import { expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'

vi.mock('@gladoffice/i18n', async (actual) => {
  const i18n = await actual<typeof import('@gladoffice/i18n')>()
  return {
    ...i18n,
    IS_MAC: true,
    platformShortcuts: (text: string, lang?: import('@gladoffice/i18n').Lang, mac = true) =>
      i18n.platformShortcuts(text, lang, mac),
  }
})
vi.mock('../src/notation', async (original) => ({
  ...(await original<typeof import('../src/notation')>()),
  loadNotationFont: async () => {},
}))

const { en } = await import('../src/strings')
const { open, setup } = await import('./harness')
setup()

it('the music editor shows Mac keys on a Mac', async () => {
  const { host } = await open()
  const fit = await vi.waitFor(() => {
    const found = host.querySelector<HTMLElement>(
      '.music-status [data-zoom-group] button[title$="(⌘0)"]',
    )
    expect(found).not.toBeNull()
    return found!
  })
  expect(fit.title).toMatch(/ \(⌘0\)$/)
  host
    .querySelector<HTMLButtonElement>(`.music-status button[aria-label="${en.shortcutsHelp}"]`)!
    .click()
  flushSync()
  const list = await vi.waitFor(
    () => {
      const found = document.querySelector<HTMLElement>('[data-shortcuts-dialog]')
      expect(found).not.toBeNull()
      return found!
    },
    { timeout: 15_000 },
  )
  const row = [...list.querySelectorAll('.shortcuts-row')].find(
    (item) => item.querySelector('dt')?.textContent === 'switch tracks',
  )
  expect(row?.querySelector('kbd')?.textContent).toBe('⌥Up/Down')
})
