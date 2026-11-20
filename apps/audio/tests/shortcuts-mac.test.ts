// SPDX-License-Identifier: Apache-2.0
// Shortcut display (docs/spec/quality.md): on a Mac the audio editor shows ⌘ in its tooltips
// and menu rows.
import { expect, it, vi } from 'vitest'

vi.mock('@gladoffice/i18n', async (actual) => {
  const i18n = await actual<typeof import('@gladoffice/i18n')>()
  return {
    ...i18n,
    IS_MAC: true,
    platformShortcuts: (text: string, lang?: import('@gladoffice/i18n').Lang, mac = true) =>
      i18n.platformShortcuts(text, lang, mac),
  }
})

const { button, controls, open, ramp, setup, soundFile } = await import('./harness')
setup()

it('the audio editor shows Mac keys on a Mac', async () => {
  await open(soundFile([ramp(1)]))
  expect(controls('toolbar.cut')[0]!.title).toBe('Cut (⌘X)')
  expect(button('toolbar.addLabel')!.querySelector('kbd')?.textContent).toBe('⌘B')
})
