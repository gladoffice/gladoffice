// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { PROVIDER_FAILURES } from '../src/agent-transport'
import { PROVIDER_PROBLEMS } from '../src/provider-problems'
import { forgetConfiguration, setConfiguration } from '../src/settings'
import { config, editor, response } from './agent-session-fixtures'

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const sessions: AgentSession[] = []
const event = (data: unknown) =>
  `data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`
const finish = (reason = 'stop') =>
  event({ choices: [{ index: 0, delta: {}, finish_reason: reason }] }) + event('[DONE]')
async function start() {
  await setConfiguration(config)
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const canceled = vi.fn()
  const body = new ReadableStream<Uint8Array>({
    start(value) {
      controller = value
    },
    cancel: canceled,
  })
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(body, { headers: { 'content-type': 'text/event-stream' } }))
    .mockResolvedValueOnce(response('Finished'))
  const state = editor()
  const session = createAgentSession({ surface: state.surface, sessionId: 'session', fetch })
  sessions.push(session)
  const result = session.send({ text: 'Append text' })
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
  return {
    state,
    session,
    result,
    fetch,
    canceled,
    write(text: string) {
      controller.enqueue(new TextEncoder().encode(text))
    },
    tool(args = '{"text":" AI"}') {
      controller.enqueue(
        new TextEncoder().encode(
          event({
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    { index: 0, id: 'call', function: { name: 'append', arguments: args } },
                  ],
                },
              },
            ],
          }),
        ),
      )
    },
  }
}
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  store.get.mockReset()
  store.set.mockReset()
  await forgetConfiguration()
})

it('real AgentSession snapshots update before the provider response ends', async () => {
  const run = await start()
  run.write(event({ choices: [{ index: 0, delta: { content: 'Early text' } }] }))
  await vi.waitFor(() => expect(run.session.snapshot.text).toBe('Early text'))
  expect(run.session.snapshot.status).toBe('running')
  expect(run.state.surface.endRun).not.toHaveBeenCalled()
  run.write(event({ choices: [{ index: 0, delta: { content: ' completes.' } }] }) + finish())
  expect(await run.result).toMatchObject({
    accepted: true,
    outcome: 'finished',
    text: 'Early text completes.',
  })
  expect(run.session.snapshot.messages.filter((message) => message.role === 'assistant')).toEqual([
    expect.objectContaining({ text: 'Early text completes.' }),
  ])
  expect(run.state.surface.execute).not.toHaveBeenCalled()
  expect(run.fetch).toHaveBeenCalledOnce()
})

it('real AgentLoop executes streamed tools only after terminal validation', async () => {
  const run = await start()
  run.tool('{"text":')
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(run.state.surface.execute).not.toHaveBeenCalled()
  run.write(
    event({
      choices: [
        { index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '" AI"}' } }] } },
      ],
    }),
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(run.state.surface.execute).not.toHaveBeenCalled()
  run.write(finish('tool_calls'))
  expect(await run.result).toMatchObject({ accepted: true, outcome: 'finished', text: 'Finished' })
  expect(run.state.document()).toBe('base AI')
  expect(run.state.surface.execute).toHaveBeenCalledOnce()
  expect(run.session.snapshot.runs).toHaveLength(1)
  expect(run.fetch).toHaveBeenCalledTimes(2)
})

it.each(['stopped', 'failed'] as const)(
  '%s streamed runs never execute buffered editor calls',
  async (outcome) => {
    const run = await start()
    run.write(event({ choices: [{ index: 0, delta: { content: 'Working' } }] }))
    run.tool()
    await vi.waitFor(() => expect(run.session.snapshot.text).toBe('Working'))
    if (outcome === 'stopped') await run.session.stop()
    else run.write(event({ error: { message: config.apiKey } }))
    // A failed stream is an endpoint failure and reports outcome error, not canceled.
    expect(await run.result).toMatchObject(
      outcome === 'stopped'
        ? { accepted: true, outcome: 'canceled', error: null, errorKind: null }
        : {
            accepted: true,
            outcome: 'error',
            error: PROVIDER_FAILURES.endpoint,
            errorKind: 'endpoint',
          },
    )
    expect(run.state.surface.execute).not.toHaveBeenCalled()
    expect(run.state.document()).toBe('base')
    expect(run.session.snapshot.runs).toEqual([])
    expect(JSON.stringify(run.session.snapshot)).not.toContain(config.apiKey)
    expect(run.canceled).toHaveBeenCalledOnce()
  },
)

it.each([
  ['unauthorized', () => new Response('{"error":"PRIVATE_KEY_SENTINEL"}', { status: 401 })],
  ['rate-limit', () => new Response('slow down', { status: 429 })],
  ['network', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['endpoint', () => new Response('missing model', { status: 404 })],
] as const)(
  'a failed run reports outcome error, not canceled, with the provider error kind: %s',
  async (kind, reply) => {
    await setConfiguration(config)
    const state = editor()
    const fetch = vi.fn().mockImplementation(reply)
    const session = createAgentSession({ surface: state.surface, sessionId: 'session', fetch })
    sessions.push(session)
    const result = await session.send({ text: 'hello' })
    // a 404 naming the model is the finer `model` problem (docs/spec/ai.md, Provider problems)
    const error = kind === 'endpoint' ? PROVIDER_PROBLEMS.model : PROVIDER_FAILURES[kind]
    expect(result).toMatchObject({
      accepted: true,
      outcome: 'error',
      error,
      errorKind: kind,
    })
    expect(session.snapshot).toMatchObject({ error, errorKind: kind })
    expect(JSON.stringify(session.snapshot)).not.toMatch(/PRIVATE_KEY|missing model|slow down/)
    // The next Send starts clean.
    fetch.mockReset().mockResolvedValue(response('Fine'))
    expect(await session.send({ text: 'again' })).toMatchObject({ outcome: 'finished' })
    expect(session.snapshot).toMatchObject({ error: null, errorKind: null })
  },
)

it('a conversation too large for the model is folded and the message sent again', async () => {
  await setConfiguration(config)
  const state = editor()
  const fetch = vi.fn().mockImplementation(async () => response('A long answer '.repeat(200)))
  const session = createAgentSession({ surface: state.surface, sessionId: 'session', fetch })
  sessions.push(session)
  await session.send({ text: 'Name the blue logo' })
  fetch
    .mockReset()
    .mockResolvedValueOnce(
      new Response('{"error":{"code":"context_length_exceeded"}}', { status: 400 }),
    )
    .mockResolvedValue(response('Fine'))
  expect(await session.send({ text: 'again' })).toMatchObject({ outcome: 'finished' })
  expect(fetch).toHaveBeenCalledTimes(2)
  const body = String(fetch.mock.calls[1]![1].body)
  expect(body).toContain('Name the blue logo')
  expect(body.length).toBeLessThan(String(fetch.mock.calls[0]![1].body).length)
  expect(session.snapshot.displayMessages).toContainEqual(
    expect.objectContaining({ note: 'summarized' }),
  )
})

it('a rate limit too long to wait for leaves its time with the failure', async () => {
  await setConfiguration(config)
  const state = editor()
  const fetch = vi
    .fn()
    .mockResolvedValue(new Response('', { status: 429, headers: { 'retry-after': '340' } }))
  const session = createAgentSession({ surface: state.surface, sessionId: 'session', fetch })
  sessions.push(session)
  expect(await session.send({ text: 'hello' })).toMatchObject({ errorKind: 'rate-limit' })
  expect(session.snapshot).toMatchObject({ problem: 'rate-limit', wait: 340 })
  expect(session.snapshot.displayMessages).toContainEqual(
    expect.objectContaining({ note: 'failed', wait: 340 }),
  )
})

it('a run that goes offline after an edit ends, frees the editor and keeps the edit', async () => {
  await setConfiguration(config)
  const state = editor()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response('', true))
    .mockRejectedValue(new TypeError('Failed to fetch'))
  const session = createAgentSession({ surface: state.surface, sessionId: 'session', fetch })
  sessions.push(session)
  expect(await session.send({ text: 'Append text' })).toMatchObject({
    outcome: 'error',
    errorKind: 'network',
  })
  expect(state.document()).toBe('base AI')
  expect(session.snapshot.status).toBe('idle')
  expect(state.surface.endRun).toHaveBeenCalledOnce()
  // still offline, then online again
  expect(await session.send({ text: 'again' })).toMatchObject({ outcome: 'error' })
  fetch.mockReset().mockResolvedValue(response('Fine'))
  expect(await session.send({ text: 'again' })).toMatchObject({ outcome: 'finished' })
})

it("the dock tells the transport its editor's domain", async () => {
  // the fake editor is a PDF editor: Auto thinks there (docs/spec/ai.md, Thinking)
  await setConfiguration({
    ...config,
    provider: 'custom',
    model: 'deepseek-flash',
    baseUrl: 'https://api.deepseek.com',
  })
  const fetch = vi.fn().mockResolvedValue(response('Done'))
  const state = editor()
  const session = createAgentSession({ surface: state.surface, sessionId: 'session', fetch })
  sessions.push(session)
  await session.send({ text: 'hello' })
  expect(JSON.parse(fetch.mock.calls[0]![1].body).thinking).toEqual({ type: 'enabled' })
})

it('OpenAI refusal text reaches the conversation once', async () => {
  const run = await start()
  const refusal = (text: string) => event({ choices: [{ delta: { refusal: text } }] })
  run.write(refusal('I cannot ') + refusal('do that.') + finish())
  expect((await run.result).text).toBe('I cannot do that.')
  run.fetch.mockReset().mockResolvedValueOnce(
    Response.json({
      choices: [
        { message: { content: null, refusal: 'Still unavailable.' }, finish_reason: 'stop' },
      ],
    }),
  )
  await run.session.send({ text: 'Try again' })
  expect(
    run.session.snapshot.displayMessages?.filter((m) => m.role === 'assistant').map((m) => m.text),
  ).toEqual(['I cannot do that.', 'Still unavailable.'])
  expect(run.state.document()).toBe('base')
})

it('a blocked answer without tools fails the run', async () => {
  for (const [provider, wire] of [
    ['openai', finish('content_filter')],
    [
      'anthropic',
      event({ type: 'message_start', message: {} }) +
        event({ type: 'message_delta', delta: { stop_reason: 'refusal' } }) +
        event({ type: 'message_stop' }),
    ],
    ['gemini', event({ candidates: [{ finishReason: 'SAFETY' }] })],
  ] as const) {
    await setConfiguration({ ...config, provider })
    const state = editor()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(wire, { headers: { 'content-type': 'text/event-stream' } }),
      )
    const session = createAgentSession({ surface: state.surface, sessionId: provider, fetch })
    sessions.push(session)
    expect(await session.send({ text: 'Append text' })).toMatchObject({
      outcome: 'error',
      error: PROVIDER_PROBLEMS['bad-request'],
    })
    expect(session.snapshot.displayMessages?.at(-1)).toMatchObject({
      role: 'note',
      note: 'failed',
      problem: 'bad-request',
    })
    expect(state.document()).toBe('base')
    expect(session.snapshot.runs).toEqual([])
    await session.dispose()
    sessions.pop()
  }
})
