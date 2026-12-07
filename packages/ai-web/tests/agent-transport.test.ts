// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createAgentTransport,
  providerFailureKind,
  providerFailureProblem,
} from '../src/agent-transport'
import { PROBLEM_KIND, PROVIDER_PROBLEMS } from '../src/provider-problems'
import { forgetConfiguration, getAgentAccess, setConfiguration } from '../src/settings'
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const config = {
  provider: 'openai' as const,
  apiKey: 'PRIVATE_KEY_SENTINEL',
  model: 'test',
  remember: false,
  verified: true,
}
const request = {
  system: 'trusted',
  messages: [
    { role: 'user' as const, text: 'question', images: [{ mime: 'image/png', base64: 'AA==' }] },
  ],
  tools: [{ name: 'read', description: 'read', inputSchema: { type: 'object' } }],
}
const response = (text = 'Hello') =>
  new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: text,
            tool_calls: [{ id: 'provider-id', function: { name: 'read', arguments: '{}' } }],
          },
          finish_reason: 'tool_calls',
        },
      ],
    }),
  )
const callbacks = () => ({
  onDelta: vi.fn(),
  onToolCall: vi.fn(),
  onStopReason: vi.fn(),
  onPhase: vi.fn(),
  onError: vi.fn(),
  onDone: vi.fn(),
})
afterEach(async () => {
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
})
describe('shared loop provider transport', () => {
  it('adapts configured completion and image attachments without extra requests', async () => {
    await setConfiguration(config)
    const fetch = vi.fn().mockResolvedValue(response())
    const cb = callbacks()
    createAgentTransport({ accessGeneration: getAgentAccess().generation, fetch }).stream(
      request,
      cb,
    )
    await vi.waitFor(() => expect(cb.onDone).toHaveBeenCalledOnce())
    expect(fetch).toHaveBeenCalledOnce()
    expect(cb.onDelta).toHaveBeenCalledWith('Hello')
    expect(cb.onToolCall).toHaveBeenCalledWith({ id: 'provider-id', name: 'read', input: {} })
    expect(cb.onStopReason).toHaveBeenCalledWith('tool_calls')
    const init = fetch.mock.calls[0]![1]
    expect(JSON.parse(init.body).messages[1].content[1].image_url.url).toBe(
      'data:image/png;base64,AA==',
    )
    expect(JSON.stringify(cb.onDelta.mock.calls)).not.toContain(config.apiKey)
    expect(cb.onError).not.toHaveBeenCalled()
  })
  it('does not fetch with unavailable or stale access', async () => {
    await forgetConfiguration()
    const unavailable = callbacks()
    const fetch = vi.fn()
    createAgentTransport({ accessGeneration: getAgentAccess().generation, fetch }).stream(
      request,
      unavailable,
    )
    await vi.waitFor(() => expect(unavailable.onDone).toHaveBeenCalledOnce())
    await setConfiguration(config)
    const stale = callbacks()
    createAgentTransport({ accessGeneration: getAgentAccess().generation - 1, fetch }).stream(
      request,
      stale,
    )
    await vi.waitFor(() => expect(stale.onDone).toHaveBeenCalledOnce())
    expect(fetch).not.toHaveBeenCalled()
    expect(unavailable.onError).toHaveBeenCalledOnce()
    expect(stale.onError).toHaveBeenCalledOnce()
  })
  it('cancel completes once immediately and ignores a late successful provider response', async () => {
    await setConfiguration(config)
    let resolve!: (response: Response) => void
    const fetch = vi.fn().mockReturnValue(
      new Promise<Response>((done) => {
        resolve = done
      }),
    )
    const cb = callbacks()
    const handle = createAgentTransport({
      accessGeneration: getAgentAccess().generation,
      fetch,
    }).stream(request, cb)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    handle.cancel()
    handle.cancel()
    expect(cb.onDone).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0]![1].signal.aborted).toBe(true)
    resolve(response())
    await new Promise((done) => setTimeout(done, 0))
    expect(cb.onDelta).not.toHaveBeenCalled()
    expect(cb.onToolCall).not.toHaveBeenCalled()
    expect(cb.onError).not.toHaveBeenCalled()
    expect(cb.onDone).toHaveBeenCalledOnce()
  })
  it('provider replacement aborts before the settings write finishes', async () => {
    await setConfiguration(config)
    const fetch = vi.fn().mockReturnValue(new Promise(() => undefined))
    const cb = callbacks()
    createAgentTransport({ accessGeneration: getAgentAccess().generation, fetch }).stream(
      request,
      cb,
    )
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    let release!: () => void
    store.set.mockReturnValueOnce(
      new Promise<void>((done) => {
        release = done
      }),
    )
    const saving = setConfiguration({ ...config, remember: true })
    expect(cb.onDone).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0]![1].signal.aborted).toBe(true)
    release()
    await saving
  })
  it('never reflects thrown provider error data or an echoed key in completion content', async () => {
    await setConfiguration(config)
    for (const fetch of [
      vi.fn().mockRejectedValue(new Error(config.apiKey)),
      vi.fn().mockResolvedValue(response(config.apiKey)),
    ]) {
      const cb = callbacks()
      createAgentTransport({ accessGeneration: getAgentAccess().generation, fetch }).stream(
        request,
        cb,
      )
      await vi.waitFor(() => expect(cb.onDone).toHaveBeenCalledOnce())
      expect(cb.onError).toHaveBeenCalledOnce()
      expect(JSON.stringify(cb.onError.mock.calls)).not.toContain(config.apiKey)
      expect(cb.onDelta).not.toHaveBeenCalled()
      expect(cb.onToolCall).not.toHaveBeenCalled()
    }
  })
  it.each([
    ['key', () => new Response('{"error":"bad key PRIVATE_KEY_SENTINEL"}', { status: 401 })],
    ['key', () => new Response('denied', { status: 403 })],
    ['rate-limit', () => new Response('slow down', { status: 429 })],
    ['model', () => new Response('<html>model not found</html>', { status: 404 })],
    ['invalid-response', () => new Response('not json', { status: 200 })],
    ['unreachable', () => Promise.reject(new TypeError('Failed to fetch PRIVATE_KEY_SENTINEL'))],
  ] as const)(
    'provider failures reach the panel as their kind, never as provider text: %s',
    async (problem, reply) => {
      await setConfiguration(config)
      const cb = callbacks()
      createAgentTransport({
        accessGeneration: getAgentAccess().generation,
        fetch: vi.fn().mockImplementation(reply),
      }).stream(request, cb)
      await vi.waitFor(() => expect(cb.onDone).toHaveBeenCalledOnce())
      expect(cb.onError).toHaveBeenCalledExactlyOnceWith(PROVIDER_PROBLEMS[problem])
      expect(providerFailureProblem(cb.onError.mock.calls[0]![0])).toBe(problem)
      expect(providerFailureKind(cb.onError.mock.calls[0]![0])).toBe(PROBLEM_KIND[problem])
      expect(JSON.stringify(cb.onError.mock.calls)).not.toMatch(
        /PRIVATE_KEY|model not found|denied/,
      )
    },
  )
  it('consumer callback exceptions keep the generic transport message', async () => {
    await setConfiguration(config)
    const event = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
    const streamed = () =>
      new Response(
        event({ choices: [{ index: 0, delta: { content: 'Hi' } }] }) +
          event({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
          'data: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      )
    for (const [fetch, failing] of [
      [vi.fn().mockImplementation(async () => streamed()), 'onDelta'],
      [vi.fn().mockImplementation(async () => response()), 'onDelta'],
      [vi.fn().mockImplementation(async () => response()), 'onToolCall'],
    ] as const) {
      const cb = callbacks()
      cb[failing].mockImplementation(() => {
        throw new Error(`consumer failure ${config.apiKey}`)
      })
      createAgentTransport({ accessGeneration: getAgentAccess().generation, fetch }).stream(
        request,
        cb,
      )
      await vi.waitFor(() => expect(cb.onDone).toHaveBeenCalledOnce())
      expect(cb.onError).toHaveBeenCalledOnce()
      expect(providerFailureKind(cb.onError.mock.calls[0]![0])).toBeNull()
      expect(JSON.stringify(cb.onError.mock.calls)).not.toContain(config.apiKey)
    }
  })
})

describe("the dock tells the transport its editor's domain", () => {
  const deepseek = {
    provider: 'custom' as const,
    apiKey: 'PRIVATE_KEY_SENTINEL',
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com',
    remember: false,
    verified: true,
  }
  it.each([
    ['sheets', 'enabled'],
    ['artboard', 'disabled'],
    [undefined, 'disabled'],
  ] as const)('%s asks DeepSeek for thinking %s under Auto', async (domain, type) => {
    await setConfiguration(deepseek)
    const fetch = vi.fn().mockResolvedValue(response())
    const cb = callbacks()
    createAgentTransport({
      accessGeneration: getAgentAccess().generation,
      fetch,
      ...(domain ? { domain } : {}),
    }).stream(request, cb)
    await vi.waitFor(() => expect(cb.onDone).toHaveBeenCalledOnce())
    expect(JSON.parse(fetch.mock.calls[0]![1].body).thinking).toEqual({ type })
  })
})
