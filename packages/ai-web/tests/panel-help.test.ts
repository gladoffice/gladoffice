// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The key tab's form (docs/spec/ai.md, Where they show): no disclosure, summary or heading of
// its own; long help texts behind a small "?" toggle after their field.
import { afterEach, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import { forgetConfiguration } from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

let dispose: (() => void) | undefined
afterEach(async () => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  await forgetConfiguration()
})
async function mount() {
  store.get.mockResolvedValue(null)
  const container = document.createElement('div')
  document.body.append(container)
  dispose = (await mountAiPanel(container)).dispose
  return container.firstElementChild!.shadowRoot!
}

it('the settings show the form without a summary or a heading', async () => {
  const root = await mount()
  expect(root.getElementById('settings')).not.toBeNull()
  expect(root.getElementById('settings-details')).toBeNull()
  expect(root.getElementById('summary-status')).toBeNull()
  expect(root.querySelector('h2')).toBeNull()
  expect(root.textContent).not.toContain('Bring your own key')
  expect(root.textContent).not.toContain('AI provider and local key settings')
  // every details element is a help toggle
  expect([...root.querySelectorAll('details')].every((d) => d.classList.contains('help'))).toBe(
    true,
  )
})

it('long help texts open from a ? toggle after their field', async () => {
  const root = await mount()
  const toggles = [...root.querySelectorAll<HTMLDetailsElement>('details.help')]
  const names = toggles.map((d) => d.querySelector('summary')!.getAttribute('aria-label'))
  expect(names).toEqual(
    [
      en.provider,
      en.thinkingMode,
      en.pictures,
      en.remember,
      en.encryptKey,
      en.instructionsTitle,
    ].map((topic) => en.helpAbout.replace('{topic}', topic)),
  )
  for (const toggle of toggles) {
    expect(toggle.open).toBe(false)
    expect(toggle.querySelector('summary')!.textContent).toBe('?')
  }
  // the texts are inside their toggles, not in the form's flow
  const texts = [
    en.byokNote,
    en.thinkingModeNote,
    en.picturesNote,
    en.rememberNote,
    en.encryptKeyNote,
    en.instructionsNote,
  ]
  for (const text of texts) {
    const holder = [...root.querySelectorAll('p')].find((p) => p.textContent === text)
    expect(holder?.closest('details.help')).not.toBeNull()
  }
  // the remember toggle follows the remember box
  const remember = root.getElementById('remember')!.closest('label')!
  expect(remember.nextElementSibling?.matches('details.help')).toBe(true)
})
