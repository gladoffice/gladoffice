// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A window coming back to the front reads the AI settings again, with or without a
// BroadcastChannel (docs/spec/ai.md, Other windows).
import { expect, it, vi } from 'vitest'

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

it('focus drops a key another window forgot, without a BroadcastChannel', async () => {
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.resetModules()
  const a = await import('../src/settings')
  await a.setConfiguration({
    provider: 'openai',
    apiKey: 'sk-shared',
    model: 'gpt-x',
    remember: true,
    verified: true,
  })
  expect(a.getAgentAccess().available).toBe(true)
  // another window forgets: the store moves, and no message comes
  stored.set('gladoffice.ai.configuration', null)
  stored.set('gladoffice.ai.revision', Number(stored.get('gladoffice.ai.revision')) + 1)
  window.dispatchEvent(new Event('focus'))
  await vi.waitFor(() => expect(a.getAgentAccess().available).toBe(false))
  vi.unstubAllGlobals()
})
