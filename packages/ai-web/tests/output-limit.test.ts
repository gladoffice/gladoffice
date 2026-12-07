// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildRequest, complete, streamCompletion } from '../src/client'
import { createAgentTransport } from '../src/agent-transport'
import { forgetConfiguration, getAgentAccess, setConfiguration } from '../src/settings'
import type { AiConfiguration, Provider } from '../src/types'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const config: AiConfiguration = {
  provider: 'custom',
  apiKey: 'PRIVATE_KEY_SENTINEL',
  model: 'reasoner',
  baseUrl: 'https://llm.example/v1',
  remember: false,
  verified: true,
}
const request = {
  system: 'trusted',
  messages: [{ role: 'user' as const, text: 'question' }],
  tools: [],
}
const event = (data: unknown) =>
  `data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`
const sse = (text: string) =>
  new Response(text, { headers: { 'content-type': 'text/event-stream' } })
afterEach(async () => {
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
})

describe('output limit', () => {
  it('requests leave room for long answers and reasoning', () => {
    const limit = (provider: Provider, maxTokens?: number) => {
      const body = buildRequest(
        { ...config, provider },
        { ...request, ...(maxTokens ? { maxTokens } : {}) },
      ).body as Record<string, unknown>
      return (
        body.max_tokens ??
        body.max_completion_tokens ??
        (body.generationConfig as Record<string, unknown> | undefined)?.maxOutputTokens
      )
    }
    expect(limit('anthropic')).toBe(32000)
    expect(limit('custom')).toBe(32000)
    // OpenAI and Gemini apply the model's own maximum when no limit is sent
    expect(limit('openai')).toBeUndefined()
    expect(limit('gemini')).toBeUndefined()
    for (const provider of ['anthropic', 'custom', 'openai', 'gemini'] as const) {
      expect(limit(provider, 300)).toBe(300)
      expect(limit(provider, 1_000_000)).toBe(65536)
    }
  })

  it('a DeepSeek endpoint gets its full output limit', () => {
    const deepseek = { ...config, baseUrl: 'https://api.deepseek.com', model: 'deepseek-v4-pro' }
    const limit = (maxTokens?: number) =>
      (
        buildRequest(deepseek, { ...request, ...(maxTokens ? { maxTokens } : {}) }).body as {
          max_tokens?: number
        }
      ).max_tokens
    expect(limit()).toBe(393216)
    expect(limit(300)).toBe(300)
    expect(limit(1_000_000)).toBe(393216)
  })

  const openAiCut =
    event({
      choices: [
        {
          index: 0,
          delta: {
            tool_calls: [
              { index: 0, id: 'a', function: { name: 'write', arguments: '{"text":"done"}' } },
              { index: 1, id: 'b', function: { name: 'write', arguments: '{"text":"Lorem ip' } },
            ],
          },
        },
      ],
    }) +
    event({ choices: [{ index: 0, delta: {}, finish_reason: 'length' }] }) +
    event('[DONE]')
  const anthropicCut =
    event({ type: 'message_start', message: {} }) +
    event({
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 'a', name: 'write', input: {} },
    }) +
    event({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: '{"text":"Lorem ip' },
    }) +
    event({ type: 'content_block_stop', index: 0 }) +
    event({ type: 'message_delta', delta: { stop_reason: 'max_tokens' } }) +
    event({ type: 'message_stop' })

  it.each([
    ['custom', openAiCut, ['a', 'b']],
    ['anthropic', anthropicCut, ['a']],
  ] as const)(
    'a tool call cut off by the output limit goes back to the model to split: %s',
    async (provider, body, ids) => {
      const completion = await streamCompletion({ ...config, provider }, request, {
        fetch: vi.fn().mockResolvedValue(sse(body)),
        onDelta: vi.fn(),
      })
      expect(completion.stopReason).toBe('max_tokens')
      // every call of a cut-off turn is released unrunnable, with no partial arguments
      expect(completion.toolCalls).toEqual(
        ids.map((id) => ({ id, name: 'write', input: {}, truncated: true })),
      )
    },
  )

  it('a tool call cut off by the output limit goes back to the model to split: buffered', async () => {
    const data = {
      choices: [
        {
          message: {
            tool_calls: [{ id: 'a', function: { name: 'write', arguments: '{"text":"Lor' } }],
          },
          finish_reason: 'length',
        },
      ],
    }
    const completion = await complete(config, request, {
      fetch: vi.fn().mockResolvedValue(new Response(JSON.stringify(data))),
    })
    expect(completion.toolCalls).toEqual([{ id: 'a', name: 'write', input: {}, truncated: true }])
  })

  it('a tool call cut off by the output limit reaches the agent loop, not as an error', async () => {
    await setConfiguration(config)
    const cb = {
      onDelta: vi.fn(),
      onToolCall: vi.fn(),
      onStopReason: vi.fn(),
      onError: vi.fn(),
      onDone: vi.fn(),
      onPhase: vi.fn(),
    }
    createAgentTransport({
      accessGeneration: getAgentAccess().generation,
      fetch: vi.fn().mockResolvedValue(sse(openAiCut)),
    }).stream(request, cb)
    await vi.waitFor(() => expect(cb.onDone).toHaveBeenCalledOnce())
    expect(cb.onError).not.toHaveBeenCalled()
    expect(cb.onToolCall).toHaveBeenCalledTimes(2)
    expect(cb.onToolCall.mock.calls.every(([call]) => call.truncated === true)).toBe(true)
    expect(cb.onStopReason).toHaveBeenCalledWith('max_tokens')
  })
})
