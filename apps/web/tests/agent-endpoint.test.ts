// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import type { AgentSurface, EditorHandle } from '@gladoffice/platform'
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface'
import { createEditorAgentEndpoint, editorControlFor } from '../src/agent-endpoint'

// the command search's own behaviour is tested in @gladoffice/ui (command-search-assistant)
const assistant = { findControls: vi.fn(), showControl: vi.fn() }

function agent(): AgentSurface {
  const unsupported = async () =>
    ({ ok: false, code: 'unsupported', message: 'Not available' }) as const
  return {
    inspect: vi.fn<AgentSurface['inspect']>(async () => ({
      ok: true,
      value: {
        manifest: { domain: 'text', tools: [], systemPrompt: '' },
        document: '',
        selection: null,
      },
    })),
    beginRun: unsupported,
    execute: unsupported,
    endRun: unsupported,
    undoRun: unsupported,
  }
}
function handle(): EditorHandle {
  return { agent: agent(), setAi: vi.fn(), dispose: vi.fn(), save: vi.fn() }
}

it('editor endpoint forwards the latest AI availability when an asynchronous mount becomes ready', () => {
  const state: { current: EditorHandle | undefined } = { current: undefined }
  const send = vi.fn(),
    gate = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => state.current,
    send,
    setAvailability: gate,
  })
  endpoint.setAi(true)
  endpoint.setAi(false)
  state.current = handle()
  endpoint.ready()
  expect(gate.mock.calls).toEqual([[true], [false]])
  expect(state.current.setAi).toHaveBeenCalledExactlyOnceWith(false, true)
  expect(send).toHaveBeenCalledExactlyOnceWith({
    type: 'agent-ready',
    sessionId: 'mount-a',
    available: true,
  })
})

it('editor runtime forwards AI availability and disposes its agent endpoint first', () => {
  const current = handle(),
    gate = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send: vi.fn(),
    setAvailability: gate,
  })
  endpoint.setAi(true)
  endpoint.setAi(false)
  expect(current.setAi).toHaveBeenNthCalledWith(1, true, true)
  expect(current.setAi).toHaveBeenNthCalledWith(2, false, true)
  // whether the model reads pictures goes along (docs/spec/ai.md, Pictures)
  endpoint.setAi(true, false)
  expect(current.setAi).toHaveBeenNthCalledWith(3, true, false)
  expect(current.agent!.inspect).not.toHaveBeenCalled()
})

it('editor endpoint stops answering once disposed, before the owner disposes the editor', async () => {
  const current = handle(),
    send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send,
    setAvailability: vi.fn(),
  })
  endpoint.dispose()
  endpoint.receive({
    type: 'agent-request',
    sessionId: 'mount-a',
    requestId: 'late',
    method: 'inspect',
    args: {},
  })
  await new Promise((resolve) => setTimeout(resolve))
  expect(current.agent!.inspect).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it('editor endpoint reports absent surfaces', () => {
  const current = handle()
  delete current.agent
  const send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send,
    setAvailability: vi.fn(),
  })
  endpoint.ready()
  expect(send).toHaveBeenCalledWith({ type: 'agent-ready', sessionId: 'mount-a', available: false })
  expect(endpoint.receive({ type: 'focus' })).toBe(false)
})

it('editor endpoint handles typed agent requests only on its bound session', async () => {
  const current = handle(),
    send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send,
    setAvailability: vi.fn(),
  })
  expect(
    endpoint.receive({
      type: 'agent-request',
      sessionId: 'mount-b',
      requestId: 'inspect',
      method: 'inspect',
      args: {},
    }),
  ).toBe(true)
  expect(current.agent!.inspect).not.toHaveBeenCalled()
  endpoint.receive({
    type: 'agent-request',
    sessionId: 'mount-a',
    requestId: 'inspect',
    method: 'inspect',
    args: {},
  })
  await vi.waitFor(() =>
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'agent-response',
        requestId: 'inspect',
        reply: expect.objectContaining({ ok: true }),
      }),
    ),
  )
  expect(current.agent!.inspect).toHaveBeenCalledExactlyOnceWith({})
})

it('editor endpoint does not announce a late mount after disposal', () => {
  const state: { current: EditorHandle | undefined } = { current: undefined }
  const send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => state.current,
    send,
    setAvailability: vi.fn(),
  })
  endpoint.dispose()
  state.current = handle()
  endpoint.ready()
  endpoint.setAi(true)
  expect(send).not.toHaveBeenCalled()
  expect(state.current.setAi).not.toHaveBeenCalled()
})

it('endpoint routes queue requests and selection release to the editor handle', async () => {
  const listeners = new Set<(value: unknown) => void>()
  const queue = {
    snapshot: {
      items: [{ id: 'q1', summary: 'Intro', instruction: 'Shorten', live: true }],
      maxItems: 10,
      maxInstructionLength: 500,
    },
    subscribe: vi.fn((listener: (value: unknown) => void) => {
      listeners.add(listener)
      listener(queue.snapshot)
      return () => listeners.delete(listener)
    }),
    locate: vi.fn(),
    editInstruction: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    prepareBatch: vi.fn(async () => null),
    consume: vi.fn(),
    releaseBatch: vi.fn(),
  }
  const releaseAgentSelection = vi.fn()
  const current = { ...handle(), agentQueue: queue, releaseAgentSelection } as EditorHandle
  const send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send,
    setAvailability: vi.fn(),
  })
  // Requests before the editor is ready still reach its queue.
  endpoint.ready()
  expect(send).toHaveBeenCalledWith({
    type: 'agent-ready',
    sessionId: 'mount-a',
    available: true,
    queue: true,
  })
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'agent-queue-event', kind: 'snapshot' }),
  )
  expect(
    endpoint.receive({
      type: 'agent-queue-request',
      sessionId: 'mount-a',
      requestId: 'r1',
      action: 'locate',
      id: 'q1',
    }),
  ).toBe(true)
  await vi.waitFor(() =>
    expect(send).toHaveBeenCalledWith({
      type: 'agent-queue-event',
      sessionId: 'mount-a',
      kind: 'reply',
      requestId: 'r1',
      ok: true,
    }),
  )
  expect(queue.locate).toHaveBeenCalledWith('q1')
  expect(
    endpoint.receive({ type: 'agent-selection-release', sessionId: 'other', selectionId: 's' }),
  ).toBe(true)
  expect(releaseAgentSelection).not.toHaveBeenCalled()
  endpoint.receive({ type: 'agent-selection-release', sessionId: 'mount-a', selectionId: 'sel-1' })
  expect(releaseAgentSelection).toHaveBeenCalledExactlyOnceWith('sel-1')
  endpoint.dispose()
  expect(listeners.size).toBe(0)
  endpoint.receive({ type: 'agent-selection-release', sessionId: 'mount-a', selectionId: 'sel-2' })
  expect(releaseAgentSelection).toHaveBeenCalledTimes(1)
})

it('endpoint routes citation navigation and the track toggle to the editor handle', () => {
  const navigateAgentLink = vi.fn()
  let state = { track: false, forced: false }
  const listeners = new Set<(value: typeof state) => void>()
  const agentTrack = {
    get snapshot() {
      return state
    },
    subscribe: vi.fn((listener: (value: typeof state) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }),
    set: vi.fn(),
  }
  const current = { ...handle(), navigateAgentLink, agentTrack } as EditorHandle
  const send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send,
    setAvailability: vi.fn(),
  })
  endpoint.ready()
  expect(send).toHaveBeenCalledWith({
    type: 'agent-track',
    sessionId: 'mount-a',
    track: false,
    forced: false,
  })
  state = { track: true, forced: true }
  for (const listener of listeners) listener(state)
  for (const listener of listeners) listener(state)
  expect(send.mock.calls.filter(([message]) => message.type === 'agent-track')).toHaveLength(2)
  expect(
    endpoint.receive({ type: 'agent-navigate', sessionId: 'mount-a', href: 'docnav://block/3' }),
  ).toBe(true)
  expect(navigateAgentLink).toHaveBeenCalledExactlyOnceWith('docnav://block/3')
  for (const bad of [
    { type: 'agent-navigate', sessionId: 'other', href: 'docnav://block/3' },
    { type: 'agent-navigate', sessionId: 'mount-a', href: 'x'.repeat(600) },
    { type: 'agent-navigate', sessionId: 'mount-a', href: 'docnav://block/3', extra: 1 },
    { type: 'agent-track-set', sessionId: 'mount-a', track: 'yes' },
    { type: 'agent-track-set', sessionId: 'other', track: true },
  ])
    expect(endpoint.receive(bad)).toBe(true)
  expect(navigateAgentLink).toHaveBeenCalledOnce()
  expect(agentTrack.set).not.toHaveBeenCalled()
  endpoint.receive({ type: 'agent-track-set', sessionId: 'mount-a', track: false })
  endpoint.receive({ type: 'agent-track-set', sessionId: 'mount-a', track: null })
  expect(agentTrack.set.mock.calls).toEqual([[false], [null]])
  endpoint.dispose()
  expect(listeners.size).toBe(0)
  endpoint.receive({ type: 'agent-navigate', sessionId: 'mount-a', href: 'docnav://block/4' })
  expect(navigateAgentLink).toHaveBeenCalledOnce()
})

it('a page citation moves a PDF, Slides or Design editor through its navigate hook', () => {
  const navigate = vi.fn(() => true)
  const navigateAgentLink = vi.fn()
  const current = { ...handle(), navigate, navigateAgentLink } as EditorHandle
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send: vi.fn(),
    setAvailability: vi.fn(),
  })
  endpoint.receive({ type: 'agent-navigate', sessionId: 'mount-a', href: 'pagenav://3' })
  expect(navigate).toHaveBeenCalledExactlyOnceWith({ page: 3 })
  // anything else is the editor's own link to check, never a page move
  for (const href of ['pagenav://0', 'pagenav://3x', 'docnav://block/2'])
    endpoint.receive({ type: 'agent-navigate', sessionId: 'mount-a', href })
  expect(navigate).toHaveBeenCalledOnce()
  expect(navigateAgentLink.mock.calls).toEqual([
    ['pagenav://0'],
    ['pagenav://3x'],
    ['docnav://block/2'],
  ])
  endpoint.dispose()
})

it("editor endpoint sends an export hook's progress before its reply", async () => {
  const current: EditorHandle = {
    ...handle(),
    exportFormats: () => [{ id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' }],
    exportAs: vi.fn(async (_format, options) => {
      options?.onProgress?.({ done: 1, total: 2 })
      return {
        id: 'f',
        name: 'deck.pdf',
        bytes: new Uint8Array([37]),
        mimeType: 'application/pdf',
        lastModified: 1,
      }
    }),
  }
  const send = vi.fn()
  const endpoint = createEditorAgentEndpoint({
    sessionId: 'mount-a',
    handle: () => current,
    send,
    setAvailability: vi.fn(),
  })
  endpoint.receive({
    type: 'agent-request',
    sessionId: 'mount-a',
    requestId: 'export',
    method: 'exportAs',
    args: { format: 'pdf' },
  })
  await vi.waitFor(() =>
    expect(send.mock.calls.map(([message]) => message.type)).toEqual([
      'agent-progress',
      'agent-response',
    ]),
  )
  expect(send.mock.calls[0]![0]).toEqual({
    type: 'agent-progress',
    sessionId: 'mount-a',
    requestId: 'export',
    progress: { done: 1, total: 2 },
  })
})

it("editor endpoint answers an export hook's own failure with its message and leaves other errors to the RPC", async () => {
  const exportAs = vi.fn<NonNullable<EditorHandle['exportAs']>>(async () => {
    throw new AgentSurfaceError('busy', 'Another export is running.')
  })
  const control = editorControlFor(() => ({
    ...handle(),
    exportFormats: () => [{ id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' }],
    exportAs,
  }))
  expect(await control.exportAs({ format: 'pdf' })).toEqual({
    ok: false,
    code: 'busy',
    message: 'Another export is running.',
  })
  exportAs.mockRejectedValueOnce(new Error('internal detail'))
  await expect(control.exportAs({ format: 'pdf' })).rejects.toThrow('internal detail')
})

it("the editor endpoint answers findControls and showControl from the editor's quick access, and unsupported without one", async () => {
  // the answers themselves: packages/ui/tests/command-search-assistant.test.ts
  const bold = { id: 'home.bold', name: 'Bold', path: ['Home'], place: 'ribbon' as const }
  // the quick access drawn in the root keeps the search and loads the assistant's entry
  const group = { commandSearch: { assistant: async () => assistant } }
  const root = {
    querySelector: (selector: string) => (selector === '.gladoffice-quick-access' ? group : null),
  } as unknown as Node
  assistant.findControls.mockResolvedValue({ ok: true, value: [bold] })
  assistant.showControl.mockResolvedValue({ ok: true, value: { ...bold, shown: true } })
  const control = editorControlFor(handle, () => root)
  expect(await control.findControls!({ query: 'bold', limit: 3 })).toEqual({
    ok: true,
    value: [bold],
  })
  expect(assistant.findControls).toHaveBeenCalledWith(root, { query: 'bold', limit: 3 })
  expect(await control.showControl!({ id: 'home.bold' })).toMatchObject({ ok: true })
  expect(assistant.showControl).toHaveBeenCalledWith(root, { id: 'home.bold' })
  // a viewer (no quick access with a search) and a hidden editor (no root at all)
  const viewer = { querySelector: () => null } as unknown as Node
  for (const port of [editorControlFor(handle, () => viewer), editorControlFor(handle)]) {
    expect(await port.findControls!({ query: 'bold' })).toMatchObject({ code: 'unsupported' })
    expect(await port.showControl!({ id: 'home.bold' })).toMatchObject({ code: 'unsupported' })
  }
  expect(assistant.findControls).toHaveBeenCalledTimes(1)
})
