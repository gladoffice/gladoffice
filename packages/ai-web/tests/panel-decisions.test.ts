// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import { forgetConfiguration, getConfiguration, setConfiguration } from '../src/settings'
import { en } from '../src/locales/en'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const config = {
  provider: 'openai' as const,
  apiKey: 'fake-panel-test-key',
  model: 'test-model',
  remember: false,
}
let dispose: (() => void) | undefined
afterEach(async () => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
})

async function mount(lang?: string) {
  const container = document.createElement('div')
  document.body.append(container)
  dispose = (await mountAiPanel(container, lang ? { lang } : {})).dispose
  return container.firstElementChild!.shadowRoot!
}
const submit = (root: ShadowRoot) =>
  root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
const radio = (root: ShadowRoot, value: string) =>
  root.querySelector<HTMLInputElement>(`input[name=decide][value=${value}]`)!

describe('the Decisions settings', () => {
  it('stay hidden until a provider is configured', async () => {
    store.get.mockResolvedValue(null)
    const root = await mount()
    const section = root.getElementById('decisions')!
    expect(section.hidden).toBe(true)
    ;(root.getElementById('provider') as HTMLSelectElement).value = config.provider
    ;(root.getElementById('key') as HTMLInputElement).value = config.apiKey
    ;(root.getElementById('model') as HTMLInputElement).value = config.model
    submit(root)
    await vi.waitFor(() => expect(section.hidden).toBe(false))
    expect(radio(root, 'model').checked).toBe(true)
    expect(root.getElementById('jev-key-label')!.hidden).toBe(true)
    root.getElementById('forget')!.click()
    await vi.waitFor(() => expect(section.hidden).toBe(true))
  })

  it('save Jev through OpenRouter with its own key, forgotten with the main key', async () => {
    await setConfiguration(config)
    const root = await mount()
    expect(root.getElementById('decisions')!.hidden).toBe(false)
    expect(root.textContent).toContain(en.decisionsJev)
    // TypeSafe's own API is a desktop choice
    expect(root.querySelector('input[value=jev-typesafe]')).toBeNull()
    radio(root, 'jev-openrouter').click()
    expect(root.getElementById('jev-key-name')!.textContent).toBe(en.openRouterKey)
    expect(root.getElementById('jev-key-label')!.hidden).toBe(false)
    submit(root)
    await vi.waitFor(() =>
      expect(root.getElementById('settings-status')!.textContent).toBe(en.error_decisionsKey),
    )
    ;(root.getElementById('jev-key') as HTMLInputElement).value = ' or-key '
    submit(root)
    await vi.waitFor(async () =>
      expect((await getConfiguration())?.decisions).toEqual({
        via: 'jev-openrouter',
        apiKey: 'or-key',
      }),
    )
    root.getElementById('forget')!.click()
    expect((root.getElementById('jev-key') as HTMLInputElement).value).toBe('')
    expect(await getConfiguration()).toBeNull()
  })

  it('show a saved Jev choice and fall back to English where no translation exists yet', async () => {
    await setConfiguration({ ...config, decisions: { via: 'jev-openrouter', apiKey: 'or-key' } })
    const root = await mount('de')
    expect(radio(root, 'jev-openrouter').checked).toBe(true)
    expect((root.getElementById('jev-key') as HTMLInputElement).value).toBe('or-key')
    expect(root.querySelector('#decisions legend')!.textContent).toBeTruthy()
  })
})
