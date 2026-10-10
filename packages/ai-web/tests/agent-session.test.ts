// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentContext, AgentSurface, Reply } from '@gladoffice/platform'
import { createAgentSession, type AgentSession } from '../src/agent-session'
import { forgetConfiguration, setConfiguration } from '../src/settings'
// The shared dependency graph links workspace packages to the root checkout.
// Resolve the actual loop under test from this worker checkout explicitly.
vi.mock('@gladoffice/agent-core', () => import('../../agent-core/src/index'))
const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }))
import { config, deferred, editor, response } from './agent-session-fixtures'
const sessions: AgentSession[] = []
function session(surface: AgentSurface, fetch: typeof globalThis.fetch, sessionId = 'session') {
  const value = createAgentSession({ surface, sessionId, fetch })
  sessions.push(value)
  return value
}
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
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response('', true))
      .mockResolvedValueOnce(response('Done'))
    const agent = session(editorState.surface, fetch)
    const result = await agent.send({
      text: 'Append',
      selectionId: 'saved-selection',
      attachments: [
        { id: 'attachment-1', name: 'photo.png', image: { base64: 'AA==', mime: 'image/png' } },
      ],
    })
    expect(result).toMatchObject({ accepted: true, outcome: 'finished', text: 'Done' })
    expect(editorState.document()).toBe('base AI')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(editorState.surface.beginRun).toHaveBeenCalledWith(
      expect.objectContaining({ attachmentIds: ['attachment-1'] }),
    )
    expect(agent.snapshot.context?.selection?.id).toBe('saved-selection')
    expect(agent.snapshot.receipts).toHaveLength(1)
    expect(agent.snapshot.messages[0]).toMatchObject({
      role: 'user',
      images: [{ base64: 'AA==', mime: 'image/png' }],
    })
    expect(JSON.stringify(agent.snapshot.messages)).toContain('attachment-1')
    expect(JSON.stringify(agent.snapshot.messages)).toContain('photo.png')
    expect(JSON.stringify(agent.snapshot)).not.toContain(config.apiKey)
    for (const method of [
      'inspect',
      'setAccess',
      'beginRun',
      'execute',
      'endRun',
      'verifyResponse',
    ] as const)
      expect(JSON.stringify(vi.mocked(editorState.surface[method]!).mock.calls)).not.toContain(
        config.apiKey,
      )
  })
  it('cancel reconciles an already committed edit from the authoritative ledger', async () => {
    await setConfiguration(config)
    const editorState = editor()
    editorState.acknowledgement.pending = deferred<void>()
    const fetch = vi.fn().mockResolvedValueOnce(response('', true))
    const agent = session(editorState.surface, fetch)
    const sending = agent.send({ text: 'Append' })
    await vi.waitFor(() => expect(editorState.document()).toBe('base AI'))
    const stopping = agent.stop()
    expect(agent.snapshot.status).toBe('stopping')
    let settled = false
    void stopping.then(() => {
      settled = true
    })
    await new Promise((done) => setTimeout(done, 0))
    expect(settled).toBe(false)
    editorState.acknowledgement.pending.resolve()
    await stopping
    expect(await sending).toMatchObject({ accepted: true, outcome: 'canceled' })
    expect(agent.snapshot.receipts).toHaveLength(1)
    expect(agent.snapshot.status).toBe('idle')
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('provider revocation cancels prepared tools before storage settles', async () => {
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
    expect(editorState.document()).toBe('base')
    expect(agent.snapshot.receipts).toEqual([])
    storage.resolve()
    await forgetting
  })
  it('an indeterminate end acknowledgement blocks Send until reconciliation succeeds', async () => {
    await setConfiguration(config)
    const editorState = editor()
    vi.mocked(editorState.surface.endRun)
      .mockReset()
      .mockImplementationOnce(async () => ({
        ok: false,
        code: 'indeterminate',
        message: config.apiKey,
      }))
    const fetch = vi.fn().mockResolvedValue(response('Done'))
    const agent = session(editorState.surface, fetch)
    const result = await agent.send({ text: 'Read' })
    expect(result.outcome).toBe('indeterminate')
    expect((await agent.send({ text: 'Do more' })).accepted).toBe(false)
    expect(fetch).toHaveBeenCalledOnce()
    vi.mocked(editorState.surface.queryRun).mockResolvedValueOnce({
      ok: true,
      value: {
        runId: result.runId,
        status: 'finished',
        current: editorState.stamp(),
        receipts: [],
      },
    })
    await agent.reconcile()
    expect(agent.snapshot.status).toBe('idle')
    expect(JSON.stringify(agent.snapshot)).not.toContain(config.apiKey)
  })
  it('a delayed response verifier cannot restart a revoked run', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const verification = deferred<Reply<string | null>>()
    vi.mocked(editorState.surface.verifyResponse!).mockReturnValueOnce(verification.promise)
    const fetch = vi.fn().mockResolvedValue(response('Claim'))
    const agent = session(editorState.surface, fetch)
    const sending = agent.send({ text: 'Read' })
    await vi.waitFor(() => expect(editorState.surface.verifyResponse).toHaveBeenCalledOnce())
    await forgetConfiguration()
    expect((await sending).outcome).toBe('canceled')
    verification.resolve({ ok: true, value: 'Do more work' })
    await new Promise((done) => setTimeout(done, 0))
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('two editor sessions retain isolated context, conversation and receipt history', async () => {
    await setConfiguration(config)
    const a = editor('a')
    const b = editor('b')
    const fetchA = vi
      .fn()
      .mockResolvedValueOnce(response('', true))
      .mockResolvedValueOnce(response('Changed A'))
    const fetchB = vi.fn().mockResolvedValue(response('Read B'))
    const sessionA = session(a.surface, fetchA, 'a')
    const sessionB = session(b.surface, fetchB, 'b')
    await sessionA.send({ text: 'Change A', selectionId: 'selection-a' })
    await sessionB.send({ text: 'Read B', selectionId: 'selection-b' })
    expect(sessionA.snapshot.receipts).toHaveLength(1)
    expect(sessionB.snapshot.receipts).toEqual([])
    expect(JSON.stringify(sessionB.snapshot.messages)).not.toContain('Change A')
    expect(sessionA.snapshot.context?.selection?.id).toBe('selection-a')
    expect(sessionB.snapshot.context?.selection?.id).toBe('selection-b')
  })
  it('undo remains available without a provider and delegates to the editor', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response('', true))
      .mockResolvedValueOnce(response('Done'))
    const agent = session(editorState.surface, fetch)
    const result = await agent.send({ text: 'Append' })
    await forgetConfiguration()
    expect(await agent.undo({ runId: result.runId })).toMatchObject({
      ok: true,
      value: { status: 'undone' },
    })
    expect(editorState.document()).toBe('base')
    expect(agent.snapshot.undoneReceiptIds).toHaveLength(1)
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
    vi.stubGlobal('__gladofficeAiSessionVault', undefined)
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
  it('a lost begin acknowledgement is reconciled before another run can start', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const begin = vi.mocked(editorState.surface.beginRun).getMockImplementation()!
    vi.mocked(editorState.surface.beginRun).mockImplementationOnce(async (request) => {
      await begin(request)
      throw new Error(config.apiKey)
    })
    const fetch = vi.fn()
    const agent = session(editorState.surface, fetch)
    const result = await agent.send({ text: 'Prepare' })
    expect(result.accepted).toBe(false)
    expect(editorState.surface.endRun).toHaveBeenCalledOnce()
    expect(fetch).not.toHaveBeenCalled()
    expect(agent.snapshot.status).toBe('idle')
  })
  it('a lost undo acknowledgement replays the exact undo request rather than querying the run', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response('', true))
      .mockResolvedValueOnce(response('Done'))
    const agent = session(editorState.surface, fetch)
    const run = await agent.send({ text: 'Append' })
    const undo = vi.mocked(editorState.surface.undo).getMockImplementation()!
    let receipt: Awaited<ReturnType<AgentSurface['undo']>>
    vi.mocked(editorState.surface.undo)
      .mockImplementationOnce(async (request) => {
        receipt = await undo(request)
        throw new Error('Lost acknowledgement')
      })
      .mockImplementationOnce(async () => receipt)
    expect(await agent.undo({ runId: run.runId })).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    expect(agent.snapshot.status).toBe('indeterminate')
    expect((await agent.send({ text: 'Wait' })).accepted).toBe(false)
    await agent.reconcile()
    expect(editorState.surface.queryRun).not.toHaveBeenCalled()
    expect(vi.mocked(editorState.surface.undo).mock.calls[1]![0]).toEqual(
      vi.mocked(editorState.surface.undo).mock.calls[0]![0],
    )
    expect(agent.snapshot.status).toBe('idle')
    expect(agent.snapshot.undoneReceiptIds).toHaveLength(1)
  })
  it('dispose waits for a pending explicit undo instead of claiming a settled editor', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response('', true))
      .mockResolvedValueOnce(response('Done'))
    const agent = session(editorState.surface, fetch)
    const run = await agent.send({ text: 'Append' })
    const gate = deferred<void>()
    const undo = vi.mocked(editorState.surface.undo).getMockImplementation()!
    vi.mocked(editorState.surface.undo).mockImplementationOnce(async (request) => {
      await gate.promise
      return undo(request)
    })
    const undoing = agent.undo({ runId: run.runId })
    await vi.waitFor(() => expect(editorState.surface.undo).toHaveBeenCalledOnce())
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
    vi.stubGlobal('__gladofficeAiSessionVault', undefined)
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
  it('reports cancellation from the authoritative end ledger even without a local Stop', async () => {
    await setConfiguration(config)
    const editorState = editor()
    const end = vi.mocked(editorState.surface.endRun).getMockImplementation()!
    vi.mocked(editorState.surface.endRun).mockImplementationOnce((request) =>
      end({ ...request, outcome: 'canceled' }),
    )
    const agent = session(editorState.surface, vi.fn().mockResolvedValue(response('Read')))
    expect((await agent.send({ text: 'Read' })).outcome).toBe('canceled')
  })
  it('coalesces concurrent reconciliation so a late duplicate cannot overwrite a newer run', async () => {
    await setConfiguration(config)
    const editorState = editor()
    vi.mocked(editorState.surface.endRun).mockResolvedValueOnce({
      ok: false,
      code: 'indeterminate',
      message: 'lost',
    })
    const agent = session(editorState.surface, vi.fn().mockResolvedValue(response('Read')))
    const result = await agent.send({ text: 'Read' })
    const pending = deferred<Reply<import('@gladoffice/platform').RunState>>()
    vi.mocked(editorState.surface.queryRun).mockReturnValueOnce(pending.promise)
    const first = agent.reconcile()
    const second = agent.reconcile()
    expect(editorState.surface.queryRun).toHaveBeenCalledOnce()
    pending.resolve({
      ok: true,
      value: {
        runId: result.runId,
        status: 'finished',
        current: editorState.stamp(),
        receipts: [],
      },
    })
    await first
    await second
    expect(agent.snapshot.status).toBe('idle')
  })
})
