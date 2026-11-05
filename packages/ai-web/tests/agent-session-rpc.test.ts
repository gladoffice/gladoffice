// SPDX-License-Identifier: Apache-2.0
import { MessageChannel } from 'node:worker_threads'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAgentRpcClient, createAgentRpcServer } from '../../platform/src/agent-rpc'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
import { config, deferred, editor, response } from './agent-session-fixtures'
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
const cleanup: Array<() => void> = []
const sessions: AgentSession[] = []
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose()
  for (const dispose of cleanup.splice(0)) dispose()
  store.get.mockReset()
  store.set.mockReset()
  await forgetConfiguration()
})
/** A session talking to the fake editor over a real MessagePort, like an iframe tab. */
function overPort(editorState: ReturnType<typeof editor>, timeoutMs = 250) {
  const { port1, port2 } = new MessageChannel()
  const wire: unknown[] = []
  const server = createAgentRpcServer({
    sessionId: 'session',
    surface: () => editorState.surface,
    send: (message) => {
      wire.push(message)
      port2.postMessage(message)
    },
  })
  const client = createAgentRpcClient({
    sessionId: 'session',
    timeoutMs,
    send: (message) => {
      wire.push(message)
      port1.postMessage(message)
    },
  })
  port1.on('message', (message) => client.receive(message))
  port2.on('message', (message) => server.receive(message))
  cleanup.push(() => {
    server.dispose()
    client.dispose()
    port1.close()
    port2.close()
  })
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response('', true))
    .mockResolvedValueOnce(response('Done'))
  const session = createAgentSession({ surface: client.surface, sessionId: 'session', fetch })
  sessions.push(session)
  return { session, fetch, client, server, wire }
}
describe('session over the MessagePort RPC', () => {
  it('runs and undoes over the port after Forget without additional provider calls', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const { session, fetch, wire } = overPort(editorState)
    await session.inspect({ selectionId: 'captured' })
    expect(fetch).not.toHaveBeenCalled()
    const run = await session.send({ text: 'Append', selectionId: 'captured' })
    expect(run).toMatchObject({ accepted: true, outcome: 'finished', changes: ['Appended text'] })
    expect(editorState.document()).toBe('base AI')
    await forgetConfiguration()
    expect(await session.undo(run.runId)).toEqual({ ok: true, value: 'undone' })
    expect(editorState.document()).toBe('base')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(wire)).not.toContain(config.apiKey)
  })
  it('Stop over the port ends the editor run and keeps the session usable', async () => {
    await setConfiguration(config)
    const editorState = editor()
    editorState.prepare.pending = deferred<void>()
    const { session, fetch } = overPort(editorState)
    const sending = session.send({ text: 'Append' })
    await vi.waitFor(() => expect(editorState.surface.execute).toHaveBeenCalledOnce())
    const stopping = session.stop()
    editorState.prepare.pending.resolve()
    await stopping
    expect(await sending).toMatchObject({ accepted: true, outcome: 'canceled' })
    expect(editorState.surface.endRun).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledOnce()
    expect(session.snapshot.status).toBe('idle')
  })
  it('a frame that never answers fails the call as slow, never as stopped', async () => {
    await setConfiguration(config)
    const editorState = editor()
    editorState.prepare.pending = deferred<void>()
    const { session, fetch } = overPort(editorState, 50)
    const result = await session.send({ text: 'Append' })
    expect(result).toMatchObject({ outcome: 'finished', text: 'Done' })
    expect(String(fetch.mock.calls[1]![1].body)).toContain('did not respond in time')
    expect(session.snapshot.status).toBe('idle')
  })
})
