// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The in-app AI in the desktop app (docs/spec/ai.md, Desktop): remembered settings in the
// system keychain and provider requests through the app's own fetch.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { complete, ProviderError } from '../src/client'
import { agentPanelErrorKey } from '../src/agent-panel'
import { testConnection } from '../src/provider-test'
import { agentPanelEnglish } from '../src/agent-panel-strings'
import { mountAiPanel } from '../src/panel'
import {
  forgetConfiguration,
  getConfiguration,
  KEY_HELD_BY_SHELL,
  setConfiguration,
  validateConfiguration,
} from '../src/settings'
import { en } from '../src/locales/en'
import type { AiConfiguration } from '../src/types'
import { session } from '../src/settings-session'

const desktop = vi.hoisted(() => ({
  settings: { get: vi.fn(), set: vi.fn() },
  entries: new Map<string, string>(),
  keychain: {
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  },
  fetch: vi.fn(),
}))
vi.mock('@gladoffice/platform', () => ({
  platform: {
    settings: desktop.settings,
    keychain: desktop.keychain,
    network: { fetch: desktop.fetch },
  },
}))

const config: AiConfiguration = {
  provider: 'anthropic',
  apiKey: 'desktop-chat-key',
  model: 'claude-test',
  remember: true,
  verified: true,
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

function useKeychain() {
  desktop.keychain.get.mockImplementation(async (name: string) => desktop.entries.get(name))
  desktop.keychain.set.mockImplementation(async (name: string, secret: string) => {
    desktop.entries.set(name, secret)
  })
  desktop.keychain.delete.mockImplementation(async (name: string) => {
    desktop.entries.delete(name)
  })
}
useKeychain()

afterEach(async () => {
  await forgetConfiguration()
  desktop.entries.clear()
  vi.clearAllMocks()
  useKeychain()
  document.body.replaceChildren()
})

/** A new window: nothing in memory, so settings are read back from the keychain. */
const restart = () => (session.configuration = undefined)

describe('remembered AI settings on the desktop', () => {
  it('remembered keys live in the system keychain on the desktop, never in IndexedDB', async () => {
    await setConfiguration(config)
    expect(desktop.keychain.set).toHaveBeenCalledWith(
      'ai-configuration',
      JSON.stringify(validateConfiguration(config)),
    )
    restart()
    expect(await getConfiguration()).toEqual({ ...config, apiKey: KEY_HELD_BY_SHELL })
    // memory only: the keychain entry goes
    await setConfiguration({ ...config, remember: false })
    expect(desktop.entries.has('ai-configuration')).toBe(false)
    await setConfiguration(config)
    expect(desktop.entries.has('ai-configuration')).toBe(true)
    await forgetConfiguration()
    expect(desktop.entries.has('ai-configuration')).toBe(false)
    restart()
    expect(await getConfiguration()).toBeNull()
    expect(desktop.settings.get).not.toHaveBeenCalled()
    expect(desktop.settings.set).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('a keychain that refuses keeps the previous key and says it was not stored', async () => {
    await setConfiguration(config)
    desktop.keychain.set.mockRejectedValueOnce(new Error('locked: desktop-other-key'))
    const error = await setConfiguration({ ...config, apiKey: 'desktop-other-key' }).catch(
      (caught: unknown) => caught as Error,
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).not.toContain('desktop-other-key')
    // the previous key is still the one held: a request carries it
    await complete((await getConfiguration())!, { system: '', messages: [] }).catch(() => {})
    expect(JSON.stringify(desktop.fetch.mock.calls.at(-1))).toContain('desktop-chat-key')
  })

  it('remembering a memory-only key and Forget in the same turn leaves nothing in the keychain', async () => {
    await setConfiguration({ ...config, remember: false })
    // the key form saves the placeholder with Remember on; Forget comes while it reads the key
    const saving = setConfiguration({ ...config, apiKey: KEY_HELD_BY_SHELL, remember: true })
    const forgetting = forgetConfiguration()
    await saving.catch(() => {})
    await forgetting
    expect(desktop.entries.has('ai-configuration')).toBe(false)
    restart()
    expect(await getConfiguration()).toBeNull()
  })

  it('Forget always lands after a keychain write still in flight', async () => {
    // the app runs each keychain call on its own thread: the write would finish last
    let finishWrite!: () => void
    desktop.keychain.set.mockImplementationOnce(
      (name: string, value: string) =>
        new Promise<void>((done) => {
          finishWrite = () => {
            desktop.entries.set(name, value)
            done()
          }
        }),
    )
    const saving = setConfiguration(config)
    // the write is under way in the app when Forget comes
    await vi.waitFor(() => expect(finishWrite).toBeDefined())
    const forgetting = forgetConfiguration()
    finishWrite()
    await saving.catch(() => {})
    await forgetting
    expect(desktop.entries.has('ai-configuration')).toBe(false)
  })
})

describe('AI requests on the desktop', () => {
  it("provider requests go through the desktop app's fetch", async () => {
    desktop.fetch.mockResolvedValue(
      json({ content: [{ type: 'text', text: 'Hi' }], stop_reason: 'end_turn' }),
    )
    const stub = vi.fn()
    vi.stubGlobal('fetch', stub)
    const completion = await complete(config, {
      system: 's',
      messages: [{ role: 'user', text: 'q' }],
    })
    expect(completion.text).toBe('Hi')
    expect(desktop.fetch).toHaveBeenCalledOnce()
    expect(desktop.fetch.mock.calls[0]![0]).toBe('https://api.anthropic.com/v1/messages')
    expect(stub).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it("Test connection sends only a POST through the desktop app's fetch", async () => {
    // the app's transport sends POST with a body only (docs/spec/desktop-network.md)
    desktop.fetch.mockImplementation(async (_url: string, init: RequestInit = {}) =>
      init.method === 'POST' && init.body
        ? json({ content: [{ type: 'text', text: 'Hi' }], stop_reason: 'end_turn' })
        : Promise.reject(new TypeError('The desktop app sends only POST requests')),
    )
    expect(await testConnection(config)).toEqual({ ok: true, listed: true })
    expect(desktop.fetch.mock.calls.every(([, init]) => init.method === 'POST')).toBe(true)
  })

  it('an unreachable provider is reported without the browser or CORS on the desktop', async () => {
    desktop.fetch.mockRejectedValue(new TypeError('Failed to fetch'))
    const error = await complete(config, {
      system: 's',
      messages: [{ role: 'user', text: 'q' }],
    }).catch((caught: unknown) => caught as ProviderError)
    expect(error).toBeInstanceOf(ProviderError)
    expect((error as ProviderError).kind).toBe('network')
    expect((error as Error).message).not.toMatch(/browser|CORS/i)
    expect(agentPanelErrorKey('network')).toBe('providerUnreachableDesktop')
    expect(agentPanelEnglish.providerUnreachableDesktop).not.toMatch(/browser|CORS/i)
    expect(agentPanelErrorKey('network', false)).toBe('providerUnreachable')
    expect(agentPanelErrorKey('unauthorized')).toBe('providerUnauthorized')
  })
})

describe('the settings panel on the desktop', () => {
  async function mount() {
    const container = document.createElement('div')
    document.body.append(container)
    await mountAiPanel(container)
    return container.firstElementChild!.shadowRoot!
  }

  it('says the Instructions are stored on this device, not in a browser', async () => {
    await setConfiguration({ ...config, remember: false })
    const root = await mount()
    expect(root.getElementById('instructions')!.textContent).toContain(en.instructionsNoteApp)
    expect(root.textContent).not.toContain(en.instructionsNote)
  })

  it('names the keychain', async () => {
    await setConfiguration({ ...config, remember: false })
    const root = await mount()
    expect(root.textContent).toContain(en.rememberDesktop)
    expect(root.textContent).not.toContain(en.remember)
    ;(root.getElementById('remember') as HTMLInputElement).checked = true
    // Use these settings tests first, with one tiny completion through the app
    desktop.fetch.mockResolvedValue(
      json({ content: [{ type: 'text', text: 'Hi' }], stop_reason: 'end_turn' }),
    )
    root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() =>
      expect(root.getElementById('settings-status')!.textContent).toContain(
        en.savedRememberedDesktop,
      ),
    )
    expect(JSON.parse(desktop.entries.get('ai-configuration')!).apiKey).toBe('desktop-chat-key')
  })
})
