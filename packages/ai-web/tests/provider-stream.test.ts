// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildRequest, complete, streamCompletion } from '../src/client'
import { createAgentTransport } from '../src/agent-transport'
import {
  forgetConfiguration,
  getAgentAccess,
  KEY_HELD_BY_SHELL,
  setConfiguration,
} from '../src/settings'
import type { AiConfiguration } from '../src/types'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const config: AiConfiguration = {
  provider: 'openai',
  apiKey: 'PRIVATE_KEY_SENTINEL',
  model: 'test',
  remember: false,
  verified: true,
}
const request = {
  system: 'trusted',
  messages: [{ role: 'user' as const, text: 'question' }],
  tools: [],
}
const encode = new TextEncoder()
const event = (data: unknown, name?: string) =>
  `${name ? `event: ${name}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`
const delta = (content: string) => event({ choices: [{ index: 0, delta: { content } }] })
const stopped = (reason = 'stop') =>
  event({ choices: [{ index: 0, delta: {}, finish_reason: reason }] })
const tool = (index: number, id: string | undefined, name: string | undefined, args: string) =>
  event({
    choices: [
      { index: 0, delta: { tool_calls: [{ index, id, function: { name, arguments: args } }] } },
    ],
  })
function source(contentType = 'text/event-stream; charset=utf-8') {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const cancel = vi.fn()
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c
    },
    cancel,
  })
  return {
    response: new Response(body, {
      headers: { 'content-type': contentType },
    }),
    write(text: string) {
      controller.enqueue(encode.encode(text))
    },
    bytes(bytes: Uint8Array) {
      controller.enqueue(bytes)
    },
    close() {
      controller.close()
    },
    error(error: Error) {
      controller.error(error)
    },
    cancel,
  }
}
function callbacks() {
  return {
    onDelta: vi.fn(),
    onToolCall: vi.fn(),
    onStopReason: vi.fn(),
    onError: vi.fn(),
    onDone: vi.fn(),
    onPhase: vi.fn(),
  }
}
async function transport(input = config) {
  await setConfiguration(input)
  const body = source()
  const fetch = vi.fn().mockResolvedValue(body.response)
  const cb = callbacks()
  const handle = createAgentTransport({
    accessGeneration: getAgentAccess().generation,
    fetch,
  }).stream(request, cb)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  return { ...body, cb, handle, fetch }
}
afterEach(async () => {
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
})

describe('incremental direct-provider streaming', () => {
  it('shared transport publishes text before the provider closes the body', async () => {
    const s = await transport()
    expect(JSON.parse(s.fetch.mock.calls[0]![1].body).stream).toBe(true)
    s.write(delta('Hello'))
    await vi.waitFor(() => expect(s.cb.onDelta).toHaveBeenCalledWith('Hello'))
    expect(s.cb.onDone).not.toHaveBeenCalled()
    s.write(delta(' world') + stopped() + event('[DONE]'))
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onDelta.mock.calls.flat().join('')).toBe('Hello world')
    expect(s.cb.onStopReason).toHaveBeenCalledWith('stop')
    expect(s.cancel).toHaveBeenCalledOnce()
    expect(s.response.body?.locked).toBe(false)
  })

  it('SSE framing preserves split Unicode, CRLF, comments and multiline events', async () => {
    const s = source()
    const onDelta = vi.fn()
    const result = streamCompletion(config, request, {
      fetch: vi.fn().mockResolvedValue(s.response),
      onDelta,
    })
    const wire =
      ': keepalive\r\n\r\nevent: ignored-name\r\ndata: {"choices":\r\ndata: [{"index":0,"delta":{"content":"Hello 🌍"}}]}\r\n\r\n' +
      stopped() +
      event('[DONE]')
    for (const byte of encode.encode(wire)) s.bytes(Uint8Array.of(byte))
    expect((await result).text).toBe('Hello 🌍')
    expect(onDelta.mock.calls.flat().join('')).toBe('Hello 🌍')
  })

  it('parallel tool fragments remain atomic until successful terminal validation', async () => {
    const s = await transport({
      ...config,
      provider: 'custom',
      baseUrl: 'http://localhost:11434/v1',
    })
    s.write(
      tool(0, 'call-a', 'read', '{"value":') +
        tool(1, 'call-b', 'edit', '{"text":"') +
        tool(0, undefined, undefined, '1}') +
        tool(1, undefined, undefined, 'ok"}') +
        stopped('tool_calls'),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.cb.onToolCall).not.toHaveBeenCalled()
    s.write(event('[DONE]'))
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onToolCall.mock.calls).toEqual([
      [{ id: 'call-a', name: 'read', input: { value: 1 } }],
      [{ id: 'call-b', name: 'edit', input: { text: 'ok' } }],
    ])
    expect(s.fetch.mock.calls[0]![0]).toBe('http://localhost:11434/v1/chat/completions')
  })

  it('Anthropic text and tool blocks preserve streaming lifecycle and stop reasons', async () => {
    const s = await transport({ ...config, provider: 'anthropic' })
    expect(JSON.parse(s.fetch.mock.calls[0]![1].body).stream).toBe(true)
    s.write(
      event({ type: 'message_start', message: { role: 'assistant' } }) + event({ type: 'ping' }),
    )
    s.write(
      event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'Hi' } }),
    )
    s.write(
      event({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: ' there' },
      }),
    )
    await vi.waitFor(() => expect(s.cb.onDelta.mock.calls.flat().join('')).toBe('Hi there'))
    s.write(event({ type: 'content_block_stop', index: 0 }))
    s.write(
      event({
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'tool_use', id: 'call', name: 'read', input: {} },
      }),
    )
    s.write(
      event({
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'input_json_delta', partial_json: '{"value":' },
      }),
    )
    s.write(
      event({
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'input_json_delta', partial_json: '2}' },
      }),
    )
    s.write(
      event({ type: 'content_block_stop', index: 1 }) +
        event({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }),
    )
    expect(s.cb.onToolCall).not.toHaveBeenCalled()
    s.write(event({ type: 'message_stop' }))
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onToolCall).toHaveBeenCalledWith({ id: 'call', name: 'read', input: { value: 2 } })
    expect(s.cb.onStopReason).toHaveBeenCalledWith('tool_use')
  })

  it('Gemini streaming preserves function signatures and excludes private thoughts', async () => {
    const s = await transport({ ...config, provider: 'gemini', model: 'models/test?model=1' })
    const url = new URL(s.fetch.mock.calls[0]![0])
    expect(url.pathname).toContain('test%3Fmodel%3D1:streamGenerateContent')
    expect(url.search).toBe('?alt=sse')
    // the request carries the held key's placeholder: keyedFetch puts the key in at sending
    expect(s.fetch.mock.calls[0]![1].headers['x-goog-api-key']).toBe(KEY_HELD_BY_SHELL)
    s.write(
      event({
        candidates: [
          { index: 0, content: { parts: [{ thought: true, text: 'private' }, { text: 'Hello' }] } },
        ],
      }),
    )
    await vi.waitFor(() => expect(s.cb.onDelta).toHaveBeenCalledWith('Hello'))
    s.write(
      event({
        candidates: [
          {
            index: 0,
            content: {
              parts: [
                {
                  functionCall: { id: 'gemini-call', name: 'edit', args: { n: 3 } },
                  thoughtSignature: 'opaque-signature',
                },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      }),
    )
    s.close()
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onDelta.mock.calls).toEqual([['Hello']])
    expect(s.cb.onToolCall).toHaveBeenCalledWith({
      id: 'gemini-call',
      name: 'edit',
      input: { n: 3 },
      signature: 'opaque-signature',
    })
    expect(s.cb.onStopReason).toHaveBeenCalledWith('stop')
  })

  it.each(['text', 'tool', 'escaped'] as const)(
    'split and escaped key echoes never enter callbacks or tool calls: %s',
    async (kind) => {
      const input = kind === 'escaped' ? { ...config, apiKey: 'secret"key' } : config
      const s = await transport(input)
      if (kind === 'tool') {
        s.write(
          tool(0, 'call', 'edit', '{"text":"PRIVATE_') +
            tool(0, undefined, undefined, 'KEY_SENTINEL"}'),
        )
      } else {
        const split = Math.floor(input.apiKey.length / 2)
        s.write(delta('Safe text. ' + input.apiKey.slice(0, split)))
        await vi.waitFor(() => expect(s.cb.onDelta).toHaveBeenCalledWith('Safe text. '))
        expect(s.cb.onDelta.mock.calls.flat().join('')).toBe('Safe text. ')
        s.write(delta(input.apiKey.slice(split)))
      }
      s.write(stopped() + event('[DONE]'))
      await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
      expect(s.cb.onError).toHaveBeenCalledOnce()
      expect(s.cb.onToolCall).not.toHaveBeenCalled()
      expect(JSON.stringify(s.cb.onError.mock.calls)).not.toContain(input.apiKey)
      expect(s.cb.onDelta.mock.calls.flat().join('')).not.toContain(input.apiKey)
    },
  )

  it.each(['truncated', 'malformed', 'error', 'named-error', 'array-tool'] as const)(
    'truncated malformed and failed streams release no tools and sanitize errors: %s',
    async (kind) => {
      const s = await transport()
      s.write(tool(0, 'valid', 'read', '{}'))
      if (kind === 'malformed') s.write(event('broken JSON ' + config.apiKey))
      if (kind === 'error') s.write(event({ error: { message: config.apiKey } }))
      if (kind === 'named-error') s.write(event({ message: 'provider failure' }, 'error'))
      if (kind === 'array-tool') s.write(tool(1, 'invalid', 'edit', '[]'))
      if (kind !== 'truncated') s.write(stopped('tool_calls') + event('[DONE]'))
      s.close()
      await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
      expect(s.cb.onToolCall).not.toHaveBeenCalled()
      expect(s.cb.onStopReason).not.toHaveBeenCalled()
      expect(s.cb.onError).toHaveBeenCalledOnce()
      expect(JSON.stringify(s.cb.onError.mock.calls)).not.toContain(config.apiKey)
    },
  )

  it.each(['cancel', 'forget', 'replace'] as const)(
    'Cancel Forget and provider replacement stop an open body and complete once: %s',
    async (action) => {
      const s = await transport()
      s.write(delta('Visible'))
      await vi.waitFor(() => expect(s.cb.onDelta).toHaveBeenCalledOnce())
      if (action === 'cancel') {
        s.handle.cancel()
        s.handle.cancel()
      }
      if (action === 'forget') await forgetConfiguration()
      if (action === 'replace') await setConfiguration({ ...config, model: 'replacement' })
      await vi.waitFor(() => expect(s.cancel).toHaveBeenCalledOnce())
      expect(s.cb.onDone).toHaveBeenCalledOnce()
      expect(s.cb.onToolCall).not.toHaveBeenCalled()
      expect(s.cb.onStopReason).not.toHaveBeenCalled()
      expect(s.cb.onError).not.toHaveBeenCalled()
      expect(s.response.body?.locked).toBe(false)
    },
  )

  it('revocation inside a callback suppresses the rest of that network chunk', async () => {
    const s = await transport()
    s.cb.onDelta.mockImplementation(() => s.handle.cancel())
    s.write(
      delta('First') +
        delta('Second') +
        tool(0, 'call', 'edit', '{}') +
        stopped() +
        event('[DONE]'),
    )
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onDelta.mock.calls).toEqual([['First']])
    expect(s.cb.onToolCall).not.toHaveBeenCalled()
    expect(s.cb.onStopReason).not.toHaveBeenCalled()
  })

  it('JSON-only fallback cancels and releases an open response body', async () => {
    const body = source('application/json')
    const controller = new AbortController()
    const onDelta = vi.fn()
    const result = streamCompletion(config, request, {
      fetch: vi.fn().mockResolvedValue(body.response),
      signal: controller.signal,
      onDelta,
    })
    const outcome = result.catch((error: Error) => error.message)
    body.write('{"choices":[')
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort()
    await vi.waitFor(() => expect(body.cancel).toHaveBeenCalledOnce())
    expect(await outcome).toBe('Request canceled.')
    expect(onDelta).not.toHaveBeenCalled()
    expect(body.response.body?.locked).toBe(false)
  })

  it('reader failures are sanitized by the streaming client itself', async () => {
    const body = source()
    const outcome = streamCompletion(config, request, {
      fetch: vi.fn().mockResolvedValue(body.response),
      onDelta: vi.fn(),
    }).catch((error: Error) => error.message)
    body.error(new Error(config.apiKey))
    expect(await outcome).not.toContain(config.apiKey)
    expect(body.response.body?.locked).toBe(false)
  })

  it('oversized streams reject before decoding and release the reader', async () => {
    const body = source()
    const outcome = streamCompletion(config, request, {
      fetch: vi.fn().mockResolvedValue(body.response),
      onDelta: vi.fn(),
    }).catch((error: Error) => error.message)
    body.bytes(new Uint8Array(16 * 1024 * 1024 + 1))
    expect(await outcome).toContain('invalid')
    expect(body.cancel).toHaveBeenCalledOnce()
    expect(body.response.body?.locked).toBe(false)
  })

  it.each(['anthropic', 'gemini'] as const)(
    'truncated %s streams never release complete tool calls',
    async (provider) => {
      const s = await transport({ ...config, provider })
      if (provider === 'anthropic') {
        s.write(
          event({ type: 'message_start', message: {} }) +
            event({
              type: 'content_block_start',
              index: 0,
              content_block: { type: 'tool_use', id: 'call', name: 'read', input: {} },
            }) +
            event({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }) +
            event({ type: 'message_stop' }),
        )
      } else {
        s.write(
          event({
            candidates: [
              { content: { parts: [{ functionCall: { id: 'call', name: 'read', args: {} } }] } },
            ],
          }),
        )
      }
      s.close()
      await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
      expect(s.cb.onError).toHaveBeenCalledOnce()
      expect(s.cb.onToolCall).not.toHaveBeenCalled()
    },
  )

  it.each(['cancel', 'error'] as const)(
    'a pending key prefix is discarded on %s',
    async (reason) => {
      const s = await transport()
      s.write(delta('Safe PRIVATE_'))
      await vi.waitFor(() => expect(s.cb.onDelta).toHaveBeenCalledWith('Safe '))
      if (reason === 'cancel') s.handle.cancel()
      else s.write(event({ error: { message: 'failed' } }))
      await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
      expect(s.cb.onDelta.mock.calls).toEqual([['Safe ']])
    },
  )

  it('a harmless key-prefix suffix flushes exactly once on success', async () => {
    const s = await transport()
    s.write(delta('Safe PRIVATE_') + stopped() + event('[DONE]'))
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onDelta.mock.calls).toEqual([['Safe '], ['PRIVATE_']])
    expect(s.cb.onError).not.toHaveBeenCalled()
  })

  it('cancel from the first tool callback suppresses other calls and stop reason', async () => {
    const s = await transport()
    s.cb.onToolCall.mockImplementation(() => s.handle.cancel())
    s.write(
      tool(0, 'one', 'read', '{}') +
        tool(1, 'two', 'read', '{}') +
        stopped('tool_calls') +
        event('[DONE]'),
    )
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onToolCall).toHaveBeenCalledOnce()
    expect(s.cb.onStopReason).not.toHaveBeenCalled()
  })

  it.each([
    { args: null },
    { args: [] },
    { partialArgs: [{ jsonPath: '$.text', stringValue: 'unfinished' }] },
    { args: {}, willContinue: true },
  ])(
    'Gemini null or unsupported partial arguments never become zero-argument calls: %j',
    async (input) => {
      const s = await transport({ ...config, provider: 'gemini' })
      s.write(
        event({
          candidates: [
            {
              content: { parts: [{ functionCall: { id: 'call', name: 'edit', ...input } }] },
              finishReason: 'STOP',
            },
          ],
        }),
      )
      s.close()
      await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
      expect(s.cb.onToolCall).not.toHaveBeenCalled()
      expect(s.cb.onError).toHaveBeenCalledOnce()
    },
  )

  it('Gemini omitted zero-argument calls retain unique fallback IDs', async () => {
    const s = await transport({ ...config, provider: 'gemini' })
    s.write(
      event({
        candidates: [
          {
            content: {
              parts: [
                { functionCall: { name: 'read' } },
                { functionCall: { name: 'inspect', args: {} } },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      }),
    )
    s.close()
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onError).not.toHaveBeenCalled()
    expect(s.cb.onToolCall.mock.calls).toEqual([
      [{ id: 'call-0', name: 'read', input: {} }],
      [{ id: 'call-1', name: 'inspect', input: {} }],
    ])
  })

  it.each(['openai', 'anthropic', 'gemini'] as const)(
    'buffered and JSON-only responses reject non-object tool arguments: %s',
    async (provider) => {
      for (const input of [null, [], false, 'text', 1]) {
        const data =
          provider === 'openai'
            ? {
                choices: [
                  {
                    message: {
                      content: '',
                      tool_calls: [
                        {
                          id: 'call',
                          function: { name: 'edit', arguments: JSON.stringify(input) },
                        },
                      ],
                    },
                    finish_reason: 'tool_calls',
                  },
                ],
              }
            : provider === 'anthropic'
              ? {
                  content: [{ type: 'tool_use', id: 'call', name: 'edit', input }],
                  stop_reason: 'tool_use',
                }
              : {
                  candidates: [
                    {
                      content: {
                        parts: [{ functionCall: { id: 'call', name: 'edit', args: input } }],
                      },
                      finishReason: 'STOP',
                    },
                  ],
                }
        const fetch = vi.fn().mockImplementation(
          async () =>
            new Response(JSON.stringify(data), {
              headers: { 'content-type': 'application/json' },
            }),
        )
        const onDelta = vi.fn()
        await expect(
          streamCompletion({ ...config, provider }, request, { fetch, onDelta }),
        ).rejects.toThrow('invalid tool arguments')
        await expect(complete({ ...config, provider }, request, { fetch })).rejects.toThrow(
          'invalid tool arguments',
        )
        expect(onDelta).not.toHaveBeenCalled()
      }
    },
  )

  it('empty-data SSE error events never release preceding tool calls', async () => {
    const s = await transport()
    s.write(
      tool(0, 'call', 'read', '{}') +
        'event: error\ndata:\n\n' +
        stopped('tool_calls') +
        event('[DONE]'),
    )
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onError).toHaveBeenCalledOnce()
    expect(s.cb.onToolCall).not.toHaveBeenCalled()
  })

  it.each(['openai', 'anthropic', 'gemini'] as const)(
    'JSON fallback rejects error envelopes and duplicate tool identities: %s',
    async (provider) => {
      for (const kind of ['duplicate', 'error', 'missing-id', 'missing-name']) {
        // Gemini permits omitted IDs and synthesizes them; missing names never do.
        if (provider === 'gemini' && kind === 'missing-id') continue
        const id = kind === 'missing-id' ? '' : 'call'
        const name = kind === 'missing-name' ? '' : 'read'
        const count = kind === 'duplicate' ? 2 : 1
        const data =
          provider === 'openai'
            ? {
                choices: [
                  {
                    message: {
                      content: '',
                      tool_calls: Array.from({ length: count }, () => ({
                        id,
                        function: { name, arguments: '{}' },
                      })),
                    },
                    finish_reason: 'tool_calls',
                  },
                ],
              }
            : provider === 'anthropic'
              ? {
                  content: Array.from({ length: count }, () => ({
                    type: 'tool_use',
                    id,
                    name,
                    input: {},
                  })),
                  stop_reason: 'tool_use',
                }
              : {
                  candidates: [
                    {
                      content: {
                        parts: Array.from({ length: count }, () => ({
                          functionCall: { id, name, args: {} },
                        })),
                      },
                      finishReason: 'STOP',
                    },
                  ],
                }
        const fetch = vi.fn().mockImplementation(
          async () =>
            new Response(
              JSON.stringify({
                ...data,
                ...(kind === 'error' ? { error: { message: 'failed' } } : {}),
              }),
              { headers: { 'content-type': 'application/json' } },
            ),
        )
        const onDelta = vi.fn()
        await expect(
          streamCompletion({ ...config, provider }, request, { fetch, onDelta }),
        ).rejects.toThrow()
        await expect(complete({ ...config, provider }, request, { fetch })).rejects.toThrow()
        expect(onDelta).not.toHaveBeenCalled()
      }
    },
  )

  it.each([
    ['openai', 'content_filter'],
    ['openai', 'unknown'],
    ['anthropic', 'refusal'],
    ['gemini', 'SAFETY'],
    ['gemini', 'MALFORMED_FUNCTION_CALL'],
    ['gemini', 'UNEXPECTED_TOOL_CALL'],
  ] as const)(
    // a turn cut off by the output limit releases its calls marked truncated (output-limit.test.ts)
    'failed or refused terminal reasons never release complete tools: %s %s',
    async (provider, reason) => {
      const s = await transport({ ...config, provider })
      if (provider === 'openai') {
        s.write(tool(0, 'call', 'read', '{}') + stopped(reason) + event('[DONE]'))
      } else if (provider === 'anthropic') {
        s.write(
          event({ type: 'message_start', message: {} }) +
            event({
              type: 'content_block_start',
              index: 0,
              content_block: { type: 'tool_use', id: 'call', name: 'read', input: {} },
            }) +
            event({ type: 'content_block_stop', index: 0 }) +
            event({ type: 'message_delta', delta: { stop_reason: reason } }) +
            event({ type: 'message_stop' }),
        )
      } else {
        s.write(
          event({
            candidates: [
              {
                content: { parts: [{ functionCall: { id: 'call', name: 'read', args: {} } }] },
                finishReason: reason,
              },
            ],
          }),
        )
        s.close()
      }
      await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
      expect(s.cb.onToolCall).not.toHaveBeenCalled()
      expect(s.cb.onError).toHaveBeenCalledOnce()
      const data =
        provider === 'openai'
          ? {
              choices: [
                {
                  message: {
                    tool_calls: [{ id: 'call', function: { name: 'read', arguments: '{}' } }],
                  },
                  finish_reason: reason,
                },
              ],
            }
          : provider === 'anthropic'
            ? {
                content: [{ type: 'tool_use', id: 'call', name: 'read', input: {} }],
                stop_reason: reason,
              }
            : {
                candidates: [
                  {
                    content: { parts: [{ functionCall: { id: 'call', name: 'read', args: {} } }] },
                    finishReason: reason,
                  },
                ],
              }
      const onDelta = vi.fn()
      await expect(
        streamCompletion({ ...config, provider }, request, {
          fetch: vi.fn().mockResolvedValue(new Response(JSON.stringify(data))),
          onDelta,
        }),
      ).rejects.toThrow()
      expect(onDelta).not.toHaveBeenCalled()
    },
  )

  it('text-only token limits retain normalized truncation without tool calls', async () => {
    const s = await transport()
    s.write(delta('Partial answer') + stopped('length') + event('[DONE]'))
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onError).not.toHaveBeenCalled()
    expect(s.cb.onStopReason).toHaveBeenCalledWith('max_tokens')
    expect(s.cb.onDelta.mock.calls.flat().join('')).toBe('Partial answer')
    expect(s.cb.onToolCall).not.toHaveBeenCalled()
  })

  it.each(['arguments', 'name', 'id'] as const)(
    'malformed known OpenAI tool fragments invalidate earlier complete arguments: %s',
    async (field) => {
      const s = await transport()
      s.write(tool(0, 'call', 'read', '{}'))
      s.write(
        event({
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  { index: 0, ...(field === 'id' ? { id: 123 } : { function: { [field]: 123 } }) },
                ],
              },
            },
          ],
        }) +
          stopped('tool_calls') +
          event('[DONE]'),
      )
      await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
      expect(s.cb.onError).toHaveBeenCalledOnce()
      expect(s.cb.onToolCall).not.toHaveBeenCalled()
    },
  )

  it('malformed known Anthropic tool fragments invalidate earlier complete arguments', async () => {
    const s = await transport({ ...config, provider: 'anthropic' })
    s.write(
      event({ type: 'message_start', message: {} }) +
        event({
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'tool_use', id: 'call', name: 'read', input: {} },
        }) +
        event({
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: 123 },
        }) +
        event({ type: 'content_block_stop', index: 0 }) +
        event({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }) +
        event({ type: 'message_stop' }),
    )
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onError).toHaveBeenCalledOnce()
    expect(s.cb.onToolCall).not.toHaveBeenCalled()
  })

  it('buffered completion and JSON-only endpoint compatibility remain available', async () => {
    expect(buildRequest(config, request).body.stream).toBe(false)
    const fetch = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'JSON only' }, finish_reason: 'stop' }],
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
    )
    expect((await complete(config, request, { fetch })).text).toBe('JSON only')
    const onDelta = vi.fn()
    expect((await streamCompletion(config, request, { fetch, onDelta })).text).toBe('JSON only')
    expect(onDelta.mock.calls).toEqual([['JSON only']])
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

// docs/spec/ai.md, Output limit: DeepSeek wrote broken JSON in a design_apply call (showcase 2026-11-05)
describe('a tool call whose arguments are not valid JSON goes back to the model', () => {
  const broken =
    '{"ops": [{"element": {"id": "date", "op": "removeElement"}, {"element": {"id": "rule"}}]}'
  it('in a stream', async () => {
    const s = await transport()
    s.write(tool(0, 'call-a', 'design_apply', broken) + tool(1, 'call-b', 'render', '{}'))
    s.write(stopped('tool_calls') + event('[DONE]'))
    await vi.waitFor(() => expect(s.cb.onDone).toHaveBeenCalledOnce())
    expect(s.cb.onError).not.toHaveBeenCalled()
    const [[first], [second]] = s.cb.onToolCall.mock.calls
    expect(first).toMatchObject({ id: 'call-a', name: 'design_apply', input: {} })
    expect(first.inputError).toMatch(/not valid JSON.*position \d+/)
    expect(second).toEqual({ id: 'call-b', name: 'render', input: {} })
  })
  it('in a JSON-only answer', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: null,
                tool_calls: [{ id: 'c1', function: { name: 'design_apply', arguments: broken } }],
              },
              finish_reason: 'tool_calls',
            },
          ],
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    )
    const completion = await complete(config, request, { fetch })
    expect(completion.toolCalls[0]).toMatchObject({ id: 'c1', name: 'design_apply', input: {} })
    expect(completion.toolCalls[0]!.inputError).toMatch(/not valid JSON/)
  })
})
