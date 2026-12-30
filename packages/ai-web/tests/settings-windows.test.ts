// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Two windows of the app share the remembered settings (docs/spec/ai.md, Other windows): a
// change in one takes effect in the other when the user comes back to it, and a keyed request
// always reads the store.
import { afterEach, expect, it, vi } from 'vitest'

// one browser's settings store, shared by both windows
const stored = vi.hoisted(() => new Map<string, unknown>())
const writes = vi.hoisted(() => ({ fail: false, each: [] as boolean[] }))
vi.mock('@gladoffice/platform', () => ({
  platform: {
    settings: {
      get: async (key: string, fallback: unknown) => (stored.has(key) ? stored.get(key) : fallback),
      set: async (key: string, value: unknown) => {
        if (writes.each.shift() ?? writes.fail) throw new DOMException('blocked', 'SecurityError')
        stored.set(key, value)
      },
    },
  },
}))

type Settings = typeof import('../src/settings')
/** a window: its own copy of the settings module, as a second tab has */
async function openWindow(): Promise<Settings> {
  vi.resetModules()
  return import('../src/settings')
}
const key = {
  provider: 'openai' as const,
  apiKey: 'sk-shared',
  model: 'gpt-x',
  remember: true,
  verified: true as const,
}
afterEach(() => {
  stored.clear()
  writes.fail = false
  writes.each = []
})

it('a second Forget that storage refuses does not bring back a key saved between the two', async () => {
  const a = await openWindow()
  writes.each = [false, false, true]
  const first = a.forgetConfiguration()
  const save = a.setConfiguration(key)
  const second = a.forgetConfiguration()
  await Promise.all([first, save, second])
  await a.rereadStored()
  expect(await a.getConfiguration()).toBeNull()
})

it('after a failed Forget, a save storage took lets the next changes in, though a later one failed', async () => {
  const a = await openWindow()
  await a.setConfiguration(key)
  writes.each = [true, false, true]
  await a.forgetConfiguration()
  const taken = a.setConfiguration({ ...key, apiKey: 'sk-new' })
  await expect(a.setConfiguration({ ...key, apiKey: 'sk-newer' })).rejects.toThrow()
  await taken
  stored.set('gladoffice.ai.configuration', { ...key, model: 'gpt-y' })
  await a.rereadStored()
  expect((await a.getConfiguration())?.model).toBe('gpt-y')
})

it('a Forget whose write failed stays forgotten for this page when the window comes back', async () => {
  const a = await openWindow()
  await a.setConfiguration(key)
  writes.fail = true
  expect((await a.forgetConfiguration()).warning).toBeDefined()
  await a.rereadStored()
  expect(a.getAgentAccess().available).toBe(false)
  expect(await a.getConfiguration()).toBeNull()
})

it('a replacement that storage refuses after a failed Forget does not bring the old key back', async () => {
  const a = await openWindow()
  await a.setConfiguration(key)
  writes.fail = true
  await a.forgetConfiguration()
  await expect(a.setConfiguration({ ...key, apiKey: 'sk-new' })).rejects.toThrow()
  await a.rereadStored()
  expect(await a.getConfiguration()).toBeNull()
  // once storage takes a save, other windows' changes reach this one again
  writes.fail = false
  await a.setConfiguration({ ...key, apiKey: 'sk-new' })
  stored.set('gladoffice.ai.configuration', { ...key, model: 'gpt-y' })
  await a.rereadStored()
  expect((await a.getConfiguration())?.model).toBe('gpt-y')
})

it('coming back to the window while a Forget is being written does not bring the key back', async () => {
  const a = await openWindow()
  await a.setConfiguration(key)
  writes.fail = true
  const forgetting = a.forgetConfiguration()
  const returning = a.rereadStored()
  await Promise.all([forgetting, returning])
  expect(a.getAgentAccess().available).toBe(false)
  expect(await a.getConfiguration()).toBeNull()
})

it("another window's Forget takes effect when this window comes back", async () => {
  const a = await openWindow()
  await a.setConfiguration(key)
  const b = await openWindow()
  expect((await b.getConfiguration())?.model).toBe('gpt-x')
  await b.forgetConfiguration()
  await new Promise((done) => setTimeout(done, 20))
  expect(a.getAgentAccess().available).toBe(true)
  // the shell's return to the window (apps/web ai-in-use, applyStoredOnReturn)
  await a.rereadStored()
  expect(a.getAgentAccess().available).toBe(false)
  expect(await a.getConfiguration()).toBeNull()
  stored.set('gladoffice.ai.configuration', { ...key, model: 'gpt-y' })
  await a.rereadStored()
  expect((await a.getConfiguration())?.model).toBe('gpt-y')
})

it('a window opened before the first save takes that save when it comes back', async () => {
  const a = await openWindow()
  expect(await a.getConfiguration()).toBeNull()
  const b = await openWindow()
  await b.setConfiguration(key)
  await a.rereadStored()
  expect(a.getAgentAccess().available).toBe(true)
})

/** a keyed request as every caller builds it: the held key's placeholder in its header */
const keyed = (settings: Settings) =>
  settings.keyedFetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: `Bearer ${settings.KEY_HELD_BY_SHELL}` },
  })

it('a keyed request reads the remembered key from its store: a key forgotten elsewhere is not sent', async () => {
  const fetch = vi.fn(async () => new Response('{}'))
  vi.stubGlobal('fetch', fetch)
  const a = await openWindow()
  await a.setConfiguration(key)
  await keyed(a)
  expect(JSON.stringify(fetch.mock.calls[0])).toContain('sk-shared')
  // another window forgot it, and no message arrived
  stored.set('gladoffice.ai.configuration', null)
  await expect(keyed(a)).rejects.toThrow(/Refused/)
  expect(fetch).toHaveBeenCalledTimes(1)
  // and this window has dropped it
  expect(a.getAgentAccess().available).toBe(false)
  vi.unstubAllGlobals()
})

it('another provider saved elsewhere with the same key: the old provider gets nothing', async () => {
  const fetch = vi.fn(async () => new Response('{}'))
  vi.stubGlobal('fetch', fetch)
  const cloud = {
    ...key,
    provider: 'custom' as const,
    baseUrl: 'https://cloud.example/v1',
    model: 'm',
  }
  const a = await openWindow()
  await a.setConfiguration(cloud)
  // another window moved to a local gateway that takes the same token, and verified it
  stored.set('gladoffice.ai.configuration', { ...cloud, baseUrl: 'http://127.0.0.1:1234/v1' })
  await expect(
    a.keyedFetch('https://cloud.example/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${a.KEY_HELD_BY_SHELL}` },
    }),
  ).rejects.toThrow(/Refused/)
  expect(fetch).not.toHaveBeenCalled()
  // this window has taken the stored settings
  expect((await a.getConfiguration())?.baseUrl).toBe('http://127.0.0.1:1234/v1')
  vi.unstubAllGlobals()
})

it('a key with replacement characters goes into the request as it is', async () => {
  const fetch = vi.fn(async () => new Response('{}'))
  vi.stubGlobal('fetch', fetch)
  const a = await openWindow()
  await a.setConfiguration({ ...key, apiKey: 'local-$&-token', remember: false })
  await keyed(a)
  expect(JSON.stringify(fetch.mock.calls[0])).toContain('Bearer local-$&-token')
  vi.unstubAllGlobals()
})

it('a store that cannot be read sends no remembered key', async () => {
  const fetch = vi.fn(async () => new Response('{}'))
  vi.stubGlobal('fetch', fetch)
  const a = await openWindow()
  await a.setConfiguration(key)
  const get = stored.get.bind(stored)
  stored.get = () => {
    throw new Error('storage blocked')
  }
  await expect(keyed(a)).rejects.toThrow(/Refused/)
  stored.get = get
  expect(fetch).not.toHaveBeenCalled()
  // readable again (the keychain unlocked): the next request reads it and goes
  await keyed(a)
  expect(fetch).toHaveBeenCalledTimes(1)
  vi.unstubAllGlobals()
})

it("a memory-only key is this window's own: another window's Forget leaves it", async () => {
  const a = await openWindow()
  await a.setConfiguration({ ...key, remember: false })
  const b = await openWindow()
  await b.forgetConfiguration()
  await a.rereadStored()
  expect(a.getAgentAccess().available).toBe(true)
})

it('Forget in the same turn as a keyed request stops it before it starts', async () => {
  const a = await openWindow()
  await a.setConfiguration(key)
  const request = vi.fn(async () => 'sent')
  const pending = a.withUsableConfiguration(request)
  await a.forgetConfiguration()
  expect(await pending).toBeNull()
  expect(request).not.toHaveBeenCalled()
})
