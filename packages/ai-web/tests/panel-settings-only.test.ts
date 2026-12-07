// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { en } from '../src/locales/en'
import { forgetConfiguration, setConfiguration } from '../src/settings'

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
  const container = document.createElement('div')
  document.body.append(container)
  dispose = (await mountAiPanel(container)).dispose
  return container.firstElementChild!.shadowRoot!
}

it.each([
  ['before a provider is configured', false],
  ['after a provider is configured', true],
])(
  'no AI control is visible until a provider is configured: the settings dialog has only settings %s',
  async (_label, configured) => {
    store.get.mockResolvedValue(null)
    if (configured)
      await setConfiguration({
        provider: 'openai',
        apiKey: 'k',
        model: 'm',
        remember: false,
        verified: true,
      })
    const fetch = vi.spyOn(globalThis, 'fetch')
    const root = await mount()
    // what is shown: hidden sections do not count
    const shown = (selector: string) =>
      [...root.querySelectorAll(selector)].filter((element) => !element.closest('[hidden]'))
    // the Provider menu's trigger is a field, not an action
    const buttons = shown('button:not([aria-haspopup])').map((button) => button.textContent)
    // the Instructions section is a setting too, shown once a provider is configured
    expect(buttons).toEqual(
      configured
        ? [en.useSettings, en.testConnection, en.forgetKey, en.saveInstructions]
        : [en.useSettings, en.testConnection, en.forgetKey],
    )
    expect(shown('textarea').map((element) => element.id)).toEqual(
      configured ? ['instructions-text'] : [],
    )
    expect(root.querySelector('[role=log], #chat')).toBeNull()
    expect(root.getElementById('remember')).not.toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    fetch.mockRestore()
  },
)
