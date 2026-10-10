// SPDX-License-Identifier: Apache-2.0
import { MessageChannel } from 'node:worker_threads'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createAgentRpcClient,
  createAgentRpcServer,
  createDirectAgentSurface,
  type AgentRpcResponse,
} from '../../platform/src/agent-rpc'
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
function overPort(
  editorState: ReturnType<typeof editor>,
  drop: (message: AgentRpcResponse) => boolean = () => false,
  timeoutMs = 250,
) {
  const { port1, port2 } = new MessageChannel()
  const wire: unknown[] = []
  const server = createAgentRpcServer({
    sessionId: 'session',
    surface: () => editorState.surface,
    send: (message) => {
      wire.push(message)
      if (!drop(message)) port2.postMessage(message)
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
describe('session with real guarded direct and MessagePort surfaces', () => {
  it('runs and undoes through the direct endpoint after Forget without additional provider calls', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const direct = createDirectAgentSurface({
      sessionId: 'session',
      surface: () => editorState.surface,
    })
    cleanup.push(direct.dispose)
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response('', true))
      .mockResolvedValueOnce(response('Done'))
    const session = createAgentSession({ surface: direct.surface, sessionId: 'session', fetch })
    sessions.push(session)
    await session.inspect({ selectionId: 'captured' })
    expect(fetch).not.toHaveBeenCalled()
    const run = await session.send({ text: 'Append', selectionId: 'captured' })
    expect(run).toMatchObject({ accepted: true, outcome: 'finished' })
    expect(editorState.document()).toBe('base AI')
    await forgetConfiguration()
    expect(await session.undo({ runId: run.runId })).toMatchObject({
      ok: true,
      value: { status: 'undone' },
    })
    expect(editorState.document()).toBe('base')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('priority Stop reaches a prepared editor mutation over MessagePort and prevents commit', async () => {
    await setConfiguration(config)
    const editorState = editor()
    editorState.prepare.pending = deferred<void>()
    const { session, fetch, wire } = overPort(editorState)
    const sending = session.send({ text: 'Append' })
    await vi.waitFor(() => expect(editorState.surface.execute).toHaveBeenCalledOnce())
    const stopping = session.stop()
    await vi.waitFor(() => expect(editorState.surface.endRun).toHaveBeenCalledOnce())
    editorState.prepare.pending.resolve()
    await stopping
    expect(await sending).toMatchObject({ accepted: true, outcome: 'canceled', receipts: [] })
    expect(editorState.document()).toBe('base')
    expect(fetch).toHaveBeenCalledOnce()
    expect(JSON.stringify(wire)).not.toContain(config.apiKey)
  })
  it('cached lost undo acknowledgement reconciles one editor undo with the exact request ID', async () => {
    await setConfiguration(config)
    const editorState = editor()
    let dropped = false
    const { session, wire } = overPort(
      editorState,
      (message) => {
        if (message.method === 'undo' && !dropped) {
          dropped = true
          return true
        }
        return false
      },
      30,
    )
    const run = await session.send({ text: 'Append' })
    expect(await session.undo({ runId: run.runId })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    expect(session.snapshot.status).toBe('indeterminate')
    await session.reconcile()
    expect(session.snapshot.status).toBe('idle')
    expect(session.snapshot.undoneReceiptIds).toHaveLength(1)
    expect(editorState.surface.undo).toHaveBeenCalledOnce()
    const requests = wire.filter(
      (message) =>
        (message as { type: string; method: string }).type === 'agent-request' &&
        (message as { method: string }).method === 'undo',
    )
    expect(requests).toHaveLength(2)
    expect(requests[0]).toEqual(requests[1])
  })
  it('pending timed-out undo is reconciled without starting another mutation', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const gate = deferred<void>()
    const undo = vi.mocked(editorState.surface.undo).getMockImplementation()!
    vi.mocked(editorState.surface.undo).mockImplementationOnce(async (request) => {
      await gate.promise
      return undo(request)
    })
    const { session } = overPort(editorState, () => false, 30)
    const run = await session.send({ text: 'Append' })
    expect(await session.undo({ runId: run.runId })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    const reconciling = session.reconcile()
    gate.resolve()
    await reconciling
    expect(editorState.surface.undo).toHaveBeenCalledOnce()
    expect(session.snapshot.undoneReceiptIds).toHaveLength(1)
    expect(session.snapshot.status).toBe('idle')
  })
  it('an invoked begin with a lost reply is settled through the real endpoint', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const begin = vi.mocked(editorState.surface.beginRun).getMockImplementation()!
    vi.mocked(editorState.surface.beginRun).mockImplementationOnce(async (request) => {
      await begin(request)
      throw new Error('Lost begin acknowledgement')
    })
    const { session, fetch } = overPort(editorState)
    expect((await session.send({ text: 'Read' })).accepted).toBe(false)
    expect(editorState.surface.endRun).toHaveBeenCalledOnce()
    expect(fetch).not.toHaveBeenCalled()
    expect(session.snapshot.status).toBe('idle')
  })
})
