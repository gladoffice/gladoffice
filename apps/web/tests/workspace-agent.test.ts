// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import {
  MessageChannel as NodeMessageChannel,
  type MessagePort as NodeMessagePort,
} from 'node:worker_threads'
import { createEditorAgentEndpoint } from '../src/agent-endpoint'
import {
  createAgentOutputReservation,
  createAgentOutputReservationClient,
} from '../src/agent-output-reservation'
import { createAgentOutputDiscard } from '../src/agent-output-discard'
import { createAgentHostClient, createAgentHostServer } from '../src/agent-host-rpc'
import type { ShellToEditor } from '../src/protocol'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentSurface, EditorContext, EditorHandle } from '@gladoffice/platform'
const f = vi.hoisted(() => ({
  settings: {
    get: vi.fn(async (_key: string, fallback: unknown) => fallback),
    set: vi.fn(async () => {}),
  },
  autosave: {
    put: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    get: vi.fn(),
    list: vi.fn(async () => []),
  },
  files: {
    save: vi.fn(async (file: unknown) => file),
    export: vi.fn(),
    recent: vi.fn(async () => []),
    lastSaveResult: vi.fn(),
    get: vi.fn(async () => undefined),
  },
  confirm: vi.fn(async () => 'discard'),
}))
vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: { settings: f.settings, autosave: f.autosave, files: f.files },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/dialogs.svelte', () => ({
  askClose: f.confirm,
  askGesture: vi.fn(),
  askSaveGesture: vi.fn(),
}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({ prefetchEditor: vi.fn() }))
let workspace: typeof import('../src/lib/workspace.svelte')
let settings: typeof import('@gladoffice/ai-web/settings')
const handles: EditorHandle[] = []
const ports: NodeMessagePort[] = []
function loader(onContext?: (context: EditorContext) => void) {
  return async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext) => {
      onContext?.(context)
      const stamp = { sessionId: context.agentSessionId!, sourceGeneration: 1, revision: 'r1' }
      const state = { runId: '', status: 'active' as const, current: stamp, receipts: [] }
      const agent: AgentSurface = {
        inspect: vi.fn<AgentSurface['inspect']>(async () => ({
          ok: true,
          value: {
            contextId: 'context',
            stamp,
            manifest: {
              version: 1,
              domain: 'text',
              catalogRevision: '1',
              policyRevision: 1,
              tools: [
                {
                  tool: {
                    name: 'create',
                    description: 'Create output',
                    inputSchema: { type: 'object' },
                  },
                  effect: 'new-document',
                  undo: 'selective',
                },
              ],
              systemPrompt: 'Test tools',
            },
            document: '',
            selection: null,
          },
        })),
        setAccess: vi.fn<AgentSurface['setAccess']>(async () => ({ ok: true, value: [] })),
        beginRun: vi.fn<AgentSurface['beginRun']>(async (request) => ({
          ok: true,
          value: { ...state, runId: request.runId },
        })),
        execute: vi.fn<AgentSurface['execute']>(async () => ({
          ok: true,
          value: { execution: { output: '', summary: '' }, current: stamp, receipts: [] },
        })),
        endRun: vi.fn<AgentSurface['endRun']>(async (request) => ({
          ok: true,
          value: { ...state, runId: request.runId, status: request.outcome },
        })),
        queryRun: vi.fn<AgentSurface['queryRun']>(async (request) => ({
          ok: true,
          value: { ...state, runId: request.runId },
        })),
        undo: vi.fn<AgentSurface['undo']>(async () => ({
          ok: false,
          code: 'unsupported',
          message: 'Unused',
        })),
      }
      const handle = { agent, dispose: vi.fn(), save: vi.fn(), setAi: vi.fn() }
      handles.push(handle)
      return handle
    },
  })
}
beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  handles.length = 0
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  vi.stubGlobal('fetch', vi.fn())
  for (const key of [
    '__gladofficeAiSessionVault',
    '__gladofficeAiSessionRevision',
    '__gladofficeAiConfigurationListeners',
    '__gladofficeAiAccessListeners',
  ])
    delete (window as unknown as Record<string, unknown>)[key]
  workspace = await import('../src/lib/workspace.svelte')
  settings = await import('@gladoffice/ai-web/settings')
})
afterEach(async () => {
  for (const tab of [...workspace.workspace.tabs]) {
    tab.dirty = false
    await workspace.closeTab(tab)
  }
  for (const port of ports.splice(0)) port.close()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('workspace mounts mint identities and expose real isolated sessions without provider requests', async () => {
  const a = workspace.createTab('code'),
    b = workspace.createTab('code')
  let context: EditorContext | undefined
  await workspace.mountInPage(
    a,
    document.createElement('div'),
    loader((value) => {
      context = value
    }),
  )
  await workspace.mountInPage(b, document.createElement('div'), loader())
  await vi.waitFor(() => expect(a.agentSession).toBeDefined())
  await vi.waitFor(() => expect(b.agentSession).toBeDefined())
  expect(context?.agentSessionId).toBe(a.agentSessionId)
  expect(context?.agentHost).toBe(a.agentMount?.host)
  expect(a.agentSessionId).not.toBe(b.agentSessionId)
  expect(a.agentSession).not.toBe(b.agentSession)
  expect(fetch).not.toHaveBeenCalled()
})

it('workspace sessions get their own trusted attachment registry', async () => {
  const a = workspace.createTab('code'),
    b = workspace.createTab('code')
  await workspace.mountInPage(a, document.createElement('div'), loader())
  await workspace.mountInPage(b, document.createElement('div'), loader())
  await vi.waitFor(() => expect(a.agentSession).toBeDefined())
  await vi.waitFor(() => expect(b.agentSession).toBeDefined())
  const registry = a.agentMount!.attachments!
  expect(registry.sessionId).toBe(a.agentSessionId)
  expect(b.agentMount!.attachments).not.toBe(registry)
  const [file] = registry.register([new File(['notes'], 'notes.txt', { type: 'text/plain' })])
  expect(file.name).toBe('notes.txt')
  // The session owns the registry: disposing the tab closes it.
  await workspace.closeTab(a)
  expect(() => registry.register([new File(['x'], 'x.txt', { type: 'text/plain' })])).toThrow()
  expect(fetch).not.toHaveBeenCalled()
})

it('workspace forwards authoritative epochs independently from UI availability', async () => {
  const tab = workspace.createTab('code')
  await workspace.mountInPage(tab, document.createElement('div'), loader())
  await vi.waitFor(() => expect(tab.agentSession).toBeDefined())
  await settings.setConfiguration({
    provider: 'openai',
    model: 'test',
    apiKey: 'mock-a',
    remember: false,
  })
  const first = settings.getAgentAccess()
  await settings.setConfiguration({
    provider: 'openai',
    model: 'test',
    apiKey: 'mock-b',
    remember: false,
  })
  const second = settings.getAgentAccess()
  expect(first.available).toBe(true)
  expect(second.available).toBe(true)
  expect(second.generation).toBeGreaterThan(first.generation)
  await vi.waitFor(() => expect(handles[0].agent!.setAccess).toHaveBeenCalledWith(second))
  workspace.broadcast({ type: 'ai', available: false })
  expect(settings.getAgentAccess()).toEqual(second)
  expect(fetch).not.toHaveBeenCalled()
})

it('workspace deactivates the old tab and disposes its session before its editor', async () => {
  const tab = workspace.createTab('code')
  await workspace.mountInPage(tab, document.createElement('div'), loader())
  await vi.waitFor(() => expect(tab.agentSession).toBeDefined())
  const deactivate = vi.spyOn(tab.agentSession!, 'deactivate')
  const dispose = vi.spyOn(tab.agentSession!, 'dispose')
  workspace.activate('home')
  expect(deactivate).toHaveBeenCalledOnce()
  await workspace.closeTab(tab)
  expect(dispose).toHaveBeenCalledOnce()
  expect(handles[0].dispose).toHaveBeenCalledOnce()
  expect(dispose.mock.invocationCallOrder[0]).toBeLessThan(
    (handles[0].dispose as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0],
  )
})

it('workspace late direct mounts cannot revive a closed tab', async () => {
  const tab = workspace.createTab('code')
  let release!: () => void
  const load = loader()
  const pending = workspace.mountInPage(tab, document.createElement('div'), async () => {
    const module = await load()
    return {
      mountEditor: async (container, context) => {
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return module.mountEditor(container, context)
      },
    }
  })
  await vi.waitFor(() => expect(release).toBeDefined())
  await workspace.closeTab(tab)
  release()
  await pending
  expect(handles[0].dispose).toHaveBeenCalledOnce()
  expect(tab.mounted).toBe(false)
  expect(tab.agentSession).toBeUndefined()
})

async function publish() {
  await settings.setConfiguration({
    provider: 'openai',
    model: 'test',
    apiKey: 'mock',
    remember: false,
  })
  const source = workspace.createTab('code')
  let context!: EditorContext
  await workspace.mountInPage(
    source,
    document.createElement('div'),
    loader((value) => {
      context = value
    }),
  )
  await vi.waitFor(() => expect(source.agentSession).toBeDefined())
  const stamp = { sessionId: source.agentSessionId, sourceGeneration: 1, revision: 'r1' }
  let receipt: import('@gladoffice/platform').AgentOutputReceipt | undefined
  handles[0].agent!.execute = async (request) => {
    const result = await context.agentHost!.publishOutput({
      ...request,
      accessGeneration: settings.getAgentAccess().generation,
      file: {
        id: 'model-id',
        name: 'result.txt',
        bytes: new Uint8Array([65, 66]),
        mimeType: 'text/plain',
        lastModified: 1,
      },
    })
    if (!result.ok) return result
    receipt = result.value
    return {
      ok: true,
      value: {
        execution: { output: 'Created', summary: 'Created', mutated: true },
        current: stamp,
        receipts: [result.value],
      },
    }
  }
  const surface = source.agentMount!.surface
  await surface.beginRun({
    sessionId: source.agentSessionId,
    requestId: 'begin',
    runId: 'run',
    contextId: 'context',
    expected: stamp,
    policyRevision: 1,
    accessGeneration: settings.getAgentAccess().generation,
    attachmentIds: [],
  })
  const result = await surface.execute({
    sessionId: source.agentSessionId,
    requestId: 'execute',
    runId: 'run',
    operationId: 'output',
    expected: stamp,
    call: { id: 'call', name: 'create', input: {} },
  })
  expect(result).toMatchObject({ ok: true })
  const output = workspace.workspace.tabs.find((tab) => tab !== source)!
  return { source, output, context, receipt: receipt! }
}

it('workspace output adoption never saves exports recents or recovery and undo removes only its unsaved tab', async () => {
  const { source, output, context, receipt } = await publish()
  expect(output.file?.id).not.toBe('model-id')
  expect(output.file?.bytes).toEqual(new Uint8Array([65, 66]))
  expect(output.dirty).toBe(true)
  expect(workspace.workspace.active).toBe(source.id)
  expect(receipt.output.sessionId).toBe(output.agentSessionId)
  await workspace.autosave(output)
  expect(f.autosave.put).not.toHaveBeenCalled()
  expect(f.files.save).not.toHaveBeenCalled()
  expect(f.files.export).not.toHaveBeenCalled()
  expect(f.files.recent).not.toHaveBeenCalled()
  const prepared = await context.agentHost!.prepareOutputUndo({
    sessionId: source.agentSessionId,
    requestId: 'prepare',
    receiptIds: [receipt.id],
  })
  if (!prepared.ok) throw new Error('Expected output preflight')
  expect(
    await context.agentHost!.undoOutputs({
      sessionId: source.agentSessionId,
      requestId: 'undo',
      reservationId: prepared.value.reservationId,
    }),
  ).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(workspace.workspace.tabs).toEqual([source])
  expect(f.autosave.remove).not.toHaveBeenCalled()
  expect(f.confirm).not.toHaveBeenCalled()
})

it.each(['edited', 'saved', 'closed', 'remounted'] as const)(
  'workspace output undo preserves a target %s after preparation',
  async (change) => {
    const { source, output, context, receipt } = await publish()
    const prepared = await context.agentHost!.prepareOutputUndo({
      sessionId: source.agentSessionId,
      requestId: 'prepare',
      receiptIds: [receipt.id],
    })
    if (!prepared.ok) throw new Error('Expected output preflight')
    if (change === 'edited') output.generation++
    if (change === 'saved') {
      output.agentOutput = false
      output.saveVersion++
    }
    if (change === 'remounted') output.agentSessionId = crypto.randomUUID()
    if (change === 'closed') await workspace.closeTab(output)
    expect(
      await context.agentHost!.undoOutputs({
        sessionId: source.agentSessionId,
        requestId: 'undo',
        reservationId: prepared.value.reservationId,
      }),
    ).toMatchObject({ ok: true, value: { status: 'conflict', undoneReceiptIds: [] } })
    expect(workspace.workspace.tabs.includes(output)).toBe(change !== 'closed')
  },
)

it('explicit save adopts an agent output into ordinary file and recovery lifecycle', async () => {
  const { output } = await publish()
  await workspace.mountInPage(output, document.createElement('div'), loader())
  handles[1].save = vi.fn(async () => output.file!)
  expect(await workspace.saveTab(output)).toBe(true)
  expect(output.agentOutput).toBe(false)
  expect(output.saveVersion).toBe(1)
  expect(output.dirty).toBe(false)
  expect(f.files.save).toHaveBeenCalledOnce()
})

it('simultaneous close requests cannot remove a different tab', async () => {
  const first = workspace.createTab('code'),
    second = workspace.createTab('code')
  await workspace.mountInPage(first, document.createElement('div'), loader())
  await Promise.all([workspace.closeTab(first), workspace.closeTab(first)])
  expect(workspace.workspace.tabs).toEqual([second])
})

it('a superseded direct mount cannot revive its old identity or send changes into the new editor', async () => {
  const tab = workspace.createTab('code')
  let oldContext!: EditorContext, release!: () => void
  const load = loader((value) => {
    oldContext = value
  })
  const pending = workspace.mountInPage(tab, document.createElement('div'), async () => {
    const module = await load()
    return {
      mountEditor: async (container, context) => {
        const handle = await module.mountEditor(container, context)
        await new Promise<void>((resolve) => {
          release = resolve
        })
        return handle
      },
    }
  })
  await vi.waitFor(() => expect(release).toBeDefined())
  const oldId = tab.agentSessionId
  await workspace.mountInPage(tab, document.createElement('div'), loader())
  expect(tab.agentSessionId).not.toBe(oldId)
  oldContext.onDirty(true)
  expect(tab.dirty).toBe(false)
  release()
  await pending
  expect(handles[0].dispose).toHaveBeenCalledOnce()
  expect(handles[1].dispose).not.toHaveBeenCalled()
})

async function mountFrame(tab: import('../src/lib/workspace.svelte').Tab) {
  vi.stubGlobal('MessageChannel', NodeMessageChannel)
  const frame = document.createElement('iframe')
  document.body.append(frame)
  tab.frame = frame
  let port!: NodeMessagePort
  let handle!: EditorHandle
  let context!: EditorContext
  let endpoint!: ReturnType<typeof createEditorAgentEndpoint>
  let guard!: ReturnType<typeof createAgentOutputDiscard>
  let initialize!: Extract<ShellToEditor, { type: 'initialize' }>
  const state = {
    dropDiscard: false,
    dropReservations: false,
    discardedReplies: [] as unknown[],
    locked: false,
    mutations: 0,
    mutate() {
      if (this.locked) return false
      this.mutations++
      return true
    },
  }
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(
    (input: unknown, _origin?: unknown, transfers?: unknown) => {
      initialize = input as typeof initialize
      port = (transfers as unknown as NodeMessagePort[])[0]
      ports.push(port)
      const send = (message: import('../src/protocol').EditorToShell) => {
        if (message.type === 'agent-output-reserved' && state.dropReservations) return
        if (message.type === 'agent-output-discarded') {
          state.discardedReplies.push(message)
          if (state.dropDiscard) return
        }
        port.postMessage(message)
      }
      const host = createAgentHostClient({ sessionId: initialize.agentSessionId!, send })
      endpoint = createEditorAgentEndpoint({
        sessionId: initialize.agentSessionId,
        handle: () => handle,
        send,
        setAvailability() {},
      })
      const reservation = createAgentOutputReservation({
        sessionId: initialize.agentSessionId,
        send,
        reserve: () => handle?.reserveAgentOutput?.(),
      })
      guard = createAgentOutputDiscard({
        sessionId: initialize.agentSessionId,
        send,
        dispose() {
          endpoint.dispose()
          handle?.dispose()
        },
      })
      port.on('message', (data: ShellToEditor) => {
        if (
          reservation.receive(data) ||
          guard.receive(data) ||
          host.receive(data) ||
          endpoint.receive(data)
        )
          return
        if (data.type === 'ai') endpoint.setAi(data.available)
        else if (data.type === 'serialize')
          send({ type: 'serialized', requestId: data.requestId, file: tab.file! })
        else if (data.type === 'dispose') {
          reservation.dispose()
          guard.dispose()
          endpoint.dispose()
          host.dispose()
          port.close()
        }
      })
      void loader((value) => {
        context = value
      })().then(async (module) => {
        handle = await module.mountEditor(document.createElement('div'), {
          agentSessionId: initialize.agentSessionId,
          agentHost: host.host,
          platform: {} as EditorContext['platform'],
          lang: 'en',
          exportFile: async () => true,
          onDirty(dirty) {
            if (dirty) {
              guard.changed()
              reservation.changed()
            }
            send({ type: 'dirty', dirty })
          },
          onTitle() {},
        })
        endpoint.ready()
        send({ type: 'mounted' })
      })
    },
  )
  workspace.startWorkspace()
  window.dispatchEvent(
    new MessageEvent('message', {
      data: { type: 'ready' },
      origin: location.origin,
      source: frame.contentWindow,
    }),
  )
  await vi.waitFor(() => expect(tab.agentSession).toBeDefined())
  handle.reserveAgentOutput = async () => {
    state.locked = true
    return {
      ok: true,
      value: {
        release() {
          state.locked = false
        },
      },
    }
  }
  return { initialize, port, handle, context, endpoint, guard, state }
}

it('workspace iframe handshake binds an actual MessageChannel to its mount and forwards key-free access epochs', async () => {
  const tab = workspace.createTab('pdf')
  const frame = await mountFrame(tab)
  expect(frame.initialize.agentSessionId).toBe(tab.agentSessionId)
  expect(tab.mounted).toBe(true)
  await settings.setConfiguration({
    provider: 'openai',
    model: 'test',
    apiKey: 'mock',
    remember: false,
  })
  await vi.waitFor(() =>
    expect(frame.handle.agent!.setAccess).toHaveBeenCalledWith(settings.getAgentAccess()),
  )
  const context = await tab.agentSession!.inspect()
  expect(context).toMatchObject({ ok: true, value: { stamp: { sessionId: tab.agentSessionId } } })
  expect(fetch).not.toHaveBeenCalled()
  frame.context.agentHost!.requestAgent({
    sessionId: tab.agentSessionId,
    requestId: 'launch-frame',
    intent: 'compose',
    selectionId: 'selection',
  })
  await vi.waitFor(() =>
    expect(tab.agentLaunch).toMatchObject({ requestId: 'launch-frame', selectionId: 'selection' }),
  )
})

it('workspace refuses to close an iframe output whose local dirty notification is still in flight', async () => {
  const { source, output, context, receipt } = await publish()
  const frame = await mountFrame(output)
  const prepared = await context.agentHost!.prepareOutputUndo({
    sessionId: source.agentSessionId,
    requestId: 'prepare',
    receiptIds: [receipt.id],
  })
  if (!prepared.ok) throw new Error('Expected preflight')
  frame.guard.changed()
  expect(output.generation).toBe(0)
  const result = await context.agentHost!.undoOutputs({
    sessionId: source.agentSessionId,
    requestId: 'undo',
    reservationId: prepared.value.reservationId,
  })
  expect(result).toMatchObject({ ok: true, value: { status: 'conflict', undoneReceiptIds: [] } })
  expect(output.closed).toBe(false)
  expect(frame.handle.dispose).not.toHaveBeenCalled()
})

it('workspace removes an iframe output only after its editor acknowledges guarded discard', async () => {
  const { source, output, context, receipt } = await publish()
  const frame = await mountFrame(output)
  const prepared = await context.agentHost!.prepareOutputUndo({
    sessionId: source.agentSessionId,
    requestId: 'prepare',
    receiptIds: [receipt.id],
  })
  if (!prepared.ok) throw new Error('Expected preflight')
  const pending = context.agentHost!.undoOutputs({
    sessionId: source.agentSessionId,
    requestId: 'undo',
    reservationId: prepared.value.reservationId,
  })
  expect(output.closed).toBe(false)
  expect(await pending).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(frame.handle.dispose).toHaveBeenCalledOnce()
  expect(output.closed).toBe(true)
  expect(workspace.workspace.tabs).toEqual([source])
})

it('workspace keeps a discarded iframe for exact reconciliation when its first acknowledgement is lost', async () => {
  const { source, output, context, receipt } = await publish()
  const frame = await mountFrame(output)
  const prepared = await context.agentHost!.prepareOutputUndo({
    sessionId: source.agentSessionId,
    requestId: 'prepare',
    receiptIds: [receipt.id],
  })
  if (!prepared.ok) throw new Error('Expected preflight')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    frame.state.dropDiscard = true
    const request = {
      sessionId: source.agentSessionId,
      requestId: 'undo',
      reservationId: prepared.value.reservationId,
    }
    const pending = context.agentHost!.undoOutputs(request)
    await vi.waitFor(() => expect(frame.state.discardedReplies).toHaveLength(1))
    expect(frame.handle.dispose).toHaveBeenCalledOnce()
    expect(output.closed).toBe(false)
    await vi.advanceTimersByTimeAsync(30001)
    expect(await pending).toMatchObject({ ok: false, code: 'indeterminate' })
    expect(output.closed).toBe(false)
    frame.state.dropDiscard = false
    const retry = context.agentHost!.undoOutputs(request)
    await vi.waitFor(() => expect(frame.state.discardedReplies).toHaveLength(2))
    expect(await retry).toMatchObject({ ok: true, value: { status: 'undone' } })
    expect(frame.state.discardedReplies[0]).toEqual(frame.state.discardedReplies[1])
    expect(frame.handle.dispose).toHaveBeenCalledOnce()
    expect(output.closed).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('an output whose disk save succeeded but recovery failed cannot be discarded by undo', async () => {
  const { source, output, context, receipt } = await publish()
  await workspace.mountInPage(output, document.createElement('div'), loader())
  handles[1].save = vi.fn(async () => output.file!)
  const { SavePersistenceError } = await import('@gladoffice/platform')
  f.files.save.mockRejectedValueOnce(
    new SavePersistenceError(
      { file: output.file!, method: 'download', persistedLocally: false },
      new Error('Storage failed'),
    ),
  )
  expect(await workspace.saveTab(output)).toBe(false)
  expect(
    await context.agentHost!.prepareOutputUndo({
      sessionId: source.agentSessionId,
      requestId: 'prepare',
      receiptIds: [receipt.id],
    }),
  ).toMatchObject({ ok: false, code: 'conflict' })
  expect(output.closed).toBe(false)
})

it('a mount requested after a tab has closed never loads or creates a new session', async () => {
  const tab = workspace.createTab('code')
  await workspace.closeTab(tab)
  const load = vi.fn(loader())
  await workspace.mountInPage(tab, document.createElement('div'), load)
  expect(load).not.toHaveBeenCalled()
  expect(tab.agentMount).toBeUndefined()
  expect(tab.channel).toBeUndefined()
})

it('workspace atomically removes two reserved iframe outputs through real MessageChannels', async () => {
  const { source, output, context, receipt } = await publish()
  const result = await source.agentMount!.surface.execute({
    sessionId: source.agentSessionId,
    requestId: 'execute-2',
    runId: 'run',
    operationId: 'output-2',
    expected: receipt.source,
    call: { id: 'call-2', name: 'create', input: {} },
  })
  if (!result.ok) throw new Error('Expected second output')
  const second = workspace.workspace.tabs.find((tab) => tab !== source && tab !== output)!
  const firstFrame = await mountFrame(output),
    secondFrame = await mountFrame(second)
  const original = secondFrame.handle.reserveAgentOutput!
  let continuePrepare!: () => void
  secondFrame.handle.reserveAgentOutput = async () => {
    await new Promise<void>((resolve) => {
      continuePrepare = resolve
    })
    return original()
  }
  const prepared = await context.agentHost!.prepareOutputUndo({
    sessionId: source.agentSessionId,
    requestId: 'prepare-both',
    receiptIds: [receipt.id, result.value.receipts[0].id],
  })
  if (!prepared.ok) throw new Error('Expected multi-frame prepare')
  const request = {
    sessionId: source.agentSessionId,
    requestId: 'undo-both',
    reservationId: prepared.value.reservationId,
  }
  const pending = context.agentHost!.undoOutputs(request)
  await vi.waitFor(() => expect(continuePrepare).toBeDefined())
  expect(firstFrame.state.locked).toBe(true)
  expect(firstFrame.state.mutate()).toBe(false)
  expect(workspace.workspace.tabs).toContain(output)
  expect(workspace.workspace.tabs).toContain(second)
  const send = output.send.bind(output)
  const teardown = vi.spyOn(output, 'send').mockImplementation((message) => {
    if (message.type === 'dispose') {
      expect(workspace.workspace.tabs).not.toContain(output)
      expect(workspace.workspace.tabs).not.toContain(second)
      throw new Error('An editor teardown callback failed')
    }
    send(message)
  })
  const secondTeardown = vi.spyOn(second, 'send')
  continuePrepare()
  expect(await pending).toMatchObject({ ok: true, value: { status: 'undone' } })
  expect(teardown).toHaveBeenCalledWith({ type: 'dispose' })
  expect(secondTeardown).toHaveBeenCalledWith({ type: 'dispose' })
  expect(workspace.workspace.tabs).toEqual([source])
  expect(await context.agentHost!.undoOutputs(request)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  expect(f.files.save).not.toHaveBeenCalled()
})

it.each(['unsupported', 'saved', 'source-closed'] as const)(
  'multi-frame output undo preserves remaining outputs after %s during reservation',
  async (change) => {
    const { source, output, context, receipt } = await publish()
    const result = await source.agentMount!.surface.execute({
      sessionId: source.agentSessionId,
      requestId: 'execute-2',
      runId: 'run',
      operationId: 'output-2',
      expected: receipt.source,
      call: { id: 'call-2', name: 'create', input: {} },
    })
    if (!result.ok) throw new Error('Expected second output')
    const second = workspace.workspace.tabs.find((tab) => tab !== source && tab !== output)!
    const firstFrame = await mountFrame(output),
      secondFrame = await mountFrame(second)
    const original = secondFrame.handle.reserveAgentOutput!
    let continuePrepare!: () => void
    secondFrame.handle.reserveAgentOutput = async () => {
      await new Promise<void>((resolve) => {
        continuePrepare = resolve
      })
      return change === 'unsupported'
        ? { ok: false, code: 'unsupported', message: 'No lock' }
        : original()
    }
    const prepared = await context.agentHost!.prepareOutputUndo({
      sessionId: source.agentSessionId,
      requestId: 'prepare-both',
      receiptIds: [receipt.id, result.value.receipts[0].id],
    })
    if (!prepared.ok) throw new Error('Expected multi-frame prepare')
    const pending = context.agentHost!.undoOutputs({
      sessionId: source.agentSessionId,
      requestId: 'undo-both',
      reservationId: prepared.value.reservationId,
    })
    await vi.waitFor(() => expect(continuePrepare).toBeDefined())
    expect(firstFrame.state.locked).toBe(true)
    if (change === 'saved') expect(await workspace.saveTab(output)).toBe(true)
    if (change === 'source-closed') {
      source.dirty = false
      await workspace.closeTab(source)
    }
    continuePrepare()
    const reply = await pending
    expect(reply.ok && reply.value.status === 'undone').toBe(false)
    await vi.waitFor(() => expect(firstFrame.state.locked).toBe(false))
    await vi.waitFor(() => expect(secondFrame.state.locked).toBe(false))
    expect(workspace.workspace.tabs).toContain(output)
    expect(workspace.workspace.tabs).toContain(second)
    expect(firstFrame.state.mutate()).toBe(true)
  },
)

it('strong reservation queues output save until abort and never saves an output removed by commit', async () => {
  const { source, output, context, receipt } = await publish()
  const frame = await mountFrame(output)
  const prepared = await context.agentHost!.reserveOutputUndo!({
    sessionId: source.agentSessionId,
    requestId: 'strong',
    receiptIds: [receipt.id],
  })
  if (!prepared.ok) throw new Error('Expected strong reservation')
  expect(prepared.value.locked).toBe(true)
  let settled = false
  const save = workspace.saveTab(output).then((value) => {
    settled = true
    return value
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(settled).toBe(false)
  expect(f.files.save).not.toHaveBeenCalled()
  expect(frame.state.locked).toBe(true)
  const commit = {
    sessionId: source.agentSessionId,
    requestId: 'commit',
    reservationId: prepared.value.reservationId,
  }
  expect(await context.agentHost!.undoOutputs(commit)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  expect(await save).toBe(false)
  expect(f.files.save).not.toHaveBeenCalled()
  expect(await context.agentHost!.releaseOutputUndo!(commit)).toEqual({ ok: true, value: false })
})

it('strong reservation postpones source closure and releases queued commands after explicit abort', async () => {
  const { source, output, context, receipt } = await publish()
  const frame = await mountFrame(output)
  const prepared = await context.agentHost!.reserveOutputUndo!({
    sessionId: source.agentSessionId,
    requestId: 'strong',
    receiptIds: [receipt.id],
  })
  if (!prepared.ok) throw new Error('Expected strong reservation')
  const closing = workspace.closeTab(source)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(source.closed).toBe(false)
  expect(
    await context.agentHost!.releaseOutputUndo!({
      sessionId: source.agentSessionId,
      requestId: 'release',
      reservationId: prepared.value.reservationId,
    }),
  ).toEqual({ ok: true, value: true })
  await closing
  expect(source.closed).toBe(true)
  expect(output.closed).toBe(false)
  await vi.waitFor(() => expect(frame.state.locked).toBe(false))
})

it('another output-only undo cannot consume a direct target held by a strong reservation', async () => {
  const { source, output, context, receipt } = await publish()
  const prepared = await context.agentHost!.prepareOutputUndo({
    sessionId: source.agentSessionId,
    requestId: 'optimistic',
    receiptIds: [receipt.id],
  })
  if (!prepared.ok) throw new Error('Expected optimistic preparation')
  const strong = await context.agentHost!.reserveOutputUndo!({
    sessionId: source.agentSessionId,
    requestId: 'strong',
    receiptIds: [receipt.id],
  })
  if (!strong.ok) throw new Error('Expected strong reservation')
  expect(
    await context.agentHost!.undoOutputs({
      sessionId: source.agentSessionId,
      requestId: 'competing',
      reservationId: prepared.value.reservationId,
    }),
  ).toMatchObject({ ok: true, value: { status: 'conflict' } })
  expect(output.closed).toBe(false)
  expect(
    await context.agentHost!.releaseOutputUndo!({
      sessionId: source.agentSessionId,
      requestId: 'release',
      reservationId: strong.value.reservationId,
    }),
  ).toEqual({ ok: true, value: true })
})

it('strong reservation and commit reconcile lost acknowledgements through real host and editor channels', async () => {
  const { source, output, context, receipt } = await publish()
  const frame = await mountFrame(output)
  const channel = new NodeMessageChannel()
  ports.push(channel.port1, channel.port2)
  let drop = 'reserveOutputUndo'
  const server = createAgentHostServer({
    sessionId: source.agentSessionId,
    host: context.agentHost!,
    send: (message) => {
      if (message.method === drop) return
      channel.port2.postMessage(message)
    },
  })
  const client = createAgentHostClient({
    sessionId: source.agentSessionId,
    timeoutMs: 30,
    send: (message) => channel.port1.postMessage(message),
  })
  channel.port2.on('message', (value) => server.receive(value))
  channel.port1.on('message', (value) => client.receive(value))
  const request = {
    sessionId: source.agentSessionId,
    requestId: 'strong-rpc',
    receiptIds: [receipt.id],
  }
  try {
    expect(await client.host.reserveOutputUndo!(request)).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    expect(frame.state.locked).toBe(true)
    drop = ''
    const prepared = await client.host.reserveOutputUndo!(request)
    if (!prepared.ok) throw new Error('Expected exact reservation reconciliation')
    expect(prepared.value.locked).toBe(true)
    drop = 'undoOutputs'
    const commit = {
      sessionId: source.agentSessionId,
      requestId: 'commit-rpc',
      reservationId: prepared.value.reservationId,
    }
    expect(await client.host.undoOutputs(commit)).toMatchObject({
      ok: false,
      code: 'indeterminate',
    })
    expect(output.closed).toBe(true)
    drop = ''
    expect(await client.host.undoOutputs(commit)).toMatchObject({
      ok: true,
      value: { status: 'undone', undoneReceiptIds: [receipt.id] },
    })
    expect(await client.host.releaseOutputUndo!(commit)).toEqual({ ok: true, value: false })
  } finally {
    client.dispose()
    server.dispose()
  }
})

it('strong output commit keeps a queued source save blocked until private source release and finalization', async () => {
  const { source, output, context, receipt } = await publish()
  let privateSourceLocked = true
  handles[0].save = vi.fn(async () => {
    if (privateSourceLocked) throw new Error('Private source lock is still held')
    return { ...output.file!, id: 'source-file', name: 'source.txt' }
  })
  const prepared = await context.agentHost!.reserveOutputUndo!({
    sessionId: source.agentSessionId,
    requestId: 'strong',
    receiptIds: [receipt.id],
  })
  if (!prepared.ok) throw new Error('Expected strong reservation')
  const saving = workspace.saveTab(source)
  const commit = {
    sessionId: source.agentSessionId,
    requestId: 'commit',
    reservationId: prepared.value.reservationId,
  }
  expect(await context.agentHost!.undoOutputs(commit)).toMatchObject({
    ok: true,
    value: { status: 'undone' },
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(handles[0].save).not.toHaveBeenCalled()
  privateSourceLocked = false
  expect(await context.agentHost!.releaseOutputUndo!(commit)).toEqual({ ok: true, value: false })
  expect(await saving).toBe(true)
  expect(handles[0].save).toHaveBeenCalledOnce()
})

it('strong reservation keeps an unopened output unmounted until explicit abort', async () => {
  const { source, output, context, receipt } = await publish()
  const prepared = await context.agentHost!.reserveOutputUndo!({
    sessionId: source.agentSessionId,
    requestId: 'strong',
    receiptIds: [receipt.id],
  })
  if (!prepared.ok) throw new Error('Expected strong reservation')
  const load = vi.fn(loader())
  const mounting = workspace.mountInPage(output, document.createElement('div'), load)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(load).not.toHaveBeenCalled()
  expect(
    await context.agentHost!.releaseOutputUndo!({
      sessionId: source.agentSessionId,
      requestId: 'release',
      reservationId: prepared.value.reservationId,
    }),
  ).toEqual({ ok: true, value: true })
  await mounting
  expect(load).toHaveBeenCalledOnce()
})

it('workspace retains a failed acquisition cleanup lease and its shell barrier until exact reconciliation', async () => {
  const { source, output, context, receipt } = await publish()
  const frame = await mountFrame(output)
  output.outputReservations!.dispose()
  output.outputReservations = createAgentOutputReservationClient({
    sessionId: output.agentSessionId,
    expectedGeneration: 0,
    timeoutMs: 15,
    send: (message) => output.send(message),
  })
  let allowRelease = false
  const acquire = vi.fn(async () => {
    frame.state.locked = true
    return {
      ok: true as const,
      value: {
        release() {
          if (!allowRelease) throw new Error('Release failure')
          frame.state.locked = false
        },
      },
    }
  })
  frame.handle.reserveAgentOutput = acquire
  frame.state.dropReservations = true
  const request = {
    sessionId: source.agentSessionId,
    requestId: 'strong-failed-acquisition',
    receiptIds: [receipt.id],
  }
  const failed = await context.agentHost!.reserveOutputUndo!(request)
  expect(failed).toMatchObject({ ok: false, code: 'indeterminate' })
  expect(failed).not.toHaveProperty('cleanup')
  expect(frame.state.locked).toBe(true)
  expect(output.agentCommands.wait()).toBeDefined()
  const saving = workspace.saveTab(output)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(f.files.save).not.toHaveBeenCalled()
  allowRelease = true
  frame.state.dropReservations = false
  expect(await context.agentHost!.reserveOutputUndo!(request)).toMatchObject({
    ok: false,
    code: 'aborted',
  })
  expect(frame.state.locked).toBe(false)
  expect(acquire).toHaveBeenCalledOnce()
  expect(await saving).toBe(true)
  expect(output.closed).toBe(false)
})

/**
 * Mount an output in a real CodeMirror view holding the real Code & Text output
 * reservation, wired as apps/code/src/mount.svelte.ts wires it. (The shell test
 * project has no Svelte compiler for the editor's component.)
 */
async function mountCode(tab: import('../src/lib/workspace.svelte').Tab) {
  const { EditorView } = await import('@codemirror/view')
  const { createCodeOutputReservation } = await import('../../code/src/output-reservation')
  let view!: InstanceType<typeof EditorView>
  const container = document.body.appendChild(document.createElement('div'))
  await workspace.mountInPage(tab, container, async () => ({
    mountEditor: async (parent: HTMLElement, context: EditorContext) => {
      let edited = false
      view = new EditorView({
        parent,
        doc: new TextDecoder().decode(context.file!.bytes),
        extensions: EditorView.updateListener.of((update) => {
          if (!update.docChanged) return
          edited = true
          context.onDirty(true)
        }),
      })
      const reservation = createCodeOutputReservation({ view: () => view, edited: () => edited })
      return {
        reserveAgentOutput: async () => reservation.reserve(),
        async save() {
          reservation.assertWritable()
          return { ...context.file!, bytes: new TextEncoder().encode(view.state.doc.toString()) }
        },
        dispose() {
          reservation.dispose()
          view.destroy()
        },
      }
    },
  }))
  await vi.waitFor(() => expect(tab.mounted).toBe(true))
  return view
}
async function twoOutputs() {
  const published = await publish()
  const { source, output, context, receipt } = published
  const result = await source.agentMount!.surface.execute({
    sessionId: source.agentSessionId,
    requestId: 'execute-2',
    runId: 'run',
    operationId: 'output-2',
    expected: receipt.source,
    call: { id: 'call-2', name: 'create', input: {} },
  })
  if (!result.ok) throw new Error('Expected second output')
  const second = workspace.workspace.tabs.find((tab) => tab !== source && tab !== output)!
  return { ...published, second, context, receiptIds: [receipt.id, result.value.receipts[0].id] }
}

it('strong multi-output undo locks real mounted editors and removes every output in one shell turn', async () => {
  const { source, output, second, context, receiptIds } = await twoOutputs()
  const first = await mountCode(output),
    other = await mountCode(second)
  const prepared = await context.agentHost!.reserveOutputUndo!({
    sessionId: source.agentSessionId,
    requestId: 'strong-both',
    receiptIds,
  })
  if (!prepared.ok) throw new Error(prepared.message)
  for (const view of [first, other]) {
    expect(view.state.readOnly).toBe(true)
    view.dispatch({ changes: { from: 0, insert: 'late ' } })
    expect(view.state.doc.toString()).toBe('AB')
  }
  expect(output.generation).toBe(0)
  // A user save waits behind the strong barrier and never runs for a removed output.
  const save = workspace.saveTab(second)
  const commit = {
    sessionId: source.agentSessionId,
    requestId: 'commit-both',
    reservationId: prepared.value.reservationId,
  }
  expect(await context.agentHost!.undoOutputs(commit)).toMatchObject({
    ok: true,
    value: { status: 'undone', undoneReceiptIds: receiptIds },
  })
  expect(workspace.workspace.tabs).toEqual([source])
  expect(await save).toBe(false)
  expect(await context.agentHost!.releaseOutputUndo!(commit)).toEqual({ ok: true, value: false })
  expect(f.files.save).not.toHaveBeenCalled()
})

it('strong multi-output undo refuses an edited mounted output and releases the other editor', async () => {
  const { source, output, second, context, receiptIds } = await twoOutputs()
  const first = await mountCode(output),
    other = await mountCode(second)
  other.dispatch({ changes: { from: 0, insert: 'user ' } })
  expect(
    await context.agentHost!.reserveOutputUndo!({
      sessionId: source.agentSessionId,
      requestId: 'strong-edited',
      receiptIds,
    }),
  ).toMatchObject({ ok: false, code: 'conflict' })
  expect(workspace.workspace.tabs).toEqual([source, output, second])
  expect(first.state.readOnly).toBe(false)
  first.dispatch({ changes: { from: 0, insert: 'ok ' } })
  expect(first.state.doc.toString()).toBe('ok AB')
  expect(other.state.doc.toString()).toBe('user AB')
})

it('workspace releases the selection of a dropped launch', async () => {
  const a = workspace.createTab('code'),
    b = workspace.createTab('code')
  let context: EditorContext | undefined
  await workspace.mountInPage(
    a,
    document.createElement('div'),
    loader((value) => {
      context = value
    }),
  )
  await vi.waitFor(() => expect(a.agentSession).toBeDefined())
  const released = vi.fn()
  ;(handles.at(-1) as EditorHandle).releaseAgentSelection = released
  // Without a provider the host refuses the launch and the capture is released.
  context!.agentHost!.requestAgent({
    sessionId: a.agentSessionId,
    requestId: 'refused',
    intent: 'compose',
    selectionId: 'sel-refused',
  })
  expect(released).toHaveBeenCalledExactlyOnceWith('sel-refused')
  released.mockClear()
  await settings.setConfiguration({
    provider: 'openai',
    model: 'test',
    apiKey: 'mock',
    remember: false,
  })
  const launch = (requestId: string, selectionId?: string) =>
    context!.agentHost!.requestAgent({
      sessionId: a.agentSessionId,
      requestId,
      intent: 'compose',
      ...(selectionId ? { selectionId } : {}),
    })
  // A launch for an inactive tab is dropped and its capture released.
  workspace.activate(b.id, false)
  launch('inactive', 'sel-inactive')
  await vi.waitFor(() => expect(released).toHaveBeenCalledWith('sel-inactive'))
  expect(a.agentLaunch).toBeUndefined()
  // A newer unrouted launch replaces the older one, releasing it.
  workspace.activate(a.id, false)
  launch('first', 'sel-first')
  await vi.waitFor(() => expect(a.agentLaunch?.requestId).toBe('first'))
  launch('second', 'sel-second')
  await vi.waitFor(() => expect(a.agentLaunch?.requestId).toBe('second'))
  expect(released).toHaveBeenCalledWith('sel-first')
  // Switching tabs before the dock routes it drops and releases the pending launch.
  workspace.activate(b.id, false)
  expect(a.agentLaunch).toBeUndefined()
  expect(released).toHaveBeenCalledWith('sel-second')
  expect(released).toHaveBeenCalledTimes(3)
  expect(fetch).not.toHaveBeenCalled()
})

it('workspace OCR is off by default and set per session with the UI language', async () => {
  const { ocrLanguagesFor } = await import('../src/workspace-agent')
  expect(ocrLanguagesFor('en')).toEqual(['eng'])
  expect(ocrLanguagesFor('zh-TW')).toEqual(['chi_tra', 'eng'])
  expect(ocrLanguagesFor('ms')).toEqual(['msa', 'eng'])
  const a = workspace.createTab('code'),
    b = workspace.createTab('code')
  await workspace.mountInPage(a, document.createElement('div'), loader())
  await workspace.mountInPage(b, document.createElement('div'), loader())
  await vi.waitFor(() => expect(a.agentSession).toBeDefined())
  await vi.waitFor(() => expect(b.agentSession).toBeDefined())
  const image = () =>
    new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'scan.png', { type: 'image/png' })
  // An image needs the opt-in.
  expect(() => a.agentMount!.attachments!.register([image()])).toThrow(
    expect.objectContaining({ code: 'needsOcr' }),
  )
  a.agentMount!.setOcr(true)
  expect(a.agentMount!.attachments!.register([image()])[0]!.name).toBe('scan.png')
  // The other tab's session keeps its own choice.
  expect(() => b.agentMount!.attachments!.register([image()])).toThrow(
    expect.objectContaining({ code: 'needsOcr' }),
  )
  a.agentMount!.setOcr(false)
  expect(() => a.agentMount!.attachments!.register([image()])).toThrow()
  expect(fetch).not.toHaveBeenCalled()
})
