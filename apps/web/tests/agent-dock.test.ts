// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { AgentContext, AgentLaunchRequest, Reply } from '@gladoffice/platform'
import type { AgentSession, AgentSessionSnapshot } from '@gladoffice/ai-web/agent-session'
import { createAgentPanelModel } from '@gladoffice/ai-web/agent-panel'
import { createAgentPanelLauncher } from '@gladoffice/ai-web/agent-panel-launch'
import { createAgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'
import { createAgentDockController, type AgentDockSource } from '../src/agent-dock'

function fakeSession(sessionId: string) {
  let generation = 1
  let inspectFails = false
  let snapshot: AgentSessionSnapshot = {
    status: 'idle',
    access: { available: true, generation: 1 },
    context: null,
    messages: [],
    receipts: [],
    current: null,
    runId: null,
    text: '',
    error: null,
    tools: [],
    undoneReceiptIds: [],
  }
  const listeners = new Set<(value: AgentSessionSnapshot) => void>()
  const emit = (next: Partial<AgentSessionSnapshot>) => {
    snapshot = { ...snapshot, ...next }
    for (const listener of listeners) listener(snapshot)
  }
  let contexts = 0
  const session = {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (value: AgentSessionSnapshot) => void) {
      listeners.add(listener)
      listener(snapshot)
      return () => listeners.delete(listener)
    },
    inspect: vi.fn<AgentSession['inspect']>(async (options = {}) => {
      if (inspectFails) return { ok: false, code: 'forbidden', message: 'Not ready' }
      const context: AgentContext = {
        contextId: `context-${++contexts}`,
        stamp: { sessionId, sourceGeneration: generation, revision: 'r1' },
        document: '',
        selection: options.selectionId
          ? { id: options.selectionId, summary: 'Captured words' }
          : null,
        manifest: {
          version: 1,
          domain: 'text',
          catalogRevision: '1',
          policyRevision: 1,
          tools: [],
          systemPrompt: '',
        },
      }
      emit({ context })
      return { ok: true, value: context }
    }),
    send: vi.fn<AgentSession['send']>(async () => ({
      accepted: false,
      runId: '',
      outcome: 'error',
      text: '',
      receipts: [],
      error: 'Rejected',
    })),
    stop: vi.fn(async () => {}),
    undo: vi.fn(),
    reconcile: vi.fn(async () => {}),
    deactivate: vi.fn(async () => {}),
    dispose: vi.fn(async () => {}),
  }
  return {
    session: session as unknown as AgentSession & typeof session,
    setGeneration(value: number) {
      generation = value
    },
    failInspect(value: boolean) {
      inspectFails = value
    },
  }
}

function setup() {
  const open = vi.fn<(tabId: string) => void>()
  const createLauncher = vi.fn(createAgentPanelLauncher)
  const controller = createAgentDockController({
    createModel: createAgentPanelModel,
    createLauncher,
    resolvePreset: (kind, id) =>
      kind === 'pdf' && id === 'pdf.summarize'
        ? { id, label: 'Summarize', prompt: 'Summarize the PDF.' }
        : undefined,
    open,
  })
  return { controller, open, createLauncher }
}
const source = (
  id: string,
  session: AgentSession | undefined,
  extra: Partial<AgentDockSource> = {},
): AgentDockSource => ({ id, kind: 'docs', sessionId: `s-${id}`, session, ...extra })
const compose = (sessionId: string, requestId: string, selectionId?: string) =>
  ({
    requestId,
    sessionId,
    intent: 'compose',
    ...(selectionId ? { selectionId } : {}),
  }) satisfies AgentLaunchRequest

describe('agent dock controller', () => {
  it('dock creates one model per session and disposes it when the session ends', () => {
    const { controller } = setup()
    const first = fakeSession('s-a')
    controller.sync([source('a', first.session)], 'a')
    const model = controller.model('a')
    expect(model).toBeDefined()
    controller.sync([source('a', first.session)], 'a')
    expect(controller.model('a')).toBe(model)
    // A remounted editor gets a new session: the old model never migrates.
    const second = fakeSession('s-a')
    controller.sync([source('a', second.session)], 'a')
    expect(model!.snapshot.disposed).toBe(true)
    const next = controller.model('a')
    expect(next).toBeDefined()
    expect(next).not.toBe(model)
    // Closing the tab removes its source.
    controller.sync([], 'home')
    expect(next!.snapshot.disposed).toBe(true)
    expect(controller.model('a')).toBeUndefined()
    expect(first.session.send).not.toHaveBeenCalled()
    expect(second.session.send).not.toHaveBeenCalled()
  })

  it('switching tabs deactivates the previous model and keeps each history', () => {
    const { controller } = setup()
    const a = fakeSession('s-a')
    const b = fakeSession('s-b')
    const sources = [source('a', a.session), source('b', b.session)]
    controller.sync(sources, 'a')
    controller.model('a')!.setDraft('Draft for A')
    expect(a.session.deactivate).not.toHaveBeenCalled()
    controller.sync(sources, 'b')
    expect(a.session.deactivate).toHaveBeenCalledTimes(1)
    expect(b.session.deactivate).not.toHaveBeenCalled()
    expect(controller.model('b')!.snapshot.draft).toBe('')
    controller.model('b')!.setDraft('Draft for B')
    controller.sync(sources, 'a')
    expect(controller.model('a')!.snapshot.draft).toBe('Draft for A')
    expect(controller.model('b')!.snapshot.draft).toBe('Draft for B')
    expect(controller.model('a')!.snapshot.disposed).toBe(false)
    expect(a.session.send).not.toHaveBeenCalled()
    expect(b.session.send).not.toHaveBeenCalled()
  })

  it('launch binds the inspected source generation and replaces a stale launcher', async () => {
    const { controller, open, createLauncher } = setup()
    const a = fakeSession('s-a')
    controller.sync([source('a', a.session)], 'a')
    const first = await controller.launch('a', compose('s-a', 'r1', 'sel-1'))
    expect(first).toEqual({ ok: true, value: { kind: 'composed' } })
    expect(open).toHaveBeenCalledWith('a')
    const model = controller.model('a')!
    expect(model.snapshot.queue.map((item) => item.selectionId)).toEqual(['sel-1'])
    expect(model.snapshot.activeId).toBe('r1')
    expect(createLauncher).toHaveBeenCalledTimes(1)
    expect(createLauncher.mock.calls[0][0].sourceGeneration).toBe(1)
    // An identical replay shares the first outcome without a second launcher.
    expect(await controller.launch('a', compose('s-a', 'r1', 'sel-1'))).toEqual(first)
    expect(createLauncher).toHaveBeenCalledTimes(1)
    a.setGeneration(2)
    const replaced = await controller.launch('a', compose('s-a', 'r2', 'sel-2'))
    expect(replaced).toEqual({ ok: true, value: { kind: 'composed' } })
    expect(createLauncher).toHaveBeenCalledTimes(2)
    expect(createLauncher.mock.calls[1][0].sourceGeneration).toBe(2)
    expect(a.session.send).not.toHaveBeenCalled()
  })

  it('launch failures leave the composer untouched and are reported once', async () => {
    const { controller, open } = setup()
    const a = fakeSession('s-a')
    const b = fakeSession('s-b')
    const sources = [source('a', a.session), source('b', b.session)]
    controller.sync(sources, 'a')
    const model = controller.model('a')!
    model.setDraft('Keep me')
    a.failInspect(true)
    const failed: Reply<unknown> = await controller.launch('a', compose('s-a', 'r1', 'sel'))
    expect(failed.ok).toBe(false)
    expect(model.snapshot.draft).toBe('Keep me')
    expect(model.snapshot.queue).toEqual([])
    // A background tab cannot open the dock.
    const background = await controller.launch('b', compose('s-b', 'r2', 'sel'))
    expect(background.ok).toBe(false)
    // A request for another session is rejected by the launcher.
    a.failInspect(false)
    const foreign = await controller.launch('a', compose('s-b', 'r3', 'sel'))
    expect(foreign.ok).toBe(false)
    expect(model.snapshot.draft).toBe('Keep me')
    expect(open).not.toHaveBeenCalled()
    // Unknown tabs fail without throwing.
    expect((await controller.launch('missing', compose('s-x', 'r4'))).ok).toBe(false)
  })

  it('send-preset resolves only trusted presets for the tab kind', async () => {
    const { controller } = setup()
    const a = fakeSession('s-a')
    controller.sync([source('a', a.session)], 'a')
    const unknown = await controller.launch('a', {
      requestId: 'p1',
      sessionId: 's-a',
      intent: 'send-preset',
      presetId: 'pdf.summarize',
    })
    // Docs has no PDF presets.
    expect(unknown.ok).toBe(false)
    expect(a.session.send).not.toHaveBeenCalled()
    const pdf = fakeSession('s-p')
    controller.sync([source('a', a.session), source('p', pdf.session, { kind: 'pdf' })], 'p')
    await controller.launch('p', {
      requestId: 'p2',
      sessionId: 's-p',
      intent: 'send-preset',
      presetId: 'pdf.summarize',
    })
    expect(pdf.session.send).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Summarize the PDF.' }),
    )
  })

  it('attachments register only picked files with the tab session registry', async () => {
    const { controller } = setup()
    const a = fakeSession('s-a')
    const registry = createAgentAttachmentRegistry('s-a')
    const register = vi.spyOn(registry, 'register')
    controller.sync([source('a', a.session, { attachments: registry })], 'a')
    const model = controller.model('a')!
    expect(model.snapshot.canAttach).toBe(true)
    await model.prepareAttachments([new File(['hello'], 'notes.txt', { type: 'text/plain' })])
    expect(register).toHaveBeenCalledTimes(1)
    expect(model.snapshot.attachments).toEqual([
      { id: expect.any(String), name: 'notes.txt' },
    ])
    // An unsupported file is an explicit error, never a silent drop or a partial attach.
    await model.prepareAttachments([
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'photo.png', { type: 'image/png' }),
    ])
    expect(model.snapshot.notice).toBe('attachmentFailed')
    expect(model.snapshot.attachments).toHaveLength(1)
    // A session without a registry offers no picker.
    const b = fakeSession('s-b')
    controller.sync([source('a', a.session, { attachments: registry }), source('b', b.session)], 'b')
    expect(controller.model('b')!.snapshot.canAttach).toBe(false)
    expect(a.session.send).not.toHaveBeenCalled()
  })

  it('dispose releases every model', () => {
    const { controller } = setup()
    const a = fakeSession('s-a')
    controller.sync([source('a', a.session)], 'a')
    const model = controller.model('a')!
    controller.dispose()
    expect(model.snapshot.disposed).toBe(true)
    expect(controller.model('a')).toBeUndefined()
  })
})
