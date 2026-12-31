// SPDX-License-Identifier: Apache-2.0
// The dock's transcript is its own (docs/spec/ai.md, Agent panel): the user's words show
// at once and survive a failure, a stopped or silent run says so, a Continue joins the
// run it continues, and compaction never shows its summary as the user's message.
import { afterEach, expect, it, vi } from 'vitest'
import { FAILED_NOTE, STOPPED_NOTE } from '@gladoffice/agent-core'
import {
  REPLY_LANGUAGE_DIRECTIVE,
  createAgentSession,
  type AgentSession,
} from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, deferred, editor, response } from './agent-session-fixtures'

const sessions: AgentSession[] = []
afterEach(async () => {
  for (const value of sessions.splice(0)) await value.dispose()
  await forgetConfiguration()
})
function session(fetch: unknown, state = editor()) {
  const agent = createAgentSession({
    surface: state.surface,
    sessionId: 'transcript',
    fetch: fetch as typeof globalThis.fetch,
  })
  sessions.push(agent)
  return { agent, state }
}
const shown = (agent: AgentSession) =>
  (agent.snapshot.displayMessages ?? []).map((entry) =>
    entry.role === 'note' ? `note:${entry.note}` : `${entry.role}:${entry.text}`,
  )

it('the user message shows at once and stays, with the failure, after a failed send', async () => {
  await setConfiguration(config)
  const answered = deferred<Response>()
  const fetch = vi.fn(() => answered.promise)
  const { agent } = session(fetch)
  const sending = agent.send({ text: 'Summarize this' })
  // echoed before the provider has answered anything
  expect(shown(agent)).toEqual(['user:Summarize this'])
  answered.resolve(new Response('{"error":"bad key"}', { status: 401 }))
  const result = await sending
  expect(result).toMatchObject({ outcome: 'error', errorKind: 'unauthorized' })
  expect(shown(agent)).toEqual(['user:Summarize this', 'note:failed'])
  expect(agent.snapshot.displayMessages!.at(-1)).toMatchObject({ errorKind: 'unauthorized' })
  // nothing ran, so the model's history keeps no trace of the failed request
  expect(agent.snapshot.messages).toEqual([])
})

// shell re-test 2026-11-05: Retry showed the prompt twice and kept the failure note
it('Retry replaces the failed request in the transcript', async () => {
  await setConfiguration(config)
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response('{"error":"busy"}', { status: 503 }))
    .mockImplementation(async () => response('Done'))
  const { agent } = session(fetch)
  await agent.send({ text: 'Summarize this' })
  expect(shown(agent)).toEqual(['user:Summarize this', 'note:failed'])
  await agent.send({ text: 'Summarize this', retries: true })
  expect(shown(agent).filter((line) => line.startsWith('user:'))).toEqual(['user:Summarize this'])
  expect(shown(agent)).not.toContain('note:failed')
})

it('a failed run whose tools changed the document keeps them in model history', async () => {
  await setConfiguration(config)
  const fetch = vi.fn<typeof globalThis.fetch>()
  fetch.mockResolvedValueOnce(response('Appending first.', true))
  fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  const { agent, state } = session(fetch)
  const result = await agent.send({ text: 'Append and finish' })
  expect(result).toMatchObject({ outcome: 'error', changes: ['Appended text'] })
  expect(state.document()).toBe('base AI')
  expect(shown(agent)).toEqual([
    'user:Append and finish',
    'assistant:Appending first.',
    'note:failed',
  ])
  expect(agent.snapshot.messages.map((message) => message.role)).toEqual([
    'user',
    'assistant',
    'tool',
    'assistant',
  ])
  expect(agent.snapshot.messages.at(-1)).toMatchObject({ text: FAILED_NOTE })
  // the run is undoable like any other
  expect(agent.snapshot.runs).toHaveLength(1)
})

it('a run without a text answer ends with a final note listing its changes', async () => {
  await setConfiguration(config)
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response(''))
  fetch.mockResolvedValueOnce(response('', true))
  const { agent } = session(fetch)
  await agent.send({ text: 'Append' })
  expect(shown(agent)).toEqual(['user:Append', 'note:final'])
  expect(agent.snapshot.displayMessages!.at(-1)).toMatchObject({ changes: ['Appended text'] })
  // the English placeholder stays in model history only
  expect(JSON.stringify(agent.snapshot.displayMessages)).not.toContain('completed tool actions')
})

it('a stopped run shows a stopped note and is never recorded as completed', async () => {
  await setConfiguration(config)
  const state = editor()
  state.prepare.pending = deferred<void>()
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('Done'))
  fetch.mockResolvedValueOnce(response('', true))
  const { agent } = session(fetch, state)
  const sending = agent.send({ text: 'Append' })
  await vi.waitFor(() => expect(state.surface.execute).toHaveBeenCalledOnce())
  const stopping = agent.stop()
  state.prepare.pending.resolve()
  await stopping
  expect(await sending).toMatchObject({ outcome: 'canceled' })
  expect(agent.snapshot.stopped).toBe(true)
  expect(shown(agent)).toEqual(['user:Append', 'note:stopped'])
  expect(agent.snapshot.messages.at(-1)).toMatchObject({ role: 'assistant', text: STOPPED_NOTE })
  // the next Send clears the stopped state
  await agent.send({ text: 'Next' })
  expect(agent.snapshot.stopped).toBe(false)
})

it("the editor's own Stop ends the run as the panel's does", async () => {
  await setConfiguration(config)
  const state = editor()
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('Done'))
  fetch.mockResolvedValueOnce(response('', true))
  const { agent } = session(fetch, state)
  vi.mocked(state.surface.execute).mockResolvedValueOnce({
    ok: true,
    value: { output: 'Stopped', summary: 'Stopped', isError: true, stopped: true },
  })
  expect(await agent.send({ text: 'Append' })).toMatchObject({ outcome: 'canceled' })
  expect(fetch).toHaveBeenCalledOnce()
  expect(shown(agent)).toEqual(['user:Append', 'note:stopped'])
})

it('Continue joins the run it continues, and Undo run takes both back', async () => {
  await setConfiguration(config)
  const state = editor()
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('Done'))
  fetch.mockResolvedValueOnce(response('', true))
  fetch.mockResolvedValueOnce(response('Part one'))
  fetch.mockResolvedValueOnce(response('', true))
  const { agent } = session(fetch, state)
  const first = await agent.send({ text: 'Append twice' })
  expect(state.document()).toBe('base AI')
  const second = await agent.send({ text: 'Continue', displayText: 'Continue', continues: true })
  expect(state.document()).toBe('base AI AI')
  expect(agent.snapshot.runs).toEqual([
    {
      runId: first.runId,
      parts: [second.runId],
      changes: ['Appended text', 'Appended text'],
      undone: false,
    },
  ])
  expect(await agent.undo(first.runId)).toEqual({ ok: true, value: 'undone' })
  expect(state.document()).toBe('base')
})

// Hear an AI edit before it is kept (docs/spec/ai.md)
it('every message shows After first, and a Continue names the run it continues', async () => {
  await setConfiguration(config)
  const state = editor()
  const asked: string[] = []
  state.surface.listen = vi.fn(async ({ show }) => {
    asked.push(`listen ${show}`)
    return { ok: true as const, value: null }
  })
  const inspect = vi.mocked(state.surface.inspect).getMockImplementation()!
  vi.mocked(state.surface.inspect).mockImplementation((request) => {
    asked.push('inspect')
    return inspect(request)
  })
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('Done'))
  for (let i = 0; i < 3; i++)
    fetch.mockResolvedValueOnce(response('', true)).mockResolvedValueOnce(response('Part'))
  const { agent } = session(fetch, state)
  const first = await agent.send({ text: 'Append' })
  const second = await agent.send({ text: 'Continue', continues: true })
  await agent.send({ text: 'Continue', continues: true })
  await agent.send({ text: 'Something else' })
  expect(vi.mocked(state.surface.beginRun).mock.calls.map(([run]) => run.continues)).toEqual([
    undefined,
    first.runId,
    second.runId,
    undefined,
  ])
  expect(asked).toEqual(Array.from({ length: 4 }, () => ['listen after', 'inspect']).flat())
})

it('a message sent while the editor stays on Before does not read the document', async () => {
  await setConfiguration(config)
  const state = editor()
  state.surface.listen = vi.fn(async () => ({
    ok: true as const,
    value: { runId: 'r1', shown: 'before' as const },
  }))
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('Done'))
  const { agent } = session(fetch, state)
  const result = await agent.send({ text: 'What is the tempo?' })
  expect(result.error).toMatch(/refused Redo/)
  expect(state.surface.inspect).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('Undo run says so when only the later part of a continued run could be undone', async () => {
  await setConfiguration(config)
  const state = editor()
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('Done'))
  fetch.mockResolvedValueOnce(response('', true))
  fetch.mockResolvedValueOnce(response('Part one'))
  fetch.mockResolvedValueOnce(response('', true))
  const { agent } = session(fetch, state)
  const first = await agent.send({ text: 'Append twice' })
  await agent.send({ text: 'Continue', continues: true })
  // the first part's group is no longer the latest: the editor refuses it
  vi.mocked(state.surface.undoRun).mockImplementation(async (request) =>
    request.runId === first.runId
      ? { ok: true, value: 'not-latest' }
      : { ok: true, value: 'undone' },
  )
  expect(await agent.undo(first.runId)).toEqual({ ok: true, value: 'partial' })
  expect(agent.snapshot.runs[0]).toMatchObject({ undone: true, partial: true })
})

it('a new request after a Continue starts its own run record', async () => {
  await setConfiguration(config)
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('Done'))
  fetch.mockResolvedValueOnce(response('', true))
  fetch.mockResolvedValueOnce(response('First'))
  fetch.mockResolvedValueOnce(response('', true))
  const { agent } = session(fetch)
  await agent.send({ text: 'Append' })
  await agent.send({ text: 'Append again' })
  expect(agent.snapshot.runs).toHaveLength(2)
})

it("each request tells the model to reply in the language of the user's latest message", async () => {
  await setConfiguration(config)
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('Hallo'))
  const { agent } = session(fetch)
  await agent.send({ text: 'Bitte zusammenfassen' })
  const body = JSON.parse(String((fetch.mock.calls[0]![1] as RequestInit).body)) as {
    messages: { role: string; content: unknown }[]
  }
  const system = String(body.messages.find((message) => message.role === 'system')?.content)
  expect(system).toContain(REPLY_LANGUAGE_DIRECTIVE.trim())
  // a model without thinking otherwise writes its deliberation as the answer
  expect(system).toContain('Never think aloud in visible text')
})

it('each request names the language of the latest message when it is plain', async () => {
  await setConfiguration(config)
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('好的'))
  const { agent } = session(fetch)
  await agent.send({ text: '把标题放大一些' })
  const body = JSON.parse(String((fetch.mock.calls[0]![1] as RequestInit).body)) as {
    messages: { role: string; content: unknown }[]
  }
  const system = String(body.messages.find((message) => message.role === 'system')?.content)
  expect(system).toContain("The user's latest message is in Chinese: reply in Chinese.")
})

it('compaction shows a summarized note, never the summary as the user message', async () => {
  await setConfiguration(config)
  const fetch = vi.fn<typeof globalThis.fetch>(async () => response('Noted.'))
  const { agent } = session(fetch)
  for (let turn = 0; turn < 21; turn++) await agent.send({ text: `Fact ${turn}` })
  fetch.mockResolvedValueOnce(response('- The user listed facts.'))
  await agent.send({ text: 'What was fact 0?' })
  expect(agent.snapshot.messages[0]).toMatchObject({ role: 'user' })
  expect(String((agent.snapshot.messages[0] as { text: string }).text)).toContain(
    '[Summary of earlier conversation',
  )
  const entries = shown(agent)
  // the whole conversation stays readable; the fold is one note before the folding run
  expect(entries.filter((entry) => entry.startsWith('user:'))).toHaveLength(22)
  expect(entries.filter((entry) => entry === 'note:summarized')).toHaveLength(1)
  expect(entries.at(-3)).toBe('note:summarized')
  expect(entries.join('\n')).not.toContain('[Summary of earlier conversation')
})
