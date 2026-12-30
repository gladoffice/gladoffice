// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Shortcut display (docs/spec/quality.md): on a Mac the image editor shows ⌘ ⌥ ⇧ in Apple's
// order, in its tooltips and in its Keyboard shortcuts list.
import { waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/i18n', async (actual) => {
  const i18n = await actual<typeof import('@gladoffice/i18n')>()
  return {
    ...i18n,
    IS_MAC: true,
    platformShortcuts: (text: string, lang?: import('@gladoffice/i18n').Lang, mac = true) =>
      i18n.platformShortcuts(text, lang, mac),
  }
})

const { mountEditor, press, stubBrowser } = await import('./harness')

beforeEach(stubBrowser)
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

it('the image editor shows Mac keys on a Mac', async () => {
  const { $ } = mountEditor({ packs: [] })
  await waitFor(() => expect($('[data-pe-new-layer]')?.title).toBe('New layer (⇧⌘N)'))
  await press('?', { shiftKey: true })
  const list = await waitFor(
    () => {
      const found = document.querySelector<HTMLElement>('[data-shortcuts-dialog]')
      expect(found).not.toBeNull()
      return found!
    },
    { timeout: 10_000 },
  )
  const keys = (id: string) =>
    [...list.querySelectorAll(`[data-shortcut-row="${id}"] kbd`)].map((kbd) => kbd.textContent)
  expect(keys('freeTransform')).toEqual(['⌘T', '⌥⇧⌘T'])
  expect(keys('toolNext')).toEqual(["⇧ and the tool's letter"])
})
