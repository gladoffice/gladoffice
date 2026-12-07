// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// One AI at a time (docs/spec/ai.md): while an outside AI is in use no keyed request leaves
// and the key is not read; the user's own connection test still goes.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  KEY_HELD_BY_SHELL,
  forgetConfiguration,
  gateProvider,
  getAgentAccess,
  keyedFetch,
  onAgentAccessChange,
  setConfiguration,
} from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

afterEach(async () => {
  gateProvider(() => true)
  vi.unstubAllGlobals()
  await forgetConfiguration()
})

describe('one AI at a time', () => {
  it("an outside AI in use sends no keyed request and reads no key, and the user's test still goes", async () => {
    const saved = {
      provider: 'openai' as const,
      apiKey: 'sk-remembered',
      model: 'm',
      remember: true,
      verified: true,
    }
    store.get.mockImplementation(async () => saved)
    await setConfiguration(saved)
    const sent = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', sent)
    const url = 'https://api.openai.com/v1/chat/completions'
    const held = { headers: { authorization: `Bearer ${KEY_HELD_BY_SHELL}` } }

    gateProvider(() => false)
    store.get.mockClear()
    await expect(keyedFetch(url, held)).rejects.toThrow(/outside AI/)
    await expect(keyedFetch(url, held, 'frame')).rejects.toThrow(/outside AI/)
    // a provider without a key (a local server) is refused as well
    await expect(keyedFetch(url, {})).rejects.toThrow(/outside AI/)
    expect(store.get).not.toHaveBeenCalled()
    expect(sent).not.toHaveBeenCalled()

    // Test connection with the key the user typed
    await keyedFetch(url, { headers: { authorization: 'Bearer sk-typed' } }, 'test')
    expect(sent).toHaveBeenCalledTimes(1)

    gateProvider(() => true)
    await keyedFetch(url, held)
    expect(sent).toHaveBeenCalledTimes(2)
  })

  it('the agent access every session checks is closed while the gate is, and its change reaches them', async () => {
    const saved = {
      provider: 'openai' as const,
      apiKey: 'sk-remembered',
      model: 'm',
      remember: true,
      verified: true,
    }
    store.get.mockImplementation(async () => saved)
    await setConfiguration(saved)
    let open = true
    const changed = gateProvider(() => open)
    expect(getAgentAccess().available).toBe(true)
    const heard = vi.fn()
    const stop = onAgentAccessChange((access) => heard(access.available))
    open = false
    changed()
    expect(getAgentAccess().available).toBe(false)
    expect(heard).toHaveBeenLastCalledWith(false)
    stop()
  })
})
