// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { buildRequest, complete, streamCompletion } from '../src/client'
import type { AiConfiguration, CompletionRequest, Message, ToolDefinition } from '../src/types'

vi.mock('@gladoffice/platform', () => ({ platform: { settings: { get: vi.fn(), set: vi.fn() } } }))

const config = (provider: AiConfiguration['provider']): AiConfiguration => ({
  provider,
  apiKey: 'private-test-value',
  model: 'model-test',
  remember: false,
  ...(provider === 'custom' ? { baseUrl: 'https://llm.example.com/v1' } : {}),
})
const tools: ToolDefinition[] = [
  { name: 'read_doc', description: 'Read', inputSchema: { type: 'object' } },
  { name: 'edit_doc', description: 'Edit', inputSchema: { type: 'object' } },
]
const firstTurn: Message[] = [{ role: 'user', text: 'Change it\n\nUntrusted document context: {}' }]
const secondTurn: Message[] = [
  ...firstTurn,
  { role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'edit_doc', input: { n: 1 } }] },
  { role: 'tool', results: [{ id: 't1', name: 'edit_doc', output: 'ok' }] },
]
const turn = (messages: Message[]): CompletionRequest => ({
  system: 'Editor rules.',
  messages,
  tools,
})
type Body = Record<string, unknown>
const body = (provider: AiConfiguration['provider'], messages: Message[]) =>
  buildRequest(config(provider), turn(messages), true).body as Body
const ephemeral = { type: 'ephemeral' }
/** The request without its moving breakpoint: the last message's cache_control. */
const withoutLastBreakpoint = (messages: Body[]) =>
  messages.map((m, i) =>
    i < messages.length - 1
      ? m
      : {
          ...m,
          content: (m.content as Body[]).map(({ cache_control: _, ...block }) => block),
        },
  )
const json = (value: unknown) => JSON.stringify(value)
const sse = (events: unknown[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })

describe('requests mark a stable prefix for caching', () => {
  it('marks the last tool, the system prompt and the last message for Anthropic', () => {
    const sent = body('anthropic', secondTurn)
    const sentTools = sent.tools as Body[]
    expect(sentTools.map((t) => t.name)).toEqual(['read_doc', 'edit_doc'])
    expect(sentTools[0]!.cache_control).toBeUndefined()
    expect(sentTools[1]!.cache_control).toEqual(ephemeral)
    expect(sent.system).toEqual([{ type: 'text', text: 'Editor rules.', cache_control: ephemeral }])
    const messages = sent.messages as Body[]
    const marked = messages.flatMap((m) =>
      (m.content as Body[]).filter((block) => block.cache_control),
    )
    expect(marked).toEqual([
      {
        type: 'tool_result',
        tool_use_id: 't1',
        content: 'ok',
        is_error: false,
        cache_control: ephemeral,
      },
    ])
    // at most four breakpoints in one request
    expect(json(sent).split('"cache_control"').length - 1).toBe(3)
  })

  it('marks the last block of a user turn with images', () => {
    const sent = body('anthropic', [
      { role: 'user', text: 'Look', images: [{ base64: 'AAAA', mime: 'image/png' }] },
    ])
    const content = (sent.messages as Body[])[0]!.content as Body[]
    expect(content[0]!.cache_control).toBeUndefined()
    expect(content[1]!.cache_control).toEqual(ephemeral)
  })

  it('sends no breakpoint on a message with no content blocks', () => {
    const sent = body('anthropic', [...firstTurn, { role: 'assistant', text: '' }])
    expect(((sent.messages as Body[])[1]!.content as Body[]).length).toBe(0)
  })

  it('two consecutive turns repeat the same prefix', () => {
    for (const provider of ['anthropic', 'openai', 'gemini', 'custom'] as const) {
      const first = body(provider, firstTurn)
      const second = body(provider, secondTurn)
      const { messages: m1, contents: c1, ...rest1 } = first
      const { messages: m2, contents: c2, ...rest2 } = second
      expect(json(rest2)).toBe(json(rest1))
      if (provider === 'gemini')
        expect(json((c2 as Body[]).slice(0, (c1 as Body[]).length))).toBe(json(c1))
      else if (provider === 'anthropic')
        expect(json(withoutLastBreakpoint((m2 as Body[]).slice(0, 1)))).toBe(
          json(withoutLastBreakpoint(m1 as Body[])),
        )
      else expect(json((m2 as Body[]).slice(0, (m1 as Body[]).length))).toBe(json(m1))
    }
  })

  it('keeps the tool order it was given', () => {
    const reversed = [...tools].reverse()
    const sent = buildRequest(config('openai'), { ...turn(firstTurn), tools: reversed })
      .body as Body
    expect((sent.tools as Body[]).map((t) => (t.function as Body).name)).toEqual([
      'edit_doc',
      'read_doc',
    ])
  })

  it('sends no caching field to providers that cache automatically', () => {
    for (const provider of ['openai', 'gemini', 'custom'] as const)
      expect(json(body(provider, secondTurn))).not.toContain('cache')
    // usage in a stream is opt-in at OpenAI; custom endpoints may reject the field
    expect(body('openai', firstTurn).stream_options).toEqual({ include_usage: true })
    expect(body('custom', firstTurn).stream_options).toBeUndefined()
    expect(buildRequest(config('openai'), turn(firstTurn)).body).not.toHaveProperty(
      'stream_options',
    )
  })

  it('reads cache hits from each provider', async () => {
    const fetchJson = (data: unknown) =>
      vi.fn(
        async () =>
          new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } }),
      )
    const anthropic = await complete(config('anthropic'), turn(firstTurn), {
      fetch: fetchJson({
        content: [{ type: 'text', text: 'Hi' }],
        stop_reason: 'end_turn',
        usage: {
          input_tokens: 10,
          output_tokens: 5,
          cache_read_input_tokens: 2000,
          cache_creation_input_tokens: 300,
        },
      }),
    })
    expect(anthropic.usage).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      cacheReadTokens: 2000,
      cacheWriteTokens: 300,
    })
    const openai = await complete(config('openai'), turn(firstTurn), {
      fetch: fetchJson({
        choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }],
        usage: {
          prompt_tokens: 2400,
          completion_tokens: 7,
          prompt_tokens_details: { cached_tokens: 2048 },
        },
      }),
    })
    expect(openai.usage).toEqual({ inputTokens: 2400, outputTokens: 7, cacheReadTokens: 2048 })
    const gemini = await complete(config('gemini'), turn(firstTurn), {
      fetch: fetchJson({
        candidates: [{ content: { parts: [{ text: 'Hi' }] }, finishReason: 'STOP' }],
        usageMetadata: {
          promptTokenCount: 3000,
          candidatesTokenCount: 4,
          cachedContentTokenCount: 2500,
        },
      }),
    })
    expect(gemini.usage).toEqual({ inputTokens: 3000, outputTokens: 4, cacheReadTokens: 2500 })
    const plain = await complete(config('openai'), turn(firstTurn), {
      fetch: fetchJson({ choices: [{ message: { content: 'Hi' }, finish_reason: 'stop' }] }),
    })
    expect(plain.usage).toBeUndefined()
  })

  it('reads cache hits from streams', async () => {
    const onDelta = () => undefined
    const anthropic = await streamCompletion(config('anthropic'), turn(firstTurn), {
      onDelta,
      fetch: vi.fn(async () =>
        sse([
          {
            type: 'message_start',
            message: {
              usage: {
                input_tokens: 12,
                cache_read_input_tokens: 4000,
                cache_creation_input_tokens: 0,
                output_tokens: 1,
              },
            },
          },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hi' } },
          { type: 'content_block_stop', index: 0 },
          {
            type: 'message_delta',
            delta: { stop_reason: 'end_turn' },
            usage: { output_tokens: 9 },
          },
          { type: 'message_stop' },
        ]),
      ),
    })
    expect(anthropic.usage).toEqual({
      inputTokens: 12,
      outputTokens: 9,
      cacheReadTokens: 4000,
      cacheWriteTokens: 0,
    })
    const openai = await streamCompletion(config('openai'), turn(firstTurn), {
      onDelta,
      fetch: vi.fn(
        async () =>
          new Response(
            [
              { choices: [{ index: 0, delta: { content: 'Hi' } }] },
              { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
              {
                choices: [],
                usage: {
                  prompt_tokens: 2100,
                  completion_tokens: 2,
                  prompt_tokens_details: { cached_tokens: 1920 },
                },
              },
            ]
              .map((e) => `data: ${JSON.stringify(e)}\n\n`)
              .join('') + 'data: [DONE]\n\n',
            { headers: { 'content-type': 'text/event-stream' } },
          ),
      ),
    })
    expect(openai.usage).toEqual({ inputTokens: 2100, outputTokens: 2, cacheReadTokens: 1920 })
    const gemini = await streamCompletion(config('gemini'), turn(firstTurn), {
      onDelta,
      fetch: vi.fn(async () =>
        sse([
          { candidates: [{ content: { parts: [{ text: 'Hi' }] } }] },
          {
            candidates: [{ content: { parts: [] }, finishReason: 'STOP' }],
            usageMetadata: {
              promptTokenCount: 5000,
              candidatesTokenCount: 3,
              cachedContentTokenCount: 4096,
            },
          },
        ]),
      ),
    })
    expect(gemini.usage).toEqual({ inputTokens: 5000, outputTokens: 3, cacheReadTokens: 4096 })
  })
})
