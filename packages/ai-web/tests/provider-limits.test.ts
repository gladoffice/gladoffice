// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createAgentTransport,
  providerFailureProblem,
  providerWaitOf,
} from '../src/agent-transport'
import { complete } from '../src/client'
import { classifyStatus, outputLimitIn, waitSeconds } from '../src/provider-problems'
import { readProviderStream } from '../src/provider-stream'
import { forgetConfiguration, getAgentAccess, setConfiguration } from '../src/settings'
import type { AiConfiguration } from '../src/types'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))

const custom: AiConfiguration = {
  provider: 'custom',
  apiKey: 'PRIVATE_KEY_SENTINEL',
  model: 'local-model',
  baseUrl: 'https://models.example/v1',
  verified: true,
  remember: false,
}
const answer = () =>
  Response.json({ choices: [{ message: { content: 'Done' }, finish_reason: 'stop' }] })
const refusal = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json({ error: { message } }, { status, headers })
const request = { system: 's', messages: [{ role: 'user' as const, text: 'Hi' }] }

describe('a rate limit says how long to wait', () => {
  it.each([
    [{ 'retry-after': '20' }, '', 20],
    [{ 'retry-after-ms': '1500' }, '', 2],
    [{ 'retry-after': 'Thu, 31 Dec 2026 10:00:30 GMT' }, '', 30],
    [{}, 'Rate limit reached. Please try again in 6.5s.', 7],
    [{}, 'Please try again in 1m2.5s.', 63],
    [{}, 'Please try again in 1h2m3s.', 3723],
    [{}, 'Please try again in 350ms.', 1],
    [{}, '{"@type":"google.rpc.RetryInfo","retryDelay": "34s"}', 34],
    [{}, 'Slow down', undefined],
    [{ 'retry-after': 'soon' }, '', undefined],
  ] as const)('%j %s → %s s', (headers, body, seconds) => {
    const now = Date.parse('2026-12-31T10:00:00Z')
    expect(waitSeconds(new Headers(headers), body, now)).toBe(seconds)
  })
  it('an empty account is told apart from a limit that passes', () => {
    expect(classifyStatus(402, '')).toBe('quota')
    expect(classifyStatus(429, '{"code":"insufficient_quota"}', true)).toBe('quota')
    // Gemini words every limit as a quota, and says when it passes
    expect(classifyStatus(429, 'You exceeded your current quota. {"retryDelay": "34s"}')).toBe(
      'rate-limit',
    )
  })
  it.each([
    // Qwen words its limit a minute as a quota, and names no time
    [429, 'insufficient_quota: Allocated quota exceeded', false, 'rate-limit'],
    [429, 'insufficient_quota: You exceeded your current quota', false, 'rate-limit'],
    [400, '{"code":"Arrearage","message":"Access denied"}', false, 'quota'],
    [400, 'Range of input length should be [1, 129024]', false, 'too-large'],
    [429, '{"error_code":"enforced_spend_limit_reached"}', true, 'quota'],
    [400, 'You have reached your specified API usage limits.', true, 'quota'],
    [429, '{"code":"credit_balance_exhausted"}', true, 'quota'],
    [429, '{"code":"project_spend_limit_exceeded"}', true, 'quota'],
    // a day's quota names a delay of a second
    [
      429,
      'You exceeded your current quota "GenerateRequestsPerDayPerProject" "retryDelay":"1s"',
      true,
      'quota',
    ],
    [400, 'image exceeds 5 MB maximum: 6000000 bytes > 5242880 bytes', true, 'file-too-large'],
  ] as const)('HTTP %i %s → %s, %s', (status, body, fixed, problem) => {
    expect(classifyStatus(status, body, fixed)).toBe(problem)
  })
  it('a 402 that names a time is a wait', () => {
    expect(classifyStatus(402, '', false, new Headers({ 'retry-after': '5' }))).toBe('rate-limit')
  })
  it('a request over the tokens a minute allows is too large, not to be waited for', () => {
    expect(classifyStatus(429, 'Request too large for m on tokens per min (TPM)')).toBe('too-large')
  })
})

describe('an answer that fills the context is cut off, not finished', () => {
  const anthropic: AiConfiguration = {
    provider: 'anthropic',
    apiKey: 'PRIVATE_KEY_SENTINEL',
    model: 'claude',
    remember: false,
  }
  const reason = 'model_context_window_exceeded'
  it('in a whole answer', async () => {
    const fetch = vi.fn().mockResolvedValue(
      Response.json({
        content: [{ type: 'tool_use', id: 't', name: 'write', input: {} }],
        stop_reason: reason,
      }),
    )
    expect(await complete(anthropic, request, { fetch })).toMatchObject({
      stopReason: 'max_tokens',
      toolCalls: [{ id: 't', truncated: true }],
    })
  })
  it('in a stream', async () => {
    const events = [
      { type: 'message_start', message: {} },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Half' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: reason } },
      { type: 'message_stop' },
    ]
    const body = events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')
    const completion = await readProviderStream(anthropic, new Response(body), () => undefined)
    expect(completion).toMatchObject({ text: 'Half', stopReason: 'max_tokens' })
  })
})

describe('the dock waits for a short rate limit', () => {
  beforeEach(async () => {
    await setConfiguration(custom)
    vi.useFakeTimers()
  })
  afterEach(async () => {
    vi.useRealTimers()
    await forgetConfiguration()
  })
  const run = (fetch: typeof globalThis.fetch) => {
    const cb = {
      onDelta: vi.fn(),
      onToolCall: vi.fn(),
      onPhase: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    }
    const transport = createAgentTransport({
      accessGeneration: getAgentAccess().generation,
      fetch,
    })
    return { cb, handle: transport.stream({ ...request, tools: [] }, cb) }
  }
  it('sends the request again after the time the provider named', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(refusal(429, 'slow down', { 'retry-after': '20' }))
      .mockResolvedValueOnce(answer())
    const { cb } = run(fetch)
    await vi.advanceTimersByTimeAsync(19_000)
    expect(fetch).toHaveBeenCalledOnce()
    expect(cb.onPhase).toHaveBeenLastCalledWith({ kind: 'waiting', seconds: 20 })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(cb.onDelta).toHaveBeenCalledWith('Done')
    expect(cb.onError).not.toHaveBeenCalled()
  })
  it('Stop during the wait sends nothing more', async () => {
    const fetch = vi.fn().mockResolvedValue(refusal(429, 'slow', { 'retry-after': '20' }))
    const { cb, handle } = run(fetch)
    await vi.advanceTimersByTimeAsync(5_000)
    handle.cancel()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetch).toHaveBeenCalledOnce()
    expect(cb.onDone).toHaveBeenCalledOnce()
    expect(cb.onError).not.toHaveBeenCalled()
  })
  it('a long wait ends the run and names the time; so does a limit that never passes', async () => {
    const long = vi.fn().mockResolvedValue(refusal(429, 'slow', { 'retry-after': '340' }))
    const first = run(long)
    await vi.advanceTimersByTimeAsync(0)
    expect(long).toHaveBeenCalledOnce()
    const message = first.cb.onError.mock.calls[0]![0] as string
    expect(providerFailureProblem(message)).toBe('rate-limit')
    expect(providerWaitOf(message)).toBe(340)
    const never = vi
      .fn()
      .mockImplementation(async () => refusal(429, 'slow', { 'retry-after': '1' }))
    const second = run(never)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(never).toHaveBeenCalledTimes(4)
    expect(second.cb.onError).toHaveBeenCalledOnce()
  })
  it('a limit without a time is not waited for', async () => {
    const fetch = vi.fn().mockImplementation(async () => refusal(429, 'slow down'))
    const { cb } = run(fetch)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetch).toHaveBeenCalledOnce()
    expect(providerWaitOf(cb.onError.mock.calls[0]![0])).toBeUndefined()
  })
})

describe('a model with a smaller output limit answers within it', () => {
  it.each([
    ['max_tokens: 32000 > 8192, which is the maximum allowed number of output tokens', 8192],
    ['max_tokens is too large: 32000. This model supports at most 16384 completion tokens', 16384],
    ['the valid range of max_tokens is [1, 8192]', 8192],
    ['`max_tokens` must be less than or equal to `8192`', 8192],
    // a context of 16,384 with 1,000 tokens asked leaves the rest for the answer
    [
      "This model's maximum context length is 16384 tokens. However, you requested 33000 tokens (1000 in the messages, 32000 in the completion).",
      15256,
    ],
    // no room for an answer: the conversation is what is too large
    [
      "This model's maximum context length is 16384 tokens. However, you requested 48000 tokens (16000 in the messages, 32000 in the completion).",
      undefined,
    ],
    [
      "This model's maximum context length is 16384 tokens and your request has 1000 input tokens (32000 > 16384 - 1000).",
      15256,
    ],
    ['max_tokens=32000 cannot be greater than max_model_len=max_total_tokens=16384.', 16384],
    ['prompt is too long: 210000 tokens > 200000 maximum', undefined],
  ] as const)('%s → %s', (body, limit) => {
    expect(outputLimitIn(body, 32000)).toBe(limit)
  })
  it('a context named as the limit is asked for less what the request takes', async () => {
    const sent: number[] = []
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { max_tokens } = JSON.parse(String(init!.body)) as { max_tokens: number }
      sent.push(max_tokens)
      if (max_tokens > 16384)
        return refusal(400, 'max_tokens=32000 cannot be greater than max_model_len=16384.')
      return max_tokens > 15384
        ? refusal(
            400,
            'maximum context length is 16384 tokens and your request has 1000 input tokens',
          )
        : answer()
    }) as unknown as typeof globalThis.fetch
    await complete({ ...custom, model: 'vllm' }, request, { fetch })
    expect(sent).toEqual([32000, 16384, 15256])
  })
  it('asks again with the limit the provider named, and at once the next time', async () => {
    const sent: number[] = []
    const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const { max_tokens } = JSON.parse(String(init!.body)) as { max_tokens: number }
      sent.push(max_tokens)
      return max_tokens > 8192
        ? refusal(400, 'the valid range of max_tokens is [1, 8192]')
        : answer()
    }) as unknown as typeof globalThis.fetch
    expect((await complete(custom, request, { fetch })).text).toBe('Done')
    await complete(custom, request, { fetch })
    expect(sent).toEqual([32000, 8192, 8192])
  })
})
