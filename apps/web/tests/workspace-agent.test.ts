// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import {
  MessageChannel as NodeMessageChannel,
  type MessagePort as NodeMessagePort,
} from 'node:worker_threads'
import { createEditorAgentEndpoint } from '../src/agent-endpoint'
import { createAgentHostClient } from '../src/agent-host-rpc'
import type { ShellToEditor } from '../src/protocol'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentSurface, EditorContext, EditorHandle } from '@gladoffice/platform'
// The mounts import the session's modules lazily, in a test. Importing them here as well
// moves their first transform, which takes seconds on a busy machine, into collection,
// which has no time limit; each test then only evaluates them again.
import '@gladoffice/ai-web/agent-session'
import '@gladoffice/ai-web/agent-attachments'
import '../src/agent-writer-host'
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
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))
let workspace: typeof import('../src/lib/workspace.svelte')
let settings: typeof import('@gladoffice/ai-web/settings')
const handles: EditorHandle[] = []
const ports: NodeMessagePort[] = []
function loader(onContext?: (context: EditorContext) => void) {
  return async () => ({
    mountEditor: async (_container: HTMLElement, context: EditorContext) => {
      onContext?.(context)
      const agent: AgentSurface = {
        inspect: vi.fn<AgentSurface['inspect']>(async () => ({
          ok: true,
          value: {
            manifest: {
              domain: 'text',
              tools: [{ name: 'read', description: 'Read', inputSchema: { type: 'object' } }],
              systemPrompt: 'Test tools',
            },
            document: '',
            selection: null,
          },
        })),
        beginRun: vi.fn<AgentSurface['beginRun']>(async () => ({ ok: true, value: null })),
        execute: vi.fn<AgentSurface['execute']>(async () => ({
          ok: true,
          value: { output: '', summary: '' },
        })),
        endRun: vi.fn<AgentSurface['endRun']>(async () => ({ ok: true, value: null })),
        undoRun: vi.fn<AgentSurface['undoRun']>(async () => ({ ok: true, value: 'gone' })),
      }
      const handle = { agent, dispose: vi.fn(), save: vi.fn(), setAi: vi.fn() }
      handles.push(handle)
      return handle
    },
  })
}
/**
 * The tab's agent session once it exists. When the editor says it is ready, the mount
 * imports the session's modules lazily (src/workspace-agent.ts); the first test to do so
 * pays their first transform, which took over a second in a full run on a busy machine,
 * longer than vi.waitFor's 1 s. So wait for that announcement, then for the load itself,
 * never for a clock.
 */
async function sessionOf(tab: import('../src/lib/workspace.svelte').Tab) {
  await vi.waitFor(() => expect(tab.agentMount?.available).toBe(true))
  await tab.agentMount!.loading
  expect(tab.agentSession).toBeDefined()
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
  await sessionOf(a)
  await sessionOf(b)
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
  await sessionOf(a)
  await sessionOf(b)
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

it('workspace deactivates the old tab and disposes its session before its editor', async () => {
  const tab = workspace.createTab('code')
  await workspace.mountInPage(tab, document.createElement('div'), loader())
  await sessionOf(tab)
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
  let initialize!: Extract<ShellToEditor, { type: 'initialize' }>
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(
    (input: unknown, _origin?: unknown, transfers?: unknown) => {
      initialize = input as typeof initialize
      port = (transfers as unknown as NodeMessagePort[])[0]
      ports.push(port)
      const send = (message: import('../src/protocol').EditorToShell) => port.postMessage(message)
      const host = createAgentHostClient({ sessionId: initialize.agentSessionId!, send })
      endpoint = createEditorAgentEndpoint({
        sessionId: initialize.agentSessionId,
        handle: () => handle,
        send,
        setAvailability() {},
      })
      port.on('message', (data: ShellToEditor) => {
        if (host.receive(data) || endpoint.receive(data)) return
        if (data.type === 'ai') endpoint.setAi(data.available)
        else if (data.type === 'serialize')
          send({ type: 'serialized', requestId: data.requestId, file: tab.file! })
        else if (data.type === 'dispose') {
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
  await sessionOf(tab)
  return { initialize, port, handle, context, endpoint }
}

it('workspace iframe handshake binds an actual MessageChannel to its mount', async () => {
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
  const context = await tab.agentSession!.inspect()
  expect(context).toMatchObject({ ok: true, value: { manifest: { domain: 'text' } } })
  expect(frame.handle.agent!.inspect).toHaveBeenCalledOnce()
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

it('a mount requested after a tab has closed never loads or creates a new session', async () => {
  const tab = workspace.createTab('code')
  await workspace.closeTab(tab)
  const load = vi.fn(loader())
  await workspace.mountInPage(tab, document.createElement('div'), load)
  expect(load).not.toHaveBeenCalled()
  expect(tab.agentMount).toBeUndefined()
  expect(tab.channel).toBeUndefined()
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
  await sessionOf(a)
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
  const { ocrLanguagesFor } = await import('@gladoffice/i18n/ocr-languages')
  expect(ocrLanguagesFor('en')).toEqual(['eng'])
  expect(ocrLanguagesFor('zh-TW')).toEqual(['chi_tra', 'eng'])
  expect(ocrLanguagesFor('ms')).toEqual(['msa', 'eng'])
  const a = workspace.createTab('code'),
    b = workspace.createTab('code')
  await workspace.mountInPage(a, document.createElement('div'), loader())
  await workspace.mountInPage(b, document.createElement('div'), loader())
  await sessionOf(a)
  await sessionOf(b)
  const image = () =>
    new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'scan.png', { type: 'image/png' })
  // Pictures register with OCR off; the choice applies to the session's next Send.
  expect(a.agentMount!.attachments!.register([image()])[0]).toMatchObject({
    name: 'scan.png',
    picture: true,
  })
  const ocrAtSend = (tab: typeof a) => {
    const registry = tab.agentMount!.attachments!
    const [reference] = registry.register([image()])
    const capture = registry.capture(registry.sessionId, [reference!.id])
    const ocr = capture.ocr
    capture.dispose()
    registry.remove(reference!.id)
    return ocr
  }
  expect(ocrAtSend(a)).toBe(false)
  a.agentMount!.setOcr(true)
  expect(ocrAtSend(a)).toBe(true)
  // The other tab's session keeps its own choice.
  expect(ocrAtSend(b)).toBe(false)
  a.agentMount!.setOcr(false)
  expect(ocrAtSend(a)).toBe(false)
  expect(fetch).not.toHaveBeenCalled()
})

it('workspace mount exposes a remote edit queue and track port only when the editor announces them', async () => {
  const { createWorkspaceAgentMount } = await import('../src/workspace-agent')
  const mount = (sessionId: string) =>
    createWorkspaceAgentMount({
      sessionId,
      send: vi.fn(),
      alive: () => true,
      changed: vi.fn(),
      launch: vi.fn(),
      getLang: () => 'en',
    })
  const plain = mount('s-plain')
  plain.receive({ type: 'agent-ready', sessionId: 's-plain', available: true })
  expect(plain.editQueue).toBeUndefined()
  expect(plain.track).toBeUndefined()
  // Both exist as soon as agent-ready arrives, before the session (and so the dock's
  // model) is created, even if the editor's first track snapshot comes later.
  const docs = mount('s-docs')
  docs.receive({
    type: 'agent-ready',
    sessionId: 's-docs',
    available: true,
    queue: true,
    track: true,
  })
  expect(docs.session).toBeUndefined()
  expect(docs.editQueue).toBeDefined()
  expect(docs.track?.snapshot).toEqual({ track: false, forced: false })
  await Promise.all([plain.dispose(), docs.dispose()])
})
