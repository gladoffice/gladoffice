// SPDX-License-Identifier: Apache-2.0
// Usable configuration (docs/spec/ai.md, Usable configuration): a key once it passed a
// connection test, a local agent once its command was found, Copy prompt always.
import { afterEach, expect, it, vi } from 'vitest'
import {
  forgetConfiguration,
  getAgentAccess,
  getConfiguration,
  KEY_HELD_BY_SHELL,
  onAgentAccessChange,
  setConfiguration,
  usableConfiguration,
  validateConfiguration,
  withUsableConfiguration,
} from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
afterEach(async () => {
  await forgetConfiguration()
})

// first: the session has not read the remembered configuration yet
it('a configuration saved before verification is not usable', async () => {
  // a remembered configuration from before 2026-12-05 has no `verified`
  store.get.mockResolvedValue({
    provider: 'anthropic',
    apiKey: 'k',
    model: 'claude-x',
    remember: true,
  })
  const saved = await getConfiguration()
  expect(saved?.model).toBe('claude-x')
  expect(usableConfiguration(saved)).toBe(false)
})

it('a key is usable only after it passed a connection test', async () => {
  const key = { provider: 'openai' as const, apiKey: 'k', model: 'gpt-x', remember: false }
  expect(usableConfiguration(validateConfiguration(key))).toBe(false)
  expect(usableConfiguration(validateConfiguration({ ...key, verified: true }))).toBe(true)
  // only true is kept
  expect(validateConfiguration({ ...key, verified: false })).not.toHaveProperty('verified')
  await setConfiguration({ ...key, verified: true })
  expect(usableConfiguration(await getConfiguration())).toBe(true)
  expect(usableConfiguration(null)).toBe(false)
})

it('agent access is available only with a usable configuration', async () => {
  // a key that failed its test leaves Send and the transport off, even with history
  const key = { provider: 'openai' as const, apiKey: 'k', model: 'gpt-x', remember: false }
  await setConfiguration({ ...key, verified: true })
  expect(getAgentAccess().available).toBe(true)
  const seen: boolean[] = []
  const stop = onAgentAccessChange((access) => seen.push(access.available))
  await setConfiguration(key)
  stop()
  expect(getAgentAccess().available).toBe(false)
  expect(seen.at(-1)).toBe(false)
})

it('a keyed request runs only with a usable configuration, and a settings change aborts it', async () => {
  const key = { provider: 'openai' as const, apiKey: 'k', model: 'gpt-x', remember: false }
  const request = vi.fn(async (_c: unknown, signal: AbortSignal) => signal)
  // not usable: nothing runs
  await setConfiguration(key)
  expect(await withUsableConfiguration(request)).toBeNull()
  expect(request).not.toHaveBeenCalled()
  await setConfiguration({ ...key, verified: true })
  let seen: AbortSignal | undefined
  let finish!: () => void
  const pending = withUsableConfiguration(async (configuration, signal) => {
    // key-free: keyedFetch puts the key in when a request is sent
    expect(configuration.apiKey).toBe(KEY_HELD_BY_SHELL)
    seen = signal
    await new Promise<void>((done) => (finish = done))
    return signal.aborted
  })
  await vi.waitFor(() => expect(seen).toBeDefined())
  await forgetConfiguration()
  finish()
  expect(await pending).toBe(true)
})

it('the first gated request after loading the remembered settings runs', async () => {
  // a fresh window: the remembered verified key loads during the gate's own read
  store.get.mockResolvedValueOnce({
    provider: 'openai',
    apiKey: 'k',
    model: 'gpt-x',
    remember: true,
    verified: true,
  })
  const { session } = await import('../src/settings-session')
  session.configuration = undefined
  expect(await withUsableConfiguration(async () => 'ran')).toBe('ran')
})

it('a local agent and Copy prompt are usable', () => {
  const prompt = { provider: 'prompt' as const, apiKey: '', model: '', remember: false }
  expect(usableConfiguration(validateConfiguration(prompt))).toBe(true)
  const acp = { provider: 'acp' as const, apiKey: '', model: '', agent: 'custom', remember: false }
  expect(usableConfiguration(validateConfiguration(acp))).toBe(false)
  expect(usableConfiguration(validateConfiguration({ ...acp, verified: true }))).toBe(true)
})
