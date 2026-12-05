// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The in-app AI in the mobile app (docs/spec/mobile.md): the desktop app's keychain and
// requests, with the settings worded for a phone.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { forgetConfiguration, setConfiguration } from '../src/settings'
import { en } from '../src/locales/en'
import type { AiConfiguration } from '../src/types'

const mobile = vi.hoisted(() => ({
  saved: new Map<string, unknown>(),
  entries: new Map<string, string>(),
}))
vi.mock('@gladoffice/platform', () => ({
  platform: {
    settings: {
      get: vi.fn(async (key: string, fallback: unknown) =>
        mobile.saved.has(key) ? structuredClone(mobile.saved.get(key)) : fallback,
      ),
      set: vi.fn(async (key: string, value: unknown) => void mobile.saved.set(key, value)),
    },
    keychain: {
      get: vi.fn(async (name: string) => mobile.entries.get(name)),
      set: vi.fn(async (name: string, secret: string) => void mobile.entries.set(name, secret)),
      delete: vi.fn(async (name: string) => void mobile.entries.delete(name)),
    },
    // Use these settings tests with one tiny completion through the app
    network: {
      fetch: vi.fn(
        async () =>
          new Response(
            JSON.stringify({ content: [{ type: 'text', text: 'Hi' }], stop_reason: 'end_turn' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      ),
    },
    app: 'mobile',
  },
}))

const config: AiConfiguration = {
  provider: 'anthropic',
  apiKey: 'mobile-chat-key',
  model: 'claude-test',
  remember: false,
}

afterEach(async () => {
  await forgetConfiguration()
  mobile.saved.clear()
  mobile.entries.clear()
  document.body.replaceChildren()
})

async function mount() {
  const container = document.body.appendChild(document.createElement('div'))
  await mountAiPanel(container, { editor: 'docs' })
  return container.firstElementChild!.shadowRoot!
}

describe('the settings panel in the mobile app', () => {
  it("names the device's secure storage, never a keychain app or a browser", async () => {
    await setConfiguration(config)
    const root = await mount()
    const text = root.textContent!
    for (const key of ['rememberMobile', 'rememberNoteMobile', 'instructionsNoteApp'] as const)
      expect(text).toContain(en[key])
    expect(text).not.toContain(en.rememberDesktop)
    expect(text).not.toMatch(/this browser|keychain app|Credential Manager|Secret Service/)
    const provider = root.getElementById('provider') as HTMLSelectElement
    provider.value = 'custom'
    provider.dispatchEvent(new Event('change'))
    expect(root.getElementById('provider-help')!.textContent).toBe(en.help_customMobile)
    provider.value = 'anthropic'
    provider.dispatchEvent(new Event('change'))
    ;(root.getElementById('model') as HTMLInputElement).value = config.model
    ;(root.getElementById('key') as HTMLInputElement).value = config.apiKey
    ;(root.getElementById('remember') as HTMLInputElement).checked = true
    root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() =>
      expect(root.getElementById('settings-status')!.textContent).toContain(
        en.savedRememberedMobile,
      ),
    )
    expect(JSON.parse(mobile.entries.get('ai-configuration')!).apiKey).toBe(config.apiKey)
    expect(JSON.stringify([...mobile.saved.values()])).not.toContain(config.apiKey)
    ;(root.getElementById('instructions-text') as HTMLTextAreaElement).value = 'Use ISO dates.'
    ;(root.getElementById('instructions-save') as HTMLButtonElement).click()
    await vi.waitFor(() =>
      expect(root.getElementById('instructions-status')!.textContent).toBe(en.instructionsSavedApp),
    )
  })
})
