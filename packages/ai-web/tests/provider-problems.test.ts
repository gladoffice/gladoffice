// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { complete, ProviderError } from '../src/client'
import { en } from '../src/locales/en'
import { mountAiPanel } from '../src/panel'
import { acpProblemText, classifyStatus, providerProblemText } from '../src/provider-problems'
import { readProviderStream } from '../src/provider-stream'
import { testConnection } from '../src/provider-test'
import { forgetConfiguration } from '../src/settings'
import type { AiConfiguration } from '../src/types'
import { pickProvider } from './provider-menu'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
afterEach(async () => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
  await forgetConfiguration()
})
const custom: AiConfiguration = {
  provider: 'custom',
  apiKey: 'PRIVATE_KEY_SENTINEL',
  model: 'deepseek-flash',
  baseUrl: 'https://api.deepseek.com',
  remember: false,
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

describe('provider failures are classified by status and body', () => {
  it.each([
    [401, '', 'key'],
    [403, '', 'key'],
    [429, '', 'rate-limit'],
    [404, '<html>Not Found</html>', 'not-found'],
    // OpenRouter: a model it does not serve; no provider of the model takes tools, or pictures
    [404, '{"error":{"message":"No endpoints found for acme/nova-2:free.","code":404}}', 'model'],
    [
      404,
      '{"error":{"message":"No endpoints found that support tool use. To learn more about provider routing, visit: https://openrouter.ai/docs/provider-routing","code":404}}',
      'bad-request',
    ],
    [
      404,
      '{"error":{"message":"No endpoints found that support image input","code":404}}',
      'bad-request',
    ],
    [404, '{"error":{"message":"The model `x` does not exist"}}', 'model'],
    [400, '{"error":{"message":"Model Not Exist"}}', 'model'],
    [400, "This model's maximum context length is 131072 tokens", 'too-large'],
    [413, '', 'too-large'],
    [400, '{"error":{"message":"invalid tool_choice"}}', 'bad-request'],
    [422, '', 'bad-request'],
    [500, '', 'server'],
    [503, '', 'server'],
  ] as const)('HTTP %i %s → %s', (status, body, problem) => {
    expect(classifyStatus(status, body)).toBe(problem)
  })
  it.each([
    [
      402,
      '{"error":{"message":"Insufficient Balance","type":"insufficient_balance_error","code":"invalid_request_error"}}',
    ],
    [402, ''],
    [
      402,
      '{"error":{"message":"Insufficient credits. Add more using https://openrouter.ai/credits"}}',
    ],
    [
      400,
      '{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}',
    ],
    [400, '{"error":{"message":"You exceeded your current quota","code":"insufficient_quota"}}'],
  ] as const)(
    'an account out of balance is its own problem, not a refused request (HTTP %i %s)',
    (status, body) => {
      expect(classifyStatus(status, body)).toBe('quota')
    },
  )
  it('a 404 from a fixed provider is the model', () => {
    expect(classifyStatus(404, '', true)).toBe('model')
  })
  it('the client error carries the problem and never the body text', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(json({ error: { message: 'Model Not Exist PRIVATE_KEY_SENTINEL' } }, 400))
    const error = await complete(custom, { system: 's', messages: [] }, { fetch }).catch(
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(ProviderError)
    expect(error).toMatchObject({ kind: 'endpoint', problem: 'model' })
    expect((error as Error).message).not.toMatch(/PRIVATE_KEY|Not Exist/)
  })
  it.each([
    // OpenRouter gives the HTTP status, Anthropic and OpenAI a name
    [custom, { error: { code: 429, message: 'Rate limited' }, choices: [] }, 'rate-limit'],
    [custom, { error: { code: 502, message: 'Provider returned error' } }, 'server'],
    [custom, { error: { code: 'rate_limit_exceeded', message: 'Slow down' } }, 'rate-limit'],
    [custom, { error: { message: 'failed' } }, 'invalid-response'],
    [
      { ...custom, provider: 'anthropic' },
      { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
      'server',
    ],
  ] as const)(
    'an error sent inside a stream says what went wrong (%#)',
    async (config, data, problem) => {
      const error = await readProviderStream(
        config,
        new Response(`${'type' in data ? 'event: error\n' : ''}data: ${JSON.stringify(data)}\n\n`, {
          headers: { 'content-type': 'text/event-stream' },
        }),
        () => undefined,
      ).catch((e: unknown) => e)
      expect(error).toMatchObject({ problem })
      expect((error as Error).message).not.toMatch(/Slow down|Overloaded|Provider returned/)
    },
  )
  it('a stream that breaks off is a lost connection', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode('data: {"choices":[{"index":0,"delta":{"content":"Hi"}}]}\n\n'),
        )
      },
      pull(controller) {
        controller.error(new TypeError('network error'))
      },
    })
    const error = await readProviderStream(
      custom,
      new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
      () => undefined,
    ).catch((e: unknown) => e)
    expect(error).toMatchObject({ kind: 'network', problem: 'connection-lost' })
  })
  it('an answer that stops arriving in the middle is a lost connection, one not begun is waited for', async () => {
    vi.useFakeTimers()
    try {
      let send!: (text: string) => void
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          send = (text) => controller.enqueue(new TextEncoder().encode(text))
        },
      })
      const texts: string[] = []
      const ended = vi.fn()
      void readProviderStream(
        custom,
        new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
        (text) => texts.push(text),
      ).catch(ended)
      await vi.advanceTimersByTimeAsync(20 * 60_000)
      send('data: {"choices":[{"index":0,"delta":{"content":"Hi"}}]}\n\n')
      await vi.advanceTimersByTimeAsync(14 * 60_000)
      // a comment keeps the connection alive
      send(': still working\n\n')
      await vi.advanceTimersByTimeAsync(14 * 60_000)
      expect(texts).toEqual(['Hi'])
      expect(ended).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(ended.mock.calls[0]?.[0]).toMatchObject({
        kind: 'network',
        problem: 'connection-lost',
      })
    } finally {
      vi.useRealTimers()
    }
  })
  it('an answer or an error that falls silent in the middle ends, and says what happened', async () => {
    vi.useFakeTimers()
    try {
      const begun = (text: string, status: number) =>
        new Response(
          new ReadableStream<Uint8Array>({
            start: (controller) => controller.enqueue(new TextEncoder().encode(text)),
          }),
          { status, headers: { 'content-type': 'application/json' } },
        )
      const ask = (response: Response) => {
        const ended = vi.fn()
        const request = { system: '', messages: [{ role: 'user' as const, text: 'Hi' }] }
        void complete(custom, request, { fetch: async () => response }).catch(ended)
        return ended
      }
      // a whole answer, not streamed: the connection was lost, the settings are right
      const answer = ask(begun('{"choices":[', 200))
      await vi.advanceTimersByTimeAsync(14 * 60_000)
      expect(answer).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(answer.mock.calls[0]?.[0]).toMatchObject({ problem: 'connection-lost' })
      // the status says enough: the rest of the error is not waited for that long
      const error = ask(begun('{"error":{"message":"Over', 503))
      await vi.advanceTimersByTimeAsync(10_000)
      expect(error.mock.calls[0]?.[0]).toMatchObject({ problem: 'server' })
    } finally {
      vi.useRealTimers()
    }
  })
  it('each problem has a localized text', async () => {
    expect(await providerProblemText('not-found')).toBe(en.problem_notFound)
    expect(await providerProblemText('unreachable', 'en', true)).toBe(en.problem_unreachableDesktop)
    expect(await providerProblemText('rate-limit', 'xx')).toBe(en.problem_rateLimit)
  })
  it('the offline refusals have their own problem text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')))
    expect(await testConnection(custom)).toEqual({ ok: false, problem: 'offline' })
    expect(await providerProblemText('offline', 'en', true)).toBe(en.problem_offline)
    expect(await acpProblemText('offline', 'en', true)).toBe(en.acpProblem_offline)
  })
})

describe('Test connection reports key, address and model problems in plain words', () => {
  it('lists a custom endpoint’s models and says whether the model reads pictures', async () => {
    // the list on GET; the tiny completion on POST shows the key itself works
    const fetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'POST'
          ? json({ choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] })
          : json({
              data: [
                { id: 'deepseek-flash', input_modalities: ['text', 'image'] },
                { id: 'deepseek-v4-pro', input_modalities: ['text'] },
              ],
            }),
      ),
    )
    vi.stubGlobal('fetch', fetch)
    expect(await testConnection(custom)).toEqual({
      ok: true,
      listed: true,
      pictures: true,
      models: ['deepseek-flash', 'deepseek-v4-pro'],
    })
    expect(fetch.mock.calls[0]![0]).toBe('https://api.deepseek.com/models')
    expect(fetch.mock.calls[0]![1].method).toBeUndefined()
    expect(await testConnection({ ...custom, model: 'deepseek-v4-pro' })).toMatchObject({
      pictures: false,
    })
    expect(await testConnection({ ...custom, model: 'deepseek-chat' })).toMatchObject({
      ok: true,
      listed: false,
    })
  })
  it('a model id that repeats the key is never offered as a suggestion', async () => {
    const fetch = vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'POST'
          ? json({ choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] })
          : json({ data: [{ id: 'deepseek-flash' }, { id: `echo-${custom.apiKey}` }] }),
      ),
    )
    vi.stubGlobal('fetch', fetch)
    expect(await testConnection(custom)).toMatchObject({ ok: true, models: ['deepseek-flash'] })
  })
  it('a public model list with a key the completion refuses does not pass', async () => {
    const fetch = vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'POST'
          ? new Response('', { status: 401 })
          : json({ data: [{ id: 'deepseek-flash' }] }),
      ),
    )
    vi.stubGlobal('fetch', fetch)
    expect(await testConnection(custom)).toEqual({ ok: false, problem: 'key' })
  })
  it('a /models answer that is not a model list is checked with one tiny completion', async () => {
    // an ordinary web page answering 200 is not a provider (Use these settings verifies it)
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('<!doctype html><title>Home</title>', { status: 200 }))
      .mockResolvedValueOnce(new Response('<!doctype html>', { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    expect(await testConnection({ ...custom, baseUrl: 'https://llm.example/v1' })).toMatchObject({
      ok: false,
    })
    expect(fetch).toHaveBeenCalledTimes(2)
    // a JSON status page is no model list either
    fetch.mockReset()
    fetch
      .mockResolvedValueOnce(json({ status: 'ok' }))
      .mockResolvedValueOnce(new Response('', { status: 404 }))
    expect(await testConnection({ ...custom, baseUrl: 'https://llm.example/v1' })).toMatchObject({
      ok: false,
    })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it.each([
    ['a list of entries with no model id', () => json({ data: [{ status: 'ok' }] })],
    ['a 404 that names the route', () => new Response('Cannot GET /v1/models', { status: 404 })],
    ['a 405', () => new Response('', { status: 405 })],
    ['a 403 for the model list only', () => new Response('', { status: 403 })],
    [
      'a model list the browser refused (no CORS headers)',
      () => Promise.reject(new TypeError('Failed to fetch')),
    ],
  ])('the completion decides after %s', async (_label, first) => {
    const fetch = vi
      .fn()
      .mockImplementationOnce(first)
      .mockResolvedValueOnce(
        json({ choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] }),
      )
    vi.stubGlobal('fetch', fetch)
    expect(await testConnection({ ...custom, baseUrl: 'https://llm.example/v1' })).toEqual({
      ok: true,
      listed: true,
    })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('a provider that never answers counts as not reached after a minute', async () => {
    const limit = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal)
    const fetcher = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init.signal!.addEventListener('abort', () => reject(init.signal!.reason)),
        ),
    )
    vi.stubGlobal('fetch', fetcher)
    const test = testConnection(custom, new AbortController().signal)
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled())
    expect(timeout).toHaveBeenCalledWith(60_000)
    limit.abort(new DOMException('', 'TimeoutError'))
    expect(await test).toEqual({ ok: false, problem: 'unreachable' })
    expect(fetcher).toHaveBeenCalledTimes(1)
    timeout.mockRestore()
  })
  it('falls back to one tiny completion where /models does not exist', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(
        json({ choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] }),
      )
    vi.stubGlobal('fetch', fetch)
    expect(await testConnection({ ...custom, baseUrl: 'https://llm.example/v1' })).toEqual({
      ok: true,
      listed: true,
    })
    expect(JSON.parse(fetch.mock.calls[1]![1].body as string).max_tokens).toBe(16)
  })
  it.each([
    [() => Promise.resolve(new Response('', { status: 401 })), 'key'],
    [() => Promise.resolve(new Response('', { status: 429 })), 'rate-limit'],
    [() => Promise.reject(new TypeError('Failed to fetch')), 'unreachable'],
  ] as const)('reports a failure as a problem (%#)', async (reply, problem) => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(reply))
    expect(await testConnection(custom)).toEqual({ ok: false, problem })
  })
  it('asks a fixed provider about the model itself', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('', { status: 404 }))
    vi.stubGlobal('fetch', fetch)
    expect(await testConnection({ ...custom, provider: 'openai', model: 'gpt-x' })).toEqual({
      ok: false,
      problem: 'model',
    })
    expect(fetch.mock.calls[0]![0]).toBe('https://api.openai.com/v1/models/gpt-x')
  })
  it.each([
    ['a 403 (a key without model read permission)', () => new Response('', { status: 403 })],
    ['an unreadable answer', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('a fixed provider’s completion decides after %s', async (_label, first) => {
    const fetch = vi
      .fn()
      .mockImplementationOnce(first)
      .mockResolvedValueOnce(
        json({ choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] }),
      )
    vi.stubGlobal('fetch', fetch)
    expect(await testConnection({ ...custom, provider: 'openai', model: 'gpt-x' })).toEqual({
      ok: true,
      listed: true,
    })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('a fixed provider’s answer is let go, so the desktop app closes its request', async () => {
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"id":"gpt-x"}'))
      },
      cancel() {
        cancelled = true
      },
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })))
    expect(await testConnection({ ...custom, provider: 'openai', model: 'gpt-x' })).toEqual({
      ok: true,
      listed: true,
    })
    expect(cancelled).toBe(true)
  })
  it('the dialog sends nothing until the button is clicked, then shows the result', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('', { status: 401 }))
    vi.stubGlobal('fetch', fetch)
    store.get.mockResolvedValue(null)
    const container = document.createElement('div')
    document.body.append(container)
    const panel = await mountAiPanel(container)
    const root = container.firstElementChild!.shadowRoot!
    const get = <T extends HTMLElement>(id: string) => root.getElementById(id) as T
    pickProvider(get('provider'), 'deepseek')
    get<HTMLInputElement>('model').value = 'deepseek-flash'
    get<HTMLInputElement>('key').value = 'k'
    expect(fetch).not.toHaveBeenCalled()
    get('test').click()
    await vi.waitFor(() => expect(get('settings-status').textContent).toBe(en.problem_key))
    // the model list refused, then the one tiny completion that decides
    expect(fetch).toHaveBeenCalledTimes(2)
    panel.dispose()
  })
  it('Test connection ticks the pictures box when the provider says the model reads pictures', async () => {
    const list = { data: [{ id: 'vision-x', input_modalities: ['text', 'image'] }] }
    const reply = { choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) =>
        Response.json(init?.method === 'POST' ? reply : list),
      ),
    )
    store.get.mockResolvedValue(null)
    const container = document.createElement('div')
    document.body.append(container)
    const panel = await mountAiPanel(container)
    const root = container.firstElementChild!.shadowRoot!
    const get = <T extends HTMLElement>(id: string) => root.getElementById(id) as T
    pickProvider(get('provider'), 'openrouter')
    get<HTMLInputElement>('model').value = 'vision-x'
    get<HTMLInputElement>('key').value = 'k'
    expect(get<HTMLInputElement>('pictures').checked).toBe(false)
    get('test').click()
    await vi.waitFor(() => expect(get<HTMLInputElement>('pictures').checked).toBe(true))
    panel.dispose()
  })
})

it('a long answer without visible text reports thinking and the tool being written', async () => {
  const events = [
    { choices: [{ index: 0, delta: { reasoning_content: 'a' } }] },
    { choices: [{ index: 0, delta: { reasoning_content: 'b' } }] },
    {
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [{ index: 0, id: 'c1', function: { name: 'write', arguments: '{"a"' } }],
          },
        },
      ],
    },
    {
      choices: [
        {
          index: 0,
          delta: { tool_calls: [{ index: 0, function: { arguments: ':1}' } }] },
          finish_reason: 'tool_calls',
        },
      ],
    },
  ]
  const sse = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n'
  const progress = vi.fn()
  await readProviderStream(
    custom,
    new Response(sse, { headers: { 'content-type': 'text/event-stream' } }),
    () => undefined,
    undefined,
    progress,
  )
  expect(progress.mock.calls.map((c) => c[0])).toEqual([
    { kind: 'thinking' },
    { kind: 'tool-input', toolName: 'write' },
  ])
})
