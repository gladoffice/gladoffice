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
  expect((await b.getConfiguration())?.apiKey).toBe('sk-shared')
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

it('a keyed request reads the stored settings first: a key forgotten elsewhere is not used', async () => {
  const a = await openWindow()
  await a.setConfiguration(key)
  // another window forgot it, and no message arrived (the storage-less fallback)
  stored.set('gladoffice.ai.configuration', null)
  stored.set('gladoffice.ai.revision', Number(stored.get('gladoffice.ai.revision')) + 1)
  const request = vi.fn(async () => 'sent')
  expect(await a.withUsableConfiguration(request)).toBeNull()
  expect(request).not.toHaveBeenCalled()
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
