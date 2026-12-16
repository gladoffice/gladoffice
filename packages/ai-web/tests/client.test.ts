// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildRequest, complete } from '../src/client'
import {
  forgetConfiguration,
  getConfiguration,
  KEY_HELD_BY_SHELL,
  setConfiguration,
  validateConfiguration,
} from '../src/settings'
import type { AiConfiguration, CompletionRequest } from '../src/types'
import { session } from '../src/settings-session'
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const config: AiConfiguration = {
  provider: 'openai',
  apiKey: 'private-test-value',
  model: 'model-test',
  remember: false,
  verified: true,
}
const request: CompletionRequest = {
  system: 'Office helper',
  messages: [{ role: 'user', text: 'Private prompt' }],
}
const response = (data: unknown) =>
  new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })
afterEach(async () => {
  vi.unstubAllGlobals()
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
})

describe('browser-direct provider protocol', () => {
  it('uses fixed HTTPS endpoints and never puts keys in URLs or request bodies', () => {
    for (const provider of ['anthropic', 'openai', 'gemini'] as const) {
      const built = buildRequest({ ...config, provider, baseUrl: 'https://evil.invalid' }, request)
      expect(built.url).toMatch(/^https:/)
      expect(built.url + JSON.stringify(built.body)).not.toContain(config.apiKey)
      expect(built.url).not.toContain('evil')
    }
  })
  it('sets the Anthropic direct-browser-access header', () => {
    const built = buildRequest({ ...config, provider: 'anthropic' }, request)
    expect(built.headers['anthropic-dangerous-direct-browser-access']).toBe('true')
    expect(built.headers['x-api-key']).toBe(config.apiKey)
  })
  it('rejects unsupported IPv6 HTTP but preserves valid HTTPS IPv6 endpoints', () => {
    expect(() =>
      validateConfiguration({
        ...config,
        provider: 'custom',
        baseUrl: 'http://[::1]:11434/v1',
      }),
    ).toThrow('use http://localhost or http://127.0.0.1')
    expect(
      validateConfiguration({
        ...config,
        provider: 'custom',
        baseUrl: 'https://[::1]:11434/v1',
      }).baseUrl,
    ).toBe('https://[::1]:11434/v1')
  })
  it('uses Gemini header authentication, encoded model IDs, and correct content roles', () => {
    const built = buildRequest(
      { ...config, provider: 'gemini', model: 'models/test?key=not-a-key' },
      request,
    )
    expect(new URL(built.url).search).toBe('')
    expect(built.headers['x-goog-api-key']).toBe(config.apiKey)
    expect(built.body.contents).toEqual([{ role: 'user', parts: [{ text: 'Private prompt' }] }])
  })
  it('rejects credentials, queries, fragments, insecure or unsupported schemes', () => {
    for (const baseUrl of [
      'http://example.com',
      'https://x:y@example.com',
      'https://example.com?key=x',
      'https://example.com/#fragment',
      'file:///tmp',
      'javascript:alert(1)',
    ]) {
      expect(() => validateConfiguration({ ...config, provider: 'custom', baseUrl })).toThrow()
    }
    expect(
      validateConfiguration({
        ...config,
        provider: 'custom',
        baseUrl: 'http://localhost:11434/v1/',
      }).baseUrl,
    ).toBe('http://localhost:11434/v1')
  })
  it('sends one POST with no cookies, cache, redirects or referrer and parses OpenAI tool calls', async () => {
    const fetch = vi.fn().mockResolvedValue(
      response({
        choices: [
          {
            message: {
              content: 'Done',
              tool_calls: [
                { id: 'call1', function: { name: 'edit', arguments: '{"text":"hello"}' } },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      }),
    )
    const result = await complete(config, request, { fetch })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]![1]).toMatchObject({
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      mode: 'cors',
      method: 'POST',
    })
    expect(result.toolCalls).toEqual([{ id: 'call1', name: 'edit', input: { text: 'hello' } }])
  })
  it('preserves Anthropic tool results and vision payloads', async () => {
    const built = buildRequest(
      { ...config, provider: 'anthropic' },
      {
        system: '',
        messages: [
          { role: 'user', text: 'Read', images: [{ mime: 'image/png', base64: 'AA==' }] },
          { role: 'assistant', text: '', toolCalls: [{ id: 'x', name: 'read', input: {} }] },
          { role: 'tool', results: [{ id: 'x', name: 'read', output: 'Text' }] },
        ],
      },
    )
    expect(JSON.stringify(built.body)).toContain('tool_result')
    expect(JSON.stringify(built.body)).toContain('media_type')
    const fetch = vi.fn().mockResolvedValue(
      response({
        content: [
          { type: 'text', text: 'Hi' },
          { type: 'tool_use', id: 'x', name: 'read', input: {} },
        ],
        stop_reason: 'tool_use',
      }),
    )
    expect(
      (await complete({ ...config, provider: 'anthropic' }, request, { fetch })).toolCalls[0]?.name,
    ).toBe('read')
  })
  it('preserves Gemini thought signatures for multi-turn function calls', async () => {
    const fetch = vi.fn().mockResolvedValue(
      response({
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: 'private reasoning' },
                { text: 'Hello' },
                {
                  thoughtSignature: 'opaque-token',
                  functionCall: { name: 'edit', args: { value: 1 } },
                },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      }),
    )
    const result = await complete({ ...config, provider: 'gemini' }, request, { fetch })
    expect(result.text).toBe('Hello')
    expect(result.toolCalls[0]?.signature).toBe('opaque-token')
    const next = buildRequest(
      { ...config, provider: 'gemini' },
      { ...request, messages: [{ role: 'assistant', text: '', toolCalls: result.toolCalls }] },
    )
    expect(JSON.stringify(next.body)).toContain('opaque-token')
  })
  it('reports CORS honestly without retry or proxy fallback', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(complete(config, request, { fetch })).rejects.toThrow(
      'Possible causes include CORS',
    )
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('does not echo an invalid successful response body into an error', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response('synthetic-private-response-text', { status: 200 }))
    await expect(complete(config, request, { fetch })).rejects.toThrow('invalid JSON response')
  })
  it('does not reflect provider bodies that could echo keys or document data', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(`error: ${config.apiKey} ${request.messages[0]!.role}`, { status: 403 }),
      )
    await expect(complete(config, request, { fetch })).rejects.toThrow('HTTP 403')
    await expect(complete(config, request, { fetch })).rejects.not.toThrow(config.apiKey)
  })
})

describe('explicit local key storage', () => {
  function storage() {
    const data = new Map<string, unknown>()
    store.get.mockImplementation(
      async (key: string, fallback: unknown) => data.get(key) ?? fallback,
    )
    store.set.mockImplementation(async (key: string, value: unknown) => {
      data.set(key, value)
    })
    return store
  }
  it('stores keys only in memory by default and clears a previous remembered copy', async () => {
    const store = storage()
    await setConfiguration(config)
    expect(store.set).toHaveBeenCalledWith('gladoffice.ai.configuration', null)
    // the view is key-free: the key stays in the vault (Keys stay in the shell)
    expect((await getConfiguration())?.apiKey).toBe(KEY_HELD_BY_SHELL)
  })
  it('a key not remembered is gone after a reload and was never written anywhere', async () => {
    // ai.md: the key stays in memory unless the user ticks "remember"
    const data = storage()
    await setConfiguration(config)
    const written = JSON.stringify(data.set.mock.calls)
    expect(written).not.toContain(config.apiKey)
    for (const web of [globalThis.localStorage, globalThis.sessionStorage])
      if (web)
        for (let i = 0; i < web.length; i++)
          expect(web.getItem(web.key(i)!) ?? '').not.toContain(config.apiKey)
    // a reload: the settings modules start again over the same stored settings
    vi.resetModules()
    const reloaded = await import('../src/settings')
    expect(await reloaded.getConfiguration()).toBeNull()
  })
  it('writes a key only after the user chooses remember and forget removes it', async () => {
    const store = storage()
    await setConfiguration({ ...config, remember: true })
    expect(store.set).toHaveBeenCalledWith(
      'gladoffice.ai.configuration',
      expect.objectContaining({ remember: true }),
    )
    await forgetConfiguration()
    expect(await getConfiguration()).toBeNull()
    expect(store.set).toHaveBeenLastCalledWith('gladoffice.ai.configuration', null)
  })
  it('reports quota failure rather than pretending the key was saved', async () => {
    const store = storage()
    store.set.mockImplementation(() => {
      throw new DOMException('Quota', 'QuotaExceededError')
    })
    await expect(setConfiguration({ ...config, remember: true })).rejects.toThrow('Quota')
    expect(await getConfiguration()).toBeNull()
  })
  it('uses a new memory-only key when storage fails and discloses an older saved copy', async () => {
    storage()
    await setConfiguration({ ...config, apiKey: 'older-test-key', remember: true })
    store.set.mockRejectedValue(new Error('Storage denied'))
    store.get.mockRejectedValue(new Error('Storage denied'))
    const result = await setConfiguration(config)
    expect(result.warning).toContain('previously saved key may remain')
    expect(result.warning).toContain('return after reload')
    const reads = store.get.mock.calls.length
    const held = { ...config, apiKey: KEY_HELD_BY_SHELL }
    expect(await getConfiguration()).toEqual(held)
    expect(await getConfiguration()).toEqual(held)
    expect(store.get).toHaveBeenCalledTimes(reads)
    const fetch = vi.fn().mockResolvedValue(
      response({
        choices: [{ message: { content: 'Memory key worked' }, finish_reason: 'stop' }],
      }),
    )
    vi.stubGlobal('fetch', fetch)
    const remembered = await getConfiguration()
    const reply = await complete(remembered!, {
      system: '',
      messages: [{ role: 'user', text: 'Hi' }],
    })
    expect(reply.text).toBe('Memory key worked')
    expect(fetch.mock.calls[0]![1].headers.authorization).toBe(`Bearer ${config.apiKey}`)
  })
  it('revokes the memory key immediately when persistent forgetting fails', async () => {
    storage()
    await setConfiguration({ ...config, remember: true })
    store.set.mockRejectedValue(new Error('Storage denied'))
    const forgotten = forgetConfiguration()
    expect(await getConfiguration()).toBeNull()
    expect((await forgotten).warning).toContain('previously saved key may remain')
    const reads = store.get.mock.calls.length
    expect(await getConfiguration()).toBeNull()
    expect(await getConfiguration()).toBeNull()
    expect(store.get).toHaveBeenCalledTimes(reads)
  })
  it('does not resurrect a forgotten key from a previously started storage read', async () => {
    storage()
    session.configuration = undefined
    let resolve!: (configuration: AiConfiguration) => void
    store.get.mockImplementation(
      () =>
        new Promise<AiConfiguration>((done) => {
          resolve = done
        }),
    )
    const reading = getConfiguration()
    store.set.mockRejectedValue(new Error('Storage denied'))
    expect((await forgetConfiguration()).warning).toBeDefined()
    resolve({ ...config, remember: true })
    expect(await reading).toBeNull()
    expect(await getConfiguration()).toBeNull()
    expect(store.get).toHaveBeenCalledOnce()
  })
  it('does not revive a key when an earlier remember request finishes after Forget', async () => {
    storage()
    let resolve!: () => void
    store.set.mockImplementationOnce(
      () =>
        new Promise<void>((done) => {
          resolve = done
        }),
    )
    const remembering = setConfiguration({ ...config, remember: true })
    store.set.mockRejectedValue(new Error('Storage denied'))
    expect((await forgetConfiguration()).warning).toBeDefined()
    resolve()
    await remembering
    expect(await getConfiguration()).toBeNull()
  })
  it('does not fetch while loading or saving settings', async () => {
    storage()
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await setConfiguration(config)
    await getConfiguration()
    await forgetConfiguration()
    expect(fetch).not.toHaveBeenCalled()
  })
})
