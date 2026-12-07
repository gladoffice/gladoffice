// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountAiPanel } from '../src/panel'
import {
  forgetConfiguration,
  getConfiguration,
  KEY_HELD_BY_SHELL,
  setConfiguration,
} from '../src/settings'
import { pickProvider } from './provider-menu'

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

async function mount() {
  const container = document.createElement('div')
  document.body.append(container)
  dispose = (await mountAiPanel(container)).dispose
  return container.firstElementChild!.shadowRoot!
}

describe('visible key-storage failure warnings', () => {
  it('shows the old-stored-key warning while allowing a memory-only configuration', async () => {
    store.get.mockResolvedValue(null)
    const root = await mount()
    store.set.mockRejectedValue(new Error('Storage denied'))
    // Use these settings tests the key first
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    )
    pickProvider(root.getElementById('provider')!, config.provider)
    ;(root.getElementById('key') as HTMLInputElement).value = config.apiKey
    ;(root.getElementById('model') as HTMLInputElement).value = config.model
    root.getElementById('settings')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => {
      expect(root.getElementById('settings-status')!.textContent).toContain(
        'previously saved key may remain',
      )
    })
    expect(root.getElementById('settings-status')!.textContent).toContain('Ready for this session')
    expect(await getConfiguration()).toEqual({
      ...config,
      apiKey: KEY_HELD_BY_SHELL,
      verified: true,
    })
    vi.unstubAllGlobals()
  })

  it('clears visible credentials immediately and never claims deletion when Forget fails', async () => {
    await setConfiguration({ ...config, remember: true })
    const root = await mount()
    // the field holds the placeholder of the held key, never the key
    expect((root.getElementById('key') as HTMLInputElement).value).toBe(KEY_HELD_BY_SHELL)
    store.set.mockRejectedValue(new Error('Storage denied'))
    root.getElementById('forget')!.click()
    expect((root.getElementById('key') as HTMLInputElement).value).toBe('')
    expect(await getConfiguration()).toBeNull()
    await vi.waitFor(() => {
      expect(root.getElementById('settings-status')!.textContent).toContain(
        'key is disabled for this page',
      )
    })
    expect(root.getElementById('settings-status')!.textContent).toContain(
      'previously saved key may remain',
    )
    expect(root.getElementById('settings-status')!.textContent).not.toContain('were cleared')
  })
})
