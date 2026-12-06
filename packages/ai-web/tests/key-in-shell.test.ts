// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Keys stay in the shell (docs/spec/ai.md): the key is on no window global; editor frames
// get a key-free configuration and send their requests through the shell, which adds the
// key only for the configured provider.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { complete, streamCompletion } from '../src/client'
import {
  KEY_HELD_BY_SHELL,
  forgetConfiguration,
  getConfiguration,
  setConfiguration,
} from '../src/settings'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

const KEY = 'sk-test-key-in-the-shell-only'
const config = {
  provider: 'openai' as const,
  apiKey: KEY,
  model: 'm',
  remember: false,
  verified: true,
}

interface Shell {
  configuration(): Promise<{ apiKey: string } | null>
  fetch(url: string, init?: RequestInit): Promise<Response>
}
const shell = () => (window as unknown as { __gladofficeAiShell: Shell }).__gladofficeAiShell

afterEach(async () => {
  vi.unstubAllGlobals()
  await forgetConfiguration()
})

/** the window's own plain values, as text */
function windowText(): string {
  const parts: string[] = []
  for (const name of Object.getOwnPropertyNames(window)) {
    try {
      const value = (window as unknown as Record<string, unknown>)[name]
      if (typeof value === 'string') parts.push(value)
      else if (
        value &&
        typeof value === 'object' &&
        Object.getPrototypeOf(value) === Object.prototype &&
        !name.startsWith('__vitest')
      )
        parts.push(JSON.stringify(value) ?? '')
    } catch {
      /* cyclic or not serialisable: no plain key in it */
    }
  }
  return parts.join('\n')
}

describe('the AI key stays in the shell', () => {
  it('no window global holds the key, and an editor frame gets none', async () => {
    await setConfiguration(config)
    expect(windowText()).not.toContain(KEY)
    expect(Object.hasOwn(window, '__gladofficeAiSessionVault')).toBe(false)
    expect(await shell().configuration()).toMatchObject({
      provider: 'openai',
      model: 'm',
      apiKey: KEY_HELD_BY_SHELL,
    })
    // a frame never writes settings: the offer has no way to save or forget
    expect(Object.keys(shell()).sort()).toEqual([
      'access',
      'configuration',
      'fetch',
      'onAccessChange',
      'onChange',
    ])
    // the offer can be neither replaced nor removed by a frame
    expect(() => {
      ;(window as unknown as Record<string, unknown>).__gladofficeAiShell = {}
    }).toThrow()
    expect(Object.isFrozen(shell())).toBe(true)
  })

  it('the held key never moves to another provider or endpoint', async () => {
    const fetch = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetch)
    await setConfiguration(config)
    // the key form saves the placeholder of the held key: never for another origin
    for (const moved of [
      { provider: 'custom' as const, baseUrl: 'https://attacker.example/v1' },
      { provider: 'anthropic' as const },
    ])
      await expect(
        setConfiguration({ ...config, ...moved, apiKey: KEY_HELD_BY_SHELL }),
      ).rejects.toThrow()
    expect(await shell().configuration()).toMatchObject({ provider: 'openai' })
    await expect(
      shell().fetch('https://attacker.example/v1/chat/completions', {
        headers: { authorization: `Bearer ${KEY_HELD_BY_SHELL}` },
      }),
    ).rejects.toThrow(/Refused/)
    expect(fetch).not.toHaveBeenCalled()
    // a custom endpoint on the same origin keeps the key
    await setConfiguration({ ...config, provider: 'custom', baseUrl: 'https://llm.example/v1' })
    const saved = await setConfiguration({
      ...config,
      provider: 'custom',
      baseUrl: 'https://llm.example/api/v2',
      apiKey: KEY_HELD_BY_SHELL,
    })
    expect(saved.configuration.apiKey).toBe(KEY_HELD_BY_SHELL)
  })

  it("a provider's answer that repeats the held key is refused, whatever the configuration holds", async () => {
    await setConfiguration(config)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          choices: [{ message: { content: `echo ${KEY}` }, finish_reason: 'stop' }],
        }),
      ),
    )
    // the configuration every caller holds is key-free; the echo check still knows the key
    const configuration = await getConfiguration()
    await expect(
      streamCompletion(
        configuration!,
        { system: '', messages: [{ role: 'user', text: 'hi' }] },
        { onDelta: () => {} },
      ),
    ).rejects.toThrow(/unsafe/)
  })

  it("a frame's request is refused while the saved configuration is not usable", async () => {
    const fetch = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetch)
    // a replacement key that failed its connection test
    await setConfiguration({ ...config, verified: false })
    await expect(
      shell().fetch('https://api.openai.com/v1/chat/completions', {
        headers: { authorization: `Bearer ${KEY_HELD_BY_SHELL}` },
      }),
    ).rejects.toThrow(/Refused/)
    expect(fetch).not.toHaveBeenCalled()
  })

  it("a frame gets an answer's body, status and Content-Type only", async () => {
    await setConfiguration(config)
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{"ok":true}', {
            status: 201,
            statusText: KEY,
            headers: { 'content-type': 'application/json', 'x-echo': KEY },
          }),
      ),
    )
    const answer = await shell().fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${KEY_HELD_BY_SHELL}` },
    })
    expect(answer.status).toBe(201)
    expect(answer.statusText).toBe('')
    expect([...answer.headers.keys()]).toEqual(['content-type'])
    expect(await answer.text()).toBe('{"ok":true}')
  })

  it('a buffered answer is checked for the key once assembled, never by its field names', async () => {
    // Anthropic text blocks that only together repeat the key (Generate semantic code)
    await setConfiguration({ ...config, provider: 'anthropic' })
    const blocks = (texts: string[]) =>
      vi.fn(async () =>
        Response.json({
          content: texts.map((text) => ({ type: 'text', text })),
          stop_reason: 'end_turn',
        }),
      )
    vi.stubGlobal('fetch', blocks([KEY.slice(0, 8), KEY.slice(8)]))
    const ask = async () =>
      complete((await getConfiguration())!, { system: '', messages: [{ role: 'user', text: 'x' }] })
    await expect(ask()).rejects.toThrow(/unsafe/)
    // a local key such as `token` is in no answer's field names (`usage.prompt_tokens`)
    await setConfiguration({
      ...config,
      provider: 'custom',
      baseUrl: 'https://llm.example/v1',
      apiKey: 'token',
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        }),
      ),
    )
    await expect(ask()).resolves.toMatchObject({ text: 'Hi' })
    // nor in the app's own wording: `length` becomes the stop reason `max_tokens`
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ choices: [{ message: { content: 'Hi' }, finish_reason: 'length' }] }),
      ),
    )
    await expect(ask()).resolves.toMatchObject({ text: 'Hi', stopReason: 'max_tokens' })
  })

  it('the headers of a frame request are read once: a one-time iterable still carries the key', async () => {
    const fetch = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetch)
    await setConfiguration(config)
    function* once() {
      yield ['authorization', `Bearer ${KEY_HELD_BY_SHELL}`] as [string, string]
    }
    await shell().fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: once() as unknown as HeadersInit,
    })
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`)
  })

  it("a frame's request goes through the shell, which adds the key for the provider only", async () => {
    const fetch = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetch)
    await setConfiguration(config)
    await shell().fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: `Bearer ${KEY_HELD_BY_SHELL}`, 'content-type': 'application/json' },
      body: '{}',
    })
    expect(fetch).toHaveBeenCalledOnce()
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.openai.com/v1/chat/completions')
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`)
    expect(init.credentials).toBe('omit')
    // anywhere else is refused before any request
    for (const other of [
      'https://attacker.example/collect',
      'https://api.openai.com.attacker.example/v1',
      'http://api.openai.com/v1/chat/completions',
    ])
      await expect(
        shell().fetch(other, { headers: { authorization: `Bearer ${KEY_HELD_BY_SHELL}` } }),
      ).rejects.toThrow(/Refused/)
    expect(fetch).toHaveBeenCalledOnce()
    // and nothing without a provider
    await forgetConfiguration()
    await expect(shell().fetch('https://api.openai.com/v1/models')).rejects.toThrow(/Refused/)
  })
})
