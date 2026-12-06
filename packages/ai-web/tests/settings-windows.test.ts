// SPDX-License-Identifier: Apache-2.0
// Two windows of the app share the remembered settings and their revision (docs/spec/ai.md,
// Use these settings runs the connection test): a Forget in one revokes the key in every
// window, and a save prepared before it never writes the key back.
import { afterEach, expect, it, vi } from 'vitest'

// one browser's settings store, shared by both windows
const stored = vi.hoisted(() => new Map<string, unknown>())
vi.mock('@gladoffice/platform', () => ({
  platform: {
    settings: {
      get: async (key: string, fallback: unknown) => (stored.has(key) ? stored.get(key) : fallback),
      set: async (key: string, value: unknown) => void stored.set(key, value),
      swap: async (key: string, expected: unknown, writes: Record<string, unknown>) => {
        if (!Object.is(stored.get(key), expected)) return false
        for (const [name, value] of Object.entries(writes)) stored.set(name, value)
        return true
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
afterEach(() => stored.clear())

it("Forget in another window revokes this window's key at once", async () => {
  const a = await openWindow()
  await a.setConfiguration(key)
  expect(a.getAgentAccess().available).toBe(true)
  const b = await openWindow()
  expect((await b.getConfiguration())?.model).toBe('gpt-x')
  await b.forgetConfiguration()
  await vi.waitFor(() => expect(a.getAgentAccess().available).toBe(false))
  expect(await a.getConfiguration()).toBeNull()
})

it("a save prepared before another window's Forget never writes the key back", async () => {
  const a = await openWindow()
  await a.setConfiguration(key)
  const before = await a.storedRevision()
  const b = await openWindow()
  await b.forgetConfiguration()
  const result = await a.setConfiguration({ ...key, apiKey: 'sk-late' }, { revision: before })
  expect(result.dropped).toBe(true)
  expect(stored.get('gladoffice.ai.configuration')).toBeNull()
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
  stored.set('gladoffice.ai.revision', Number(stored.get('gladoffice.ai.revision')) + 1)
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
  stored.set('gladoffice.ai.revision', Number(stored.get('gladoffice.ai.revision')) + 1)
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
  await new Promise((done) => setTimeout(done, 20))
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
