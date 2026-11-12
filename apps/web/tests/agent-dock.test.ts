// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { AgentLaunchRequest, Reply } from '@gladoffice/platform'
import type { AgentSession } from '@gladoffice/ai-web/agent-session'
import { createAgentPanelModel } from '@gladoffice/ai-web/agent-panel'
import { createAgentPanelLauncher } from '@gladoffice/ai-web/agent-panel-launch'
import { createAgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'
import { createAgentDockController, type AgentDockSource } from '../src/agent-dock'
import type { AgentEditQueuePort, AgentEditQueueSnapshot } from '@gladoffice/platform'
import { fakeSession } from './agent-dock-fixtures'

function fakeQueue() {
  let snapshot: AgentEditQueueSnapshot = {
    items: [{ id: 'q1', summary: 'Intro', instruction: 'Shorten', live: true }],
    maxItems: 10,
    maxInstructionLength: 500,
  }
  const listeners = new Set<(value: AgentEditQueueSnapshot) => void>()
  const port = {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (value: AgentEditQueueSnapshot) => void) {
      listeners.add(listener)
      listener(snapshot)
      return () => listeners.delete(listener)
    },
    locate: vi.fn(),
    editInstruction: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(() => {
      snapshot = { ...snapshot, items: [] }
      for (const listener of listeners) listener(snapshot)
    }),
    prepareBatch: vi.fn(async () => null),
    consume: vi.fn(),
    releaseBatch: vi.fn(),
  } satisfies AgentEditQueuePort
  return port
}

function setup(confirmClear?: (count: number) => Promise<boolean>) {
  const open = vi.fn<(tabId: string) => void>()
  const createLauncher = vi.fn(createAgentPanelLauncher)
  const controller = createAgentDockController({
    ...(confirmClear ? { confirmClear } : {}),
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
  it('the dock offers the visual controls only in Design and Slides tabs', () => {
    const { controller } = setup()
    const kinds = ['docs', 'sheets', 'pdf', 'design', 'slides', 'code', 'music', 'svg']
    controller.sync(
      kinds.map((kind) => source(kind, fakeSession(`s-${kind}`).session, { kind })),
      'docs',
    )
    const offered = kinds.filter((kind) => controller.model(kind)?.snapshot.review !== null)
    expect(offered).toEqual(['design', 'slides'])
  })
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

  it('one launcher per tab session routes editor launches', async () => {
    const { controller, open, createLauncher } = setup()
    const a = fakeSession('s-a')
    controller.sync([source('a', a.session)], 'a')
    const first = await controller.launch('a', compose('s-a', 'r1', 'sel-1'))
    expect(first).toEqual({ ok: true, value: { kind: 'composed' } })
    expect(open).toHaveBeenCalledWith('a')
    const model = controller.model('a')!
    expect(model.snapshot.queue.map((item) => item.selectionId)).toEqual(['sel-1'])
    expect(model.snapshot.activeId).toBe('r1')
    model.removeQueued('r1')
    a.session.inspect.mockClear()
    expect(await controller.launch('a', compose('s-a', 'r2', 'sel-2'))).toEqual(first)
    expect(createLauncher).toHaveBeenCalledTimes(1)
    expect(a.session.inspect).toHaveBeenCalledExactlyOnceWith({ selectionId: 'sel-2' })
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

  it('a launch whose tab becomes inactive while it inspects is refused', async () => {
    const { controller, open } = setup()
    const a = fakeSession('s-a')
    const b = fakeSession('s-b')
    const sources = [source('a', a.session), source('b', b.session)]
    controller.sync(sources, 'a')
    const inspect = a.session.inspect.getMockImplementation()!
    let release!: () => void
    a.session.inspect.mockImplementationOnce(async (options) => {
      await new Promise<void>((resolve) => (release = resolve))
      return inspect(options)
    })
    const pending = controller.launch('a', compose('s-a', 'r1', 'sel'))
    await vi.waitFor(() => expect(release).toBeDefined())
    controller.sync(sources, 'b')
    release()
    expect(await pending).toMatchObject({ ok: false, code: 'stale' })
    expect(controller.model('a')!.snapshot.queue).toEqual([])
    expect(open).not.toHaveBeenCalled()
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
    expect(model.snapshot.attachments).toEqual([{ id: expect.any(String), name: 'notes.txt' }])
    // An unsupported file is an explicit error, never a silent drop or a partial attach.
    await model.prepareAttachments([
      new File([new Uint8Array([0x50, 0x4b, 3, 4])], 'archive.zip', { type: 'application/zip' }),
    ])
    expect(model.snapshot.notice).toBe('attachmentFailed')
    expect(model.snapshot.attachments).toHaveLength(1)
    // A session without a registry offers no picker.
    const b = fakeSession('s-b')
    controller.sync(
      [source('a', a.session, { attachments: registry }), source('b', b.session)],
      'b',
    )
    expect(controller.model('b')!.snapshot.canAttach).toBe(false)
    expect(a.session.send).not.toHaveBeenCalled()
  })

  it('removing an attachment chip frees it in the tab session registry', async () => {
    const { controller } = setup()
    const a = fakeSession('s-a')
    const registry = createAgentAttachmentRegistry('s-a')
    const remove = vi.spyOn(registry, 'remove')
    controller.sync([source('a', a.session, { attachments: registry })], 'a')
    const model = controller.model('a')!
    await model.prepareAttachments([new File(['hello'], 'notes.txt', { type: 'text/plain' })])
    const [chip] = model.snapshot.attachments
    model.removeAttachment(chip!.id)
    expect(remove).toHaveBeenCalledExactlyOnceWith(chip!.id)
  })

  it('a failed launch releases its captured selection', async () => {
    const { controller } = setup()
    const a = fakeSession('s-a')
    const releaseSelection = vi.fn()
    controller.sync([source('a', a.session, { releaseSelection })], 'a')
    a.failInspect(true)
    expect((await controller.launch('a', compose('s-a', 'r1', 'sel-1'))).ok).toBe(false)
    expect(releaseSelection).toHaveBeenCalledExactlyOnceWith('sel-1')
    // A composed launch keeps its capture in the composer, unreleased.
    a.failInspect(false)
    expect((await controller.launch('a', compose('s-a', 'r2', 'sel-2'))).ok).toBe(true)
    expect(releaseSelection).toHaveBeenCalledTimes(1)
    // Removing the chip releases it.
    controller.model('a')!.removeQueued('r2')
    expect(releaseSelection).toHaveBeenLastCalledWith('sel-2')
  })

  it('New chat abandons the writer, releases queued selections and clears the session', async () => {
    const { controller } = setup()
    const a = fakeSession('s-a')
    const order: string[] = []
    const releaseSelection = vi.fn((id: string) => order.push(`release:${id}`))
    const abandonWriter = vi.fn(() => order.push('abandon'))
    a.session.clear.mockImplementation(async () => {
      order.push('clear')
      a.emit({ messages: [] })
      return true
    })
    controller.sync([source('a', a.session, { releaseSelection, abandonWriter })], 'a')
    await controller.launch('a', compose('s-a', 'r1', 'sel-1'))
    a.emit({ messages: [{ role: 'user', text: 'Earlier' }] })
    const model = controller.model('a')!
    model.setDraft('Keep this draft')
    expect(await controller.newChat('a')).toBe(true)
    expect(order).toEqual(['abandon', 'clear', 'release:sel-1'])
    expect(model.snapshot.session.messages).toEqual([])
    expect(model.snapshot.queue).toEqual([])
    expect(model.snapshot.draft).toBe('Keep this draft')
    expect(a.session.send).not.toHaveBeenCalled()
    expect(await controller.newChat('missing')).toBe(false)
  })

  it("a Docs tab's model drives the remote edit queue and confirms Clear", async () => {
    const answers = [false, true]
    const confirmClear = vi.fn(async () => answers.shift()!)
    const { controller } = setup(confirmClear)
    const a = fakeSession('s-a')
    const editQueue = fakeQueue()
    controller.sync([source('a', a.session, { editQueue })], 'a')
    const model = controller.model('a')!
    expect(model.snapshot.editQueue?.items.map((item) => item.id)).toEqual(['q1'])
    expect(model.snapshot.canClearQueue).toBe(true)
    await model.locateEditQueue('q1')
    expect(editQueue.locate).toHaveBeenCalledWith('q1')
    await model.clearEditQueue()
    expect(confirmClear).toHaveBeenCalledWith(1)
    expect(editQueue.clear).not.toHaveBeenCalled()
    await model.clearEditQueue()
    expect(editQueue.clear).toHaveBeenCalledOnce()
    expect(model.snapshot.editQueue?.items).toEqual([])
    // Tabs without an editor queue get none.
    const b = fakeSession('s-b')
    controller.sync([source('a', a.session, { editQueue }), source('b', b.session)], 'b')
    expect(controller.model('b')!.snapshot.editQueue).toBeNull()
  })

  it('the OCR toggle reaches only its own tab session', () => {
    const { controller } = setup()
    const a = fakeSession('s-a')
    const b = fakeSession('s-b')
    const setA = vi.fn()
    const setB = vi.fn()
    const registry = (id: string) => createAgentAttachmentRegistry(id)
    controller.sync(
      [
        source('a', a.session, { attachments: registry('s-a'), setOcr: setA }),
        source('b', b.session, { attachments: registry('s-b'), setOcr: setB }),
        source('c', fakeSession('s-c').session),
      ],
      'a',
    )
    const model = controller.model('a')!
    expect(model.snapshot.canOcr).toBe(true)
    expect(model.snapshot.ocrEnabled).toBe(false)
    model.setOcr(true)
    expect(setA).toHaveBeenCalledExactlyOnceWith(true)
    expect(setB).not.toHaveBeenCalled()
    expect(controller.model('b')!.snapshot.ocrEnabled).toBe(false)
    // Without an attachment registry there is nothing to recognize.
    expect(controller.model('c')!.snapshot.canOcr).toBe(false)
  })

  it('Music, Code and SVG tabs offer no OCR toggle', () => {
    const { controller } = setup()
    const registry = (id: string) => createAgentAttachmentRegistry(id)
    controller.sync(
      ['music', 'code', 'svg', 'slides'].map((kind) => ({
        ...source(kind, fakeSession(`s-${kind}`).session, {
          attachments: registry(`s-${kind}`),
          setOcr: vi.fn(),
        }),
        kind,
      })),
      'music',
    )
    expect(controller.model('music')!.snapshot.canOcr).toBe(false)
    expect(controller.model('code')!.snapshot.canOcr).toBe(false)
    expect(controller.model('svg')!.snapshot.canOcr).toBe(false)
    expect(controller.model('slides')!.snapshot.canOcr).toBe(true)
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
