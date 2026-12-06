// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { streamCompletion } from '../src/client'
import { createAgentTransport } from '../src/agent-transport'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { editor, response as fixtureResponse } from './agent-session-fixtures'
import { forgetConfiguration, getAgentAccess, setConfiguration } from '../src/settings'
import type { AiConfiguration } from '../src/types'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const sessions: AgentSession[] = []
const base: AiConfiguration = {
  provider: 'openai',
  apiKey: 'INDEPENDENT_FAKE_KEY_123',
  model: 'mock-only',
  remember: false,
  verified: true,
}
const request = { system: 'test', messages: [{ role: 'user' as const, text: 'test' }], tools: [] }
const enc = new TextEncoder()
const event = (value: unknown) =>
  `data: ${typeof value === 'string' ? value : JSON.stringify(value)}\n\n`
const textEvent = (content: string) => event({ choices: [{ index: 0, delta: { content } }] })
const callEvent = (index: number, id: string, args = '{}') =>
  event({
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [{ index, id, function: { name: 'edit', arguments: args } }],
        },
      },
    ],
  })
const terminal =
  event({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }) + event('[DONE]')
function body(contentType = 'text/event-stream') {
  let writer!: ReadableStreamDefaultController<Uint8Array>
  const cancel = vi.fn()
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        writer = c
      },
      cancel,
    }),
    {
      headers: { 'content-type': contentType },
    },
  )
  return { response, writer, cancel, write: (s: string) => writer.enqueue(enc.encode(s)) }
}
function read(s: ReturnType<typeof body>, config = base, signal?: AbortSignal) {
  const onDelta = vi.fn()
  const result = streamCompletion(config, request, {
    fetch: vi.fn().mockResolvedValue(s.response),
    onDelta,
    signal,
  })
  return { result, onDelta }
}
function json(data: unknown, provider: AiConfiguration['provider'] = 'openai') {
  const s = body('application/json')
  const run = read(s, { ...base, provider })
  s.write(JSON.stringify(data))
  s.writer.close()
  return { ...s, ...run }
}
async function transport(provider: AiConfiguration['provider'] = 'openai') {
  await setConfiguration({ ...base, provider })
  const s = body()
  const fetch = vi.fn().mockResolvedValue(s.response)
  const callbacks = {
    onDelta: vi.fn(),
    onToolCall: vi.fn(),
    onError: vi.fn(),
    onDone: vi.fn(),
    onStopReason: vi.fn(),
    onPhase: vi.fn(),
  }
  const handle = createAgentTransport({
    accessGeneration: getAgentAccess().generation,
    fetch,
  }).stream(request, callbacks)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  return { ...s, fetch, callbacks, handle }
}
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  await forgetConfiguration()
  store.get.mockReset()
  store.set.mockReset()
})

describe('independent streaming protocol and security review', () => {
  it('decodes one-byte UTF-8 fragments including combining marks and CR-only boundaries', async () => {
    const s = body()
    const run = read(s)
    const value = 'a\u0301🌐中𠮷'
    const wire = (': keepalive\n\n' + textEvent(value) + terminal).replaceAll('\n', '\r')
    for (const byte of enc.encode(wire)) s.writer.enqueue(Uint8Array.of(byte))
    expect(await run.result).toMatchObject({ text: value, toolCalls: [] })
    expect(run.onDelta.mock.calls).toEqual([[value]])
    expect(s.cancel).toHaveBeenCalledOnce()
    expect(s.response.body!.locked).toBe(false)
  })

  it('holds every possible API-key split, including JSON Unicode escapes, before publication', async () => {
    for (let split = 1; split < base.apiKey.length; split++) {
      const s = body()
      const run = read(s)
      const outcome = expect(run.result).rejects.toThrow('invalid or incomplete stream')
      s.write(textEvent('safe ' + base.apiKey.slice(0, split)))
      const suffix = base.apiKey
        .slice(split)
        .split('')
        .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
        .join('')
      s.write(`data: {"choices":[{"index":0,"delta":{"content":"${suffix}"}}]}\n\n` + terminal)
      await outcome
      expect(run.onDelta.mock.calls).toEqual([['safe ']])
      expect(s.cancel).toHaveBeenCalledOnce()
      expect(s.response.body!.locked).toBe(false)
    }
  })

  it.each(['id', 'name', 'arguments'] as const)(
    'rejects a key reconstructed across tool %s fragments',
    async (field) => {
      const s = body()
      const run = read(s)
      const first = base.apiKey.slice(0, 8)
      const second = base.apiKey.slice(8)
      const fragments =
        // in a value: field names are never checked (a local key `token` is in `prompt_tokens`)
        field === 'arguments' ? [`{"nested":{"a":"${first}`, `${second}"}}`] : [first, second]
      fragments.forEach((value, i) =>
        s.write(
          event({
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      ...(field === 'id' ? { id: value } : i === 0 ? { id: 'call' } : {}),
                      function: {
                        ...(field === 'name' ? { name: value } : i === 0 ? { name: 'edit' } : {}),
                        ...(field === 'arguments'
                          ? { arguments: value }
                          : i === 0
                            ? { arguments: '{}' }
                            : {}),
                      },
                    },
                  ],
                },
              },
            ],
          }),
        ),
      )
      s.write(terminal)
      await expect(run.result).rejects.toThrow('unsafe response')
      expect(run.onDelta).not.toHaveBeenCalled()
      expect(s.response.body!.locked).toBe(false)
    },
  )

  it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid tool index %s with no calls',
    async (index) => {
      const s = await transport()
      s.write(callEvent(0, 'valid') + callEvent(index, 'invalid') + terminal)
      await vi.waitFor(() => expect(s.callbacks.onDone).toHaveBeenCalledOnce())
      expect(s.callbacks.onToolCall).not.toHaveBeenCalled()
      expect(s.callbacks.onError).toHaveBeenCalledOnce()
    },
  )

  it('sorts noncontiguous interleaved tool indexes without allocating sparse arrays', async () => {
    const s = body()
    const run = read(s)
    s.write(callEvent(Number.MAX_SAFE_INTEGER, 'last') + callEvent(0, 'first') + terminal)
    expect((await run.result).toolCalls.map((c) => c.id)).toEqual(['first', 'last'])
  })

  it('rejects duplicate tool IDs before publishing either tool', async () => {
    const s = await transport()
    s.write(callEvent(0, 'same') + callEvent(1, 'same') + terminal)
    await vi.waitFor(() => expect(s.callbacks.onDone).toHaveBeenCalledOnce())
    expect(s.callbacks.onToolCall).not.toHaveBeenCalled()
    expect(s.callbacks.onError).toHaveBeenCalledOnce()
  })

  it('rejects a named error event with an empty data field before releasing tools', async () => {
    const s = body()
    const run = read(s)
    s.write(callEvent(0, 'valid') + 'event: error\ndata:\n\n' + terminal)
    await expect(run.result).rejects.toThrow()
  })

  it.each(['null', '[]', 'true', '7', '"text"'])(
    'JSON fallback rejects nonobject tool arguments %s atomically',
    async (args) => {
      const s = json({
        choices: [
          {
            message: {
              tool_calls: [
                { id: 'valid', function: { name: 'edit', arguments: '{}' } },
                { id: 'invalid', function: { name: 'edit', arguments: args } },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      })
      await expect(s.result).rejects.toThrow()
      expect(s.onDelta).not.toHaveBeenCalled()
    },
  )

  it('JSON fallback rejects duplicate tool IDs atomically', async () => {
    const s = json({
      choices: [
        {
          message: {
            tool_calls: [
              { id: 'same', function: { name: 'edit', arguments: '{}' } },
              { id: 'same', function: { name: 'edit', arguments: '{}' } },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
    })
    await expect(s.result).rejects.toThrow()
  })

  it.each(['openai', 'anthropic', 'gemini'] as const)(
    'JSON fallback rejects explicit %s errors with otherwise valid tools',
    async (provider) => {
      const error = { message: 'failed' }
      const data =
        provider === 'openai'
          ? {
              error,
              choices: [
                {
                  message: {
                    tool_calls: [{ id: 'call', function: { name: 'edit', arguments: '{}' } }],
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            }
          : provider === 'anthropic'
            ? {
                error,
                content: [{ type: 'tool_use', id: 'call', name: 'edit', input: {} }],
                stop_reason: 'tool_use',
              }
            : {
                error,
                candidates: [
                  {
                    content: { parts: [{ functionCall: { id: 'call', name: 'edit', args: {} } }] },
                    finishReason: 'STOP',
                  },
                ],
              }
      const s = json(data, provider)
      await expect(s.result).rejects.toThrow()
    },
  )

  it('rejects invalid trailing UTF-8 at EOF and does not flush a held key prefix', async () => {
    const s = body()
    const run = read(s, { ...base, provider: 'gemini' })
    const outcome = expect(run.result).rejects.toThrow('invalid or incomplete stream')
    s.write(
      event({
        candidates: [{ content: { parts: [{ text: 'safe INDEP' }] }, finishReason: 'STOP' }],
      }),
    )
    s.writer.enqueue(Uint8Array.of(0xf0, 0x9f))
    s.writer.close()
    await outcome
    expect(run.onDelta.mock.calls).toEqual([['safe ']])
    expect(s.response.body!.locked).toBe(false)
  })

  it('Gemini tool completion remains private until clean EOF and rejects a later named error', async () => {
    const s = await transport('gemini')
    s.write(
      event({
        candidates: [
          {
            content: {
              parts: [
                { text: 'working' },
                { functionCall: { id: 'call', name: 'edit', args: {} } },
              ],
            },
            finishReason: 'STOP',
          },
        ],
      }),
    )
    await vi.waitFor(() => expect(s.callbacks.onDelta).toHaveBeenCalledWith('working'))
    expect(s.callbacks.onDone).not.toHaveBeenCalled()
    expect(s.callbacks.onToolCall).not.toHaveBeenCalled()
    s.write('event: error\ndata: {"message":"failed"}\n\n')
    await vi.waitFor(() => expect(s.callbacks.onDone).toHaveBeenCalledOnce())
    expect(s.callbacks.onToolCall).not.toHaveBeenCalled()
    expect(s.callbacks.onError).toHaveBeenCalledOnce()
  })

  it.each(['forget', 'replace'] as const)(
    'revocation by %s inside responding phase suppresses the same-chunk delta and tools',
    async (kind) => {
      const s = await transport()
      s.callbacks.onPhase.mockImplementation((phase: { kind: string }) => {
        if (phase.kind === 'responding') {
          if (kind === 'forget') void forgetConfiguration()
          else void setConfiguration({ ...base, model: 'replacement' })
        }
      })
      s.write(textEvent('visible?') + callEvent(0, 'call') + terminal)
      await vi.waitFor(() => expect(s.callbacks.onDone).toHaveBeenCalledOnce())
      expect(s.callbacks.onDelta).not.toHaveBeenCalled()
      expect(s.callbacks.onToolCall).not.toHaveBeenCalled()
      expect(s.callbacks.onStopReason).not.toHaveBeenCalled()
      expect(s.callbacks.onError).not.toHaveBeenCalled()
      expect(s.cancel).toHaveBeenCalledOnce()
      expect(s.response.body!.locked).toBe(false)
    },
  )

  it('cleans up after a callback throws provider-like sensitive text', async () => {
    const s = body()
    const result = streamCompletion(base, request, {
      fetch: vi.fn().mockResolvedValue(s.response),
      onDelta() {
        throw new Error(base.apiKey)
      },
    })
    s.write(textEvent('hello') + terminal)
    await expect(result).rejects.toThrow('invalid or incomplete stream')
    expect(s.cancel).toHaveBeenCalledOnce()
    expect(s.response.body!.locked).toBe(false)
  })

  it('bounds cumulative JSON fallback input across multiple individually small chunks', async () => {
    const s = body('application/json')
    const run = read(s)
    const outcome = expect(run.result).rejects.toThrow('invalid JSON response')
    const chunk = new Uint8Array(4 * 1024 * 1024).fill(32)
    for (let i = 0; i < 4; i++) s.writer.enqueue(chunk)
    s.writer.enqueue(Uint8Array.of(32))
    await outcome
    expect(run.onDelta).not.toHaveBeenCalled()
    expect(s.cancel).toHaveBeenCalledOnce()
    expect(s.response.body!.locked).toBe(false)
  })

  it.each(['empty-named-error', 'json-error', 'json-duplicate'] as const)(
    'real AgentSession does not mutate from %s input',
    async (kind) => {
      await setConfiguration(base)
      const state = editor()
      const first =
        kind === 'empty-named-error'
          ? new Response(
              event({
                choices: [
                  {
                    index: 0,
                    delta: {
                      tool_calls: [
                        {
                          index: 0,
                          id: 'call',
                          function: { name: 'append', arguments: '{"text":" BAD"}' },
                        },
                      ],
                    },
                  },
                ],
              }) +
                'event: error\ndata:\n\n' +
                terminal,
              { headers: { 'content-type': 'text/event-stream' } },
            )
          : new Response(
              JSON.stringify({
                ...(kind === 'json-error'
                  ? { error: { message: 'upstream rejected response' } }
                  : {}),
                choices: [
                  {
                    message: {
                      tool_calls: Array.from({ length: kind === 'json-duplicate' ? 2 : 1 }, () => ({
                        id: 'same',
                        function: { name: 'append', arguments: '{"text":" BAD"}' },
                      })),
                    },
                    finish_reason: 'tool_calls',
                  },
                ],
              }),
              { headers: { 'content-type': 'application/json' } },
            )
      const fetch = vi
        .fn()
        .mockResolvedValueOnce(first)
        .mockResolvedValueOnce(fixtureResponse('Done'))
      const session = createAgentSession({ surface: state.surface, sessionId: 'session', fetch })
      sessions.push(session)
      const result = await session.send({ text: 'Append text' })
      expect(state.surface.execute).not.toHaveBeenCalled()
      expect(state.document()).toBe('base')
      // A malformed provider response fails the run; it is not a cancellation.
      expect(result).toMatchObject({ accepted: true, outcome: 'error', errorKind: 'endpoint' })
      expect(fetch).toHaveBeenCalledOnce()
    },
  )
})
