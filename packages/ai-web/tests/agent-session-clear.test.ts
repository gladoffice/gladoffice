// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentSurface } from '@gladoffice/platform'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, deferred, editor, response } from './agent-session-fixtures'

const sessions: AgentSession[] = []
function session(surface: AgentSurface, fetch: typeof globalThis.fetch) {
  const value = createAgentSession({ surface, sessionId: 'session', fetch })
  sessions.push(value)
  return value
}
afterEach(async () => {
  for (const value of sessions.splice(0)) await value.dispose()
  store.set.mockReset()
  store.get.mockReset()
  await forgetConfiguration()
})

describe('New chat (AgentSession.clear)', () => {
  it('clear drops the conversation and keeps runs undoable', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response('', true))
      .mockResolvedValueOnce(response('Appended.'))
      .mockResolvedValueOnce(response('Fresh answer'))
    const agent = session(editorState.surface, fetch)
    const first = await agent.send({ text: 'Append' })
    expect(first.outcome).toBe('finished')
    expect(agent.snapshot.messages.length).toBeGreaterThan(0)
    expect(agent.snapshot.runs).toHaveLength(1)

    expect(await agent.clear()).toBe(true)
    const cleared = agent.snapshot
    expect(cleared.status).toBe('idle')
    expect(cleared.messages).toEqual([])
    expect(cleared.displayMessages).toEqual([])
    expect(cleared.text).toBe('')
    expect(cleared.tools).toEqual([])
    expect(cleared.error).toBeNull()
    expect(cleared.context).toBeNull()
    expect(cleared.runs).toHaveLength(1)
    // Clearing contacts neither the provider nor the editor.
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(editorState.surface.undoRun).not.toHaveBeenCalled()

    // The earlier change is still undoable.
    expect(await agent.undo(first.runId)).toEqual({ ok: true, value: 'undone' })
    expect(editorState.document()).toBe('base')

    // A later Send starts from an empty model history.
    await agent.send({ text: 'New question' })
    const body = JSON.parse(String(fetch.mock.calls[2]![1]!.body)) as {
      messages: { role: string; content: unknown }[]
    }
    expect(JSON.stringify(body.messages)).not.toContain('Append')
    expect(JSON.stringify(body.messages)).toContain('New question')
    expect(agent.snapshot.runs).toHaveLength(1)
  })

  it('clear is refused while a run is active', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const reply = deferred<Response>()
    const fetch = vi.fn().mockReturnValueOnce(reply.promise)
    const agent = session(editorState.surface, fetch)
    const sending = agent.send({ text: 'Slow question' })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(agent.snapshot.status).toBe('running')
    const before = agent.snapshot.messages
    expect(await agent.clear()).toBe(false)
    expect(agent.snapshot.messages).toEqual(before)
    expect(agent.snapshot.status).toBe('running')
    await agent.stop()
    reply.resolve(response('Late'))
    await sending
    expect(await agent.clear()).toBe(true)
  })
})
