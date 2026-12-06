// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  forgetConfiguration,
  getAgentAccess,
  getConfiguration,
  KEY_HELD_BY_SHELL,
  onAgentAccessChange,
  setConfiguration,
} from '../src/settings'
import { session } from '../src/settings-session'
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const config = {
  provider: 'openai' as const,
  apiKey: 'KEY_SENTINEL',
  model: 'test',
  remember: false,
  verified: true,
}
const deferred = () => {
  let resolve!: () => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<void>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
afterEach(async () => {
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
})

describe('key-free agent access', () => {
  it('settings intent invalidates access before persistence settles', async () => {
    await setConfiguration(config)
    const old = getAgentAccess()
    const pending = deferred()
    store.set.mockReturnValueOnce(pending.promise)
    const seen: unknown[] = []
    const stop = onAgentAccessChange((access) => seen.push(access))
    const saving = setConfiguration({ ...config, remember: true, apiKey: 'REPLACEMENT_KEY' })
    expect(getAgentAccess()).toEqual({ generation: old.generation + 1, available: false })
    expect(seen).toEqual([getAgentAccess()])
    expect(await getConfiguration()).toBeNull()
    pending.resolve()
    await saving
    expect(getAgentAccess()).toEqual({ generation: old.generation + 2, available: true })
    expect(JSON.stringify(seen)).not.toMatch(/KEY|apiKey|model|provider/)
    stop()
  })
  it('failed remembered replacement restores access under a new generation', async () => {
    await setConfiguration(config)
    const old = getAgentAccess()
    const pending = deferred()
    store.set.mockReturnValueOnce(pending.promise)
    const saving = setConfiguration({ ...config, remember: true })
    const rejected = expect(saving).rejects.toThrow('could not be stored')
    pending.reject(new Error('Storage echoed KEY_SENTINEL'))
    await rejected
    expect(getAgentAccess()).toEqual({ generation: old.generation + 2, available: true })
    expect(await getConfiguration()).toEqual({ ...config, apiKey: KEY_HELD_BY_SHELL })
  })
  it('a failed older replacement cannot restore access after Forget', async () => {
    await setConfiguration(config)
    const pending = deferred()
    store.set.mockReturnValueOnce(pending.promise)
    const saving = setConfiguration({ ...config, remember: true })
    const rejected = expect(saving).rejects.toThrow()
    await forgetConfiguration()
    const forgotten = getAgentAccess()
    pending.reject(new Error('blocked'))
    await rejected
    expect(getAgentAccess()).toEqual(forgotten)
    expect(await getConfiguration()).toBeNull()
  })
  it('Forget notifies synchronously while storage is blocked', async () => {
    await setConfiguration(config)
    const pending = deferred()
    store.set.mockReturnValueOnce(pending.promise)
    const listener = vi.fn()
    const stop = onAgentAccessChange(listener)
    const forgetting = forgetConfiguration()
    expect(listener).toHaveBeenCalledOnce()
    expect(listener).toHaveBeenCalledWith(getAgentAccess(), 'configuration')
    expect(getAgentAccess().available).toBe(false)
    pending.resolve()
    await forgetting
    stop()
  })
  it('hydration activates access with a fresh generation and a key-free origin', async () => {
    await forgetConfiguration()
    const old = getAgentAccess()
    session.configuration = undefined
    store.get.mockResolvedValueOnce({ ...config, remember: true })
    const listener = vi.fn()
    const stop = onAgentAccessChange(listener)
    await getConfiguration()
    expect(getAgentAccess()).toEqual({ generation: old.generation + 1, available: true })
    expect(listener).toHaveBeenCalledWith(getAgentAccess(), 'hydration')
    expect(JSON.stringify(listener.mock.calls)).not.toContain(config.apiKey)
    stop()
    vi.unstubAllGlobals()
  })
})
