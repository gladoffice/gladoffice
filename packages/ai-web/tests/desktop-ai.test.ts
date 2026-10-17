// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The in-app AI in the desktop app (docs/spec/ai.md, Desktop): remembered settings in the
// system keychain, provider and decision requests through the app's own fetch, and Jev
// through TypeSafe's own API.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { complete, ProviderError } from '../src/client'
import { agentPanelErrorKey } from '../src/agent-panel'
import { agentPanelEnglish } from '../src/agent-panel-strings'
import { decide } from '../src/decide'
import { JEV_TYPESAFE_URL } from '../src/jev'
import { mountAiPanel } from '../src/panel'
import {
  AiConfigurationError,
  forgetConfiguration,
  getConfiguration,
  setConfiguration,
  validateConfiguration,
} from '../src/settings'
import { en } from '../src/locales/en'
import type { AiConfiguration } from '../src/types'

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
const restart = () => vi.stubGlobal('__gladofficeAiSessionVault', undefined)

describe('remembered AI settings on the desktop', () => {
  it('remembered keys live in the system keychain on the desktop, never in IndexedDB', async () => {
    const remembered = { ...config, decisions: { via: 'jev-typesafe', apiKey: 'ts-key' } } as const
    await setConfiguration(remembered)
    expect(desktop.keychain.set).toHaveBeenCalledWith(
      'ai-configuration',
      JSON.stringify(validateConfiguration(remembered)),
    )
    restart()
    expect(await getConfiguration()).toEqual(remembered)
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
    expect((await getConfiguration())?.apiKey).toBe('desktop-chat-key')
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

  it("decisions call Jev through TypeSafe's own API on the desktop", async () => {
    desktop.fetch.mockResolvedValue(
      json({ model: 'jev', answers: { pick: { type: 'noul', noul: 0.9 } } }),
    )
    const configuration: AiConfiguration = {
      ...config,
      decisions: { via: 'jev-typesafe', apiKey: 'ts-key' },
    }
    const result = await decide(
      { request: 'x' },
      { pick: { type: 'noul', instructions: 'Yes?' } },
      { configuration },
    )
    expect(result.answers.pick.noul).toBe(0.9)
    const [url, init] = desktop.fetch.mock.calls[0]! as [string, RequestInit]
    expect(url).toBe(JEV_TYPESAFE_URL)
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer ts-key')
    expect(JSON.parse(init.body as string).model).toBe('jev-latest')
    desktop.fetch.mockResolvedValue(json({}, 401))
    const rejected = await decide(
      { request: 'x' },
      { pick: { type: 'noul', instructions: 'Yes?' } },
      { configuration },
    ).catch((error: unknown) => error)
    expect(rejected).toBeInstanceOf(AiConfigurationError)
    expect((rejected as AiConfigurationError).problem).toBe('decisionsKeyRejectedTypeSafe')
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

  it('offers Jev through TypeSafe and names the keychain', async () => {
    await setConfiguration({ ...config, remember: false })
    const root = await mount()
    expect(root.textContent).toContain(en.rememberDesktop)
    expect(root.textContent).not.toContain(en.remember)
    const typeSafe = root.querySelector<HTMLInputElement>('input[value=jev-typesafe]')!
    typeSafe.click()
    expect(root.getElementById('jev-key-label')!.hidden).toBe(false)
    expect(root.getElementById('jev-key-name')!.textContent).toBe(en.typeSafeKey)
    expect(root.getElementById('jev-help')!.textContent).toBe(en.help_jevTypeSafe)
    const submit = () =>
      root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
    submit()
    await vi.waitFor(() =>
      expect(root.getElementById('settings-status')!.textContent).toBe(
        en.error_decisionsKeyTypeSafe,
      ),
    )
    ;(root.getElementById('jev-key') as HTMLInputElement).value = 'ts-key'
    ;(root.getElementById('remember') as HTMLInputElement).checked = true
    submit()
    await vi.waitFor(() =>
      expect(root.getElementById('settings-status')!.textContent).toBe(en.savedRememberedDesktop),
    )
    expect(JSON.parse(desktop.entries.get('ai-configuration')!).decisions).toEqual({
      via: 'jev-typesafe',
      apiKey: 'ts-key',
    })
  })
})
