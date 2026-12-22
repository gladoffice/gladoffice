// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentContext, AgentSurface, Reply } from '@gladoffice/platform'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
// The shared dependency graph links workspace packages to the root checkout.
// Resolve the actual loop under test from this worker checkout explicitly.
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, deferred, editor, response } from './agent-session-fixtures'
import { session as aiSession } from '../src/settings-session'
const sessions: AgentSession[] = []
function session(surface: AgentSurface, fetch: typeof globalThis.fetch, sessionId = 'session') {
  const value = createAgentSession({ surface, sessionId, fetch })
  sessions.push(value)
  return value
}
const appendThenDone = () =>
  vi.fn().mockResolvedValueOnce(response('', true)).mockResolvedValueOnce(response('Done'))
afterEach(async () => {
  for (const value of sessions.splice(0)) await value.dispose()
  store.set.mockReset()
  store.get.mockReset()
  vi.unstubAllGlobals()
  await forgetConfiguration()
})

describe('shared agent session with the real loop', () => {
  it('opening, inspecting, switching and configuring make no provider request', async () => {
    const editorState = editor()
    const fetch = vi.fn()
    const agent = session(editorState.surface, fetch)
    await agent.inspect({ selectionId: 'first' })
    await setConfiguration(config)
    await agent.deactivate()
    expect(fetch).not.toHaveBeenCalled()
    expect(agent.snapshot.context?.selection?.id).toBe('first')
    expect(agent.snapshot.access.available).toBe(true)
  })
  it('explicit Send runs the real AgentLoop with frozen selection and attachments', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = appendThenDone()
    const agent = session(editorState.surface, fetch)
    const result = await agent.send({
      text: 'Append',
      selectionId: 'saved-selection',
      attachments: [
        { id: 'attachment-1', name: 'photo.png', image: { base64: 'AA==', mime: 'image/png' } },
      ],
    })
    expect(result).toMatchObject({
      accepted: true,
      outcome: 'finished',
      text: 'Done',
      changes: ['Appended text'],
    })
    expect(editorState.document()).toBe('base AI')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(editorState.surface.beginRun).toHaveBeenCalledWith(
      expect.objectContaining({ selectionId: 'saved-selection', attachmentIds: ['attachment-1'] }),
    )
    expect(agent.snapshot.context?.selection?.id).toBe('saved-selection')
    expect(agent.snapshot.runs).toEqual([
      { runId: result.runId, changes: ['Appended text'], undone: false },
    ])
    expect(agent.snapshot.messages[0]).toMatchObject({
      role: 'user',
      images: [{ base64: 'AA==', mime: 'image/png' }],
    })
    expect(JSON.stringify(agent.snapshot.messages)).toContain('attachment-1')
    expect(JSON.stringify(agent.snapshot.messages)).toContain('photo.png')
  })
  it('provider keys never enter session state, editor calls or errors', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const agent = session(editorState.surface, appendThenDone())
    await agent.send({ text: 'Append' })
    expect(JSON.stringify(agent.snapshot)).not.toContain(config.apiKey)
    for (const method of ['inspect', 'beginRun', 'execute', 'endRun', 'verifyResponse'] as const)
      expect(JSON.stringify(vi.mocked(editorState.surface[method]!).mock.calls)).not.toContain(
        config.apiKey,
      )
  })
  it('Stop keeps the changes already made and lists them for undo', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = vi.fn().mockResolvedValueOnce(response('', true))
    const agent = session(editorState.surface, fetch)
    const execute = vi.mocked(editorState.surface.execute).getMockImplementation()!
    const gate = deferred<void>()
    vi.mocked(editorState.surface.execute).mockImplementationOnce(async (request) => {
      const reply = await execute(request)
      await gate.promise
      return reply
    })
    const sending = agent.send({ text: 'Append' })
    await vi.waitFor(() => expect(editorState.document()).toBe('base AI'))
    const stopping = agent.stop()
    expect(agent.snapshot.status).toBe('stopping')
    gate.resolve()
    await stopping
    const result = await sending
    expect(result).toMatchObject({ accepted: true, outcome: 'canceled' })
    expect(agent.snapshot.runs).toHaveLength(1)
    expect(agent.snapshot.status).toBe('idle')
    expect(editorState.surface.endRun).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledOnce()
    expect(await agent.undo(result.runId)).toEqual({ ok: true, value: 'undone' })
    expect(editorState.document()).toBe('base')
  })
  it('Stop ends the wait for a document still opening at once, and the wait shows as preparing', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = vi.fn()
    const agent = session(editorState.surface, fetch)
    vi.mocked(editorState.surface.inspect).mockImplementationOnce(() => new Promise(() => {}))
    const sending = agent.send({ text: 'Append' })
    await vi.waitFor(() => expect(editorState.surface.inspect).toHaveBeenCalledOnce())
    expect(agent.snapshot.status).toBe('preparing')
    await agent.stop()
    expect(await sending).toMatchObject({ accepted: false, outcome: 'canceled', error: null })
    expect(agent.snapshot).toMatchObject({ status: 'idle', stopped: true })
    expect(editorState.surface.beginRun).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })
  it('provider revocation stops the run before the next tool call', async () => {
    await setConfiguration(config)
    const editorState = editor()
    editorState.prepare.pending = deferred<void>()
    const fetch = vi.fn().mockResolvedValueOnce(response('', true))
    const agent = session(editorState.surface, fetch)
    const sending = agent.send({ text: 'Append' })
    await vi.waitFor(() => expect(editorState.surface.execute).toHaveBeenCalledOnce())
    const storage = deferred<void>()
    store.set.mockReturnValueOnce(storage.promise)
    const forgetting = forgetConfiguration()
    expect(agent.snapshot.access.available).toBe(false)
    expect(agent.snapshot.status).toBe('stopping')
    editorState.prepare.pending.resolve()
    expect((await sending).outcome).toBe('canceled')
    expect(fetch).toHaveBeenCalledOnce()
    storage.resolve()
    await forgetting
  })
  it('an editor that does not answer in time fails the call, and the run goes on', async () => {
    await setConfiguration(config)
    const editorState = editor()
    vi.mocked(editorState.surface.execute).mockResolvedValueOnce({
      ok: false,
      code: 'timeout',
      message: 'The editor did not respond.',
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response('', true))
      .mockResolvedValue(response('More'))
    const agent = session(editorState.surface, fetch)
    const result = await agent.send({ text: 'Append' })
    expect(result).toMatchObject({ outcome: 'finished', text: 'More' })
    expect(agent.snapshot.status).toBe('idle')
    expect(editorState.surface.endRun).toHaveBeenCalledOnce()
    // the model heard the editor was slow, never that the user stopped
    const second = String((fetch.mock.calls[1]![1] as RequestInit).body)
    expect(second).toContain('did not respond in time')
    expect(second).not.toContain('the user stopped')
    expect((await agent.send({ text: 'Again' })).accepted).toBe(true)
  })
  it('Undo run reports not-latest when a later edit came first', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const agent = session(editorState.surface, appendThenDone())
    const result = await agent.send({ text: 'Append' })
    editorState.editManually('base AI and mine')
    expect(await agent.undo(result.runId)).toEqual({ ok: true, value: 'not-latest' })
    expect(editorState.document()).toBe('base AI and mine')
    expect(agent.snapshot.runs[0]!.undone).toBe(false)
  })
  it('asynchronous verification cannot restart a canceled run', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const verification = deferred<Reply<string | null>>()
    vi.mocked(editorState.surface.verifyResponse!).mockReturnValueOnce(verification.promise)
    const fetch = vi.fn().mockResolvedValue(response('Claim'))
    const agent = session(editorState.surface, fetch)
    const sending = agent.send({ text: 'Read' })
    await vi.waitFor(() => expect(editorState.surface.verifyResponse).toHaveBeenCalledOnce())
    await forgetConfiguration()
    verification.resolve({ ok: true, value: 'Do more work' })
    expect((await sending).outcome).toBe('canceled')
    await new Promise((done) => setTimeout(done, 0))
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('two editor sessions keep separate context, history and runs', async () => {
    await setConfiguration(config)
    const a = editor()
    const b = editor()
    const fetchA = vi
      .fn()
      .mockResolvedValueOnce(response('', true))
      .mockResolvedValueOnce(response('Changed A'))
    const fetchB = vi.fn().mockResolvedValue(response('Read B'))
    const sessionA = session(a.surface, fetchA, 'a')
    const sessionB = session(b.surface, fetchB, 'b')
    await sessionA.send({ text: 'Change A', selectionId: 'selection-a' })
    await sessionB.send({ text: 'Read B', selectionId: 'selection-b' })
    expect(sessionA.snapshot.runs).toHaveLength(1)
    expect(sessionB.snapshot.runs).toEqual([])
    expect(JSON.stringify(sessionB.snapshot.messages)).not.toContain('Change A')
    expect(sessionA.snapshot.context?.selection?.id).toBe('selection-a')
    expect(sessionB.snapshot.context?.selection?.id).toBe('selection-b')
  })
  it('undo remains available without a provider and never saves', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = appendThenDone()
    const agent = session(editorState.surface, fetch)
    const result = await agent.send({ text: 'Append' })
    await forgetConfiguration()
    expect(await agent.undo(result.runId)).toEqual({ ok: true, value: 'undone' })
    expect(editorState.document()).toBe('base')
    expect(agent.snapshot.runs[0]!.undone).toBe(true)
    expect(await agent.undo(result.runId)).toEqual({ ok: true, value: 'gone' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('busy or unconfigured Send is rejected before acceptance without losing a draft', async () => {
    const editorState = editor()
    const fetch = vi.fn()
    const agent = session(editorState.surface, fetch)
    const result = await agent.send({ text: 'Keep this draft' })
    expect(result).toMatchObject({ accepted: false, outcome: 'error' })
    expect(agent.snapshot.messages).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })
  it('hydrates a remembered provider on open without a Send or request', async () => {
    aiSession.configuration = undefined
    store.get.mockResolvedValueOnce({ ...config, remember: true })
    const editorState = editor()
    const fetch = vi.fn()
    const agent = session(editorState.surface, fetch)
    await vi.waitFor(() => expect(agent.snapshot.access.available).toBe(true))
    expect(fetch).not.toHaveBeenCalled()
  })
  it('a synchronous Stop at the accepted running notification prevents the first request', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = vi.fn().mockResolvedValue(response('Should not run'))
    const agent = session(editorState.surface, fetch)
    agent.subscribe((snapshot) => {
      if (snapshot.status === 'running') void agent.stop()
    })
    const result = await agent.send({ text: 'Stop immediately' })
    expect(result.outcome).toBe('canceled')
    expect(fetch).not.toHaveBeenCalled()
    expect(editorState.surface.endRun).toHaveBeenCalledOnce()
  })
  it('a refused begin leaves no run and no provider request', async () => {
    await setConfiguration(config)
    const editorState = editor()
    vi.mocked(editorState.surface.beginRun).mockResolvedValueOnce({
      ok: false,
      code: 'busy',
      message: 'Another AI run is active in this editor.',
    })
    const fetch = vi.fn()
    const agent = session(editorState.surface, fetch)
    const result = await agent.send({ text: 'Prepare' })
    expect(result).toMatchObject({
      accepted: false,
      error: 'Another AI run is active in this editor.',
    })
    expect(editorState.surface.endRun).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    expect(agent.snapshot.status).toBe('idle')
  })
  it('dispose waits for a pending undo', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const agent = session(editorState.surface, appendThenDone())
    const run = await agent.send({ text: 'Append' })
    const gate = deferred<void>()
    const undo = vi.mocked(editorState.surface.undoRun).getMockImplementation()!
    vi.mocked(editorState.surface.undoRun).mockImplementationOnce(async (request) => {
      await gate.promise
      return undo(request)
    })
    const undoing = agent.undo(run.runId)
    await vi.waitFor(() => expect(editorState.surface.undoRun).toHaveBeenCalledOnce())
    expect(agent.snapshot.status).toBe('preparing')
    let disposed = false
    const disposing = agent.dispose().then(() => {
      disposed = true
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(disposed).toBe(false)
    gate.resolve()
    await undoing
    await disposing
    expect(agent.snapshot.status).toBe('disposed')
  })
  it('late context inspection cannot overwrite a newer captured selection', async () => {
    const editorState = editor()
    const gate = deferred<Reply<AgentContext>>()
    vi.mocked(editorState.surface.inspect).mockReturnValueOnce(gate.promise)
    const agent = session(editorState.surface, vi.fn())
    const old = agent.inspect({ selectionId: 'old' })
    await agent.inspect({ selectionId: 'new' })
    gate.resolve({ ok: true, value: editorState.context('old') })
    expect(await old).toMatchObject({ ok: false, code: 'stale' })
    expect(agent.snapshot.context?.selection?.id).toBe('new')
  })
  it('freezes caller-owned send inputs before any preparation awaits', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = vi.fn().mockResolvedValue(response('Read'))
    const agent = session(editorState.surface, fetch)
    const input = {
      text: 'Original',
      selectionId: 'original',
      attachments: [{ id: 'original-file', image: { mime: 'image/png', base64: 'AA==' } }],
    }
    const sending = agent.send(input)
    input.text = 'Changed'
    input.selectionId = 'changed'
    input.attachments[0]!.image.base64 = 'BB=='
    await sending
    expect(agent.snapshot.context?.selection?.id).toBe('original')
    expect(agent.snapshot.messages[0]).toMatchObject({ images: [{ base64: 'AA==' }] })
  })
  it('the first explicit Send can await fresh remembered access without being canceled', async () => {
    aiSession.configuration = undefined
    const saved = deferred<typeof config>()
    store.get.mockReturnValueOnce(saved.promise)
    const editorState = editor()
    const fetch = vi.fn().mockResolvedValue(response('First response'))
    const agent = session(editorState.surface, fetch)
    const sending = agent.send({ text: 'First Send' })
    saved.resolve({ ...config, remember: true })
    expect(await sending).toMatchObject({ accepted: true, outcome: 'finished' })
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('keeps batch display summaries separate from repeated model instructions and context', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => response('Read'))
    const agent = session(editorState.surface, fetch)
    for (const displayText of ['First queue summary', 'Second queue summary']) {
      await agent.send({
        text: 'Same trusted batch instruction',
        displayText,
        selectionId: 'batch-context',
        attachments: [{ id: 'image', image: { mime: 'image/png', base64: 'AA==' } }],
      })
    }
    expect(
      agent.snapshot
        .displayMessages!.filter((message) => message.role === 'user')
        .map((message) => message.text),
    ).toEqual(['First queue summary', 'Second queue summary'])
    expect(agent.snapshot.displayMessages![0]).toMatchObject({
      images: [{ mime: 'image/png', base64: 'AA==' }],
    })
    const secondRequest = JSON.parse(String(fetch.mock.calls[1]![1]!.body))
    expect(JSON.stringify(secondRequest)).not.toContain('queue summary')
    expect(JSON.stringify(secondRequest)).toContain('Same trusted batch instruction')
    expect(JSON.stringify(secondRequest)).toContain('captured batch-context')
    expect(JSON.stringify(agent.snapshot.messages)).not.toContain('queue summary')
  })
})
