// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { undoDepth } from '@tiptap/pm/history'
import type { AgentStreamCallbacks, AgentTransport } from '@gladoffice/agent-core'
import type { AgentSession, AgentSessionSnapshot } from '@gladoffice/ai-web/agent-session'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import type { EditorContext, Reply } from '@gladoffice/platform'
import { createAgentWriterHost } from '../../web/src/agent-writer-host'
import { createAgentWriterClient } from '../../web/src/agent-writer-rpc'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { createDocsAgentMount } from '../src/renderer/ai/mount-controller.svelte'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }
const disposals: Array<() => void> = []
beforeEach(() => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null))
afterEach(() => {
  disposals
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.restoreAllMocks()
})
const value = <T>(reply: Reply<T>): T => {
  expect(reply.ok).toBe(true)
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}
const SESSION = 'writer-mount'

async function fixture(options: { writer?: boolean } = {}) {
  const api = new Proxy(
    {
      consumePendingOpenDocx: async () => null,
      consumeNewBlankDoc: async () => true,
      consumeAiDocContent: async () => null,
      getSystemLocale: async () => 'en',
    } as unknown as DesktopApi,
    {
      get(target, key) {
        return key in target
          ? Reflect.get(target, key)
          : String(key).startsWith('on')
            ? () => () => {}
            : vi.fn(async () => null)
      },
    },
  )
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  const release = runtimeRoot(() => {
    controller = createDocumentController({ host: api, lang: () => 'en', root: () => target })
    controller.editor.unmount()
    controller.editor.mount(target)
  })
  disposals.push(() => {
    release()
    target.remove()
  })
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  controller.editor.setOptions({
    editorProps: { ...controller.editor.options.editorProps, handleScrollToSelection: () => true },
  })
  controller.editor.commands.setContent({
    type: 'doc',
    content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Original words.' }] }],
  })
  flushSync()

  // The trusted shell half: a fake running session and a scripted provider stream.
  let snapshot = { status: 'running', runId: '' } as AgentSessionSnapshot
  const sessionListeners = new Set<(value: AgentSessionSnapshot) => void>()
  const session = {
    get snapshot() {
      return snapshot
    },
    subscribe(listener: (value: AgentSessionSnapshot) => void) {
      sessionListeners.add(listener)
      listener(snapshot)
      return () => sessionListeners.delete(listener)
    },
  } as unknown as AgentSession
  const streams: AgentStreamCallbacks[] = []
  const cancel = vi.fn()
  const transport: AgentTransport = {
    stream(_request, callbacks) {
      streams.push(callbacks)
      return { cancel }
    },
  }
  const editorSide: { receive?(message: unknown): boolean } = {}
  const host = createAgentWriterHost({
    sessionId: SESSION,
    send: (message) => queueMicrotask(() => editorSide.receive?.(structuredClone(message))),
    session: () => session,
    getLang: () => 'en',
    access: () => ({ generation: 1, available: true }),
    onAccessChange: () => () => {},
    createTransport: () => transport,
  })
  const client = createAgentWriterClient({
    sessionId: SESSION,
    send: (message) => queueMicrotask(() => host.receive(structuredClone(message))),
  })
  editorSide.receive = client.receive
  disposals.push(
    () => client.dispose(),
    () => host.dispose(),
  )
  const context = {
    agentSessionId: SESSION,
    ...(options.writer === false ? {} : { agentWriter: client.port }),
  } as EditorContext
  const binding = createDocsAgentMount(controller, context)!
  disposals.push(() => binding.dispose())
  flushSync()
  let sequence = 0
  const request = () => ({ sessionId: SESSION, requestId: `request-${++sequence}` })
  const begin = async () => {
    const captured = value(await binding.surface.inspect(request()))
    value(await binding.surface.setAccess({ generation: 1, available: true }))
    const runId = `run-${++sequence}`
    snapshot = { ...snapshot, status: 'running', runId }
    value(
      await binding.surface.beginRun({
        ...request(),
        runId,
        contextId: captured.contextId,
        expected: captured.stamp,
        policyRevision: captured.manifest.policyRevision,
        accessGeneration: 1,
        attachmentIds: [],
      }),
    )
    return { ...captured, runId }
  }
  const write = async (input: Record<string, unknown> = { afterBlockIndex: 0 }) => {
    const run = await begin()
    const pending = binding.surface.execute({
      ...request(),
      runId: run.runId,
      operationId: `write-${sequence}`,
      expected: run.stamp,
      call: { id: 'write', name: 'write_document', input: { plan: 'One paragraph', ...input } },
    })
    await vi.waitFor(() => expect(streams).toHaveLength(1))
    return { run, pending }
  }
  const texts = () => {
    const values: string[] = []
    controller.editor.state.doc.forEach((node) => values.push(node.textContent))
    return values
  }
  return {
    controller,
    binding,
    request,
    begin,
    write,
    texts,
    cancel,
    get stream() {
      return streams.at(-1)!
    },
    setSession(next: Partial<AgentSessionSnapshot>) {
      snapshot = { ...snapshot, ...next }
      for (const listener of [...sessionListeners]) listener(snapshot)
    },
  }
}

it('the production mount advertises write_document only with a writer port', async () => {
  const tools = async (f: Awaited<ReturnType<typeof fixture>>) =>
    value(await f.binding.surface.inspect(f.request())).manifest.tools.map(({ tool }) => tool.name)
  const without = await fixture({ writer: false })
  expect(await tools(without)).not.toContain('write_document')
  const f = await fixture()
  expect(f.binding.writer).toBeDefined()
  expect(await tools(f)).toContain('write_document')
  f.controller.setReadMode(true)
  flushSync()
  expect(await tools(f)).not.toContain('write_document')
})

it('a mounted write streams a visible live draft and installs one undoable edit', async () => {
  const f = await fixture()
  const depth = undoDepth(f.controller.editor.state)
  const { pending } = await f.write()
  f.stream.onDelta('<p>Live draft</p>')
  await vi.waitFor(() => expect(f.texts()).toEqual(['Original words.', 'Live draft']))
  expect(f.binding.writer!.view).toMatchObject({ status: 'writing', blocks: 1 })
  expect(undoDepth(f.controller.editor.state)).toBe(depth)
  f.stream.onDelta('<p>Second</p>')
  f.stream.onDone()
  const result = value(await pending)
  expect(result.execution.mutated).toBe(true)
  expect(result.receipts).toHaveLength(1)
  expect(f.texts()).toEqual(['Original words.', 'Live draft', 'Second'])
  expect(f.binding.writer!.view.status).toBe('idle')
  expect(undoDepth(f.controller.editor.state)).toBe(depth + 1)
  expect(f.controller.editor.commands.undo()).toBe(true)
  expect(f.texts()).toEqual(['Original words.'])
})

it('Stop then Keep adopts the partial through the guarded surface', async () => {
  const f = await fixture()
  const { pending } = await f.write()
  f.stream.onDelta('<p>Kept part</p>')
  await vi.waitFor(() => expect(f.texts()).toContain('Kept part'))
  f.binding.writer!.stop()
  await vi.waitFor(() =>
    expect(f.binding.writer!.view).toMatchObject({ status: 'partial', blocks: 1 }),
  )
  expect(f.cancel).toHaveBeenCalledTimes(1)
  expect(f.texts()).toEqual(['Original words.', 'Kept part'])
  expect(await f.binding.writer!.decide(true)).toBe(true)
  const result = value(await pending)
  expect(result.execution).toMatchObject({
    mutated: true,
    output: expect.stringContaining('INCOMPLETE'),
  })
  expect(f.texts()).toEqual(['Original words.', 'Kept part'])
  expect(f.controller.editor.commands.undo()).toBe(true)
  expect(f.texts()).toEqual(['Original words.'])
})

it('Stop then Discard leaves the document unchanged', async () => {
  const f = await fixture()
  const before = f.controller.editor.state.doc
  const depth = undoDepth(f.controller.editor.state)
  const { pending } = await f.write()
  f.stream.onDelta('<p>Dropped part</p>')
  await vi.waitFor(() => expect(f.texts()).toContain('Dropped part'))
  f.binding.writer!.stop()
  await vi.waitFor(() => expect(f.binding.writer!.view.status).toBe('partial'))
  expect(await f.binding.writer!.decide(false)).toBe(true)
  const result = value(await pending)
  expect(result.execution.mutated).toBe(false)
  expect(f.controller.editor.state.doc.eq(before)).toBe(true)
  expect(undoDepth(f.controller.editor.state)).toBe(depth)
  expect(f.binding.writer!.view.status).toBe('idle')
})

it.each(['endRun', 'session stop', 'read only', 'dispose'] as const)(
  'canceling the run mid-stream removes the draft without late application: %s',
  async (kind) => {
    const f = await fixture()
    const before = f.controller.editor.state.doc
    const { run, pending } = await f.write()
    f.stream.onDelta('<p>Never landed</p>')
    await vi.waitFor(() => expect(f.texts()).toContain('Never landed'))
    if (kind === 'endRun')
      await f.binding.surface.endRun({ ...f.request(), runId: run.runId, outcome: 'canceled' })
    else if (kind === 'session stop') f.setSession({ status: 'stopping' })
    else if (kind === 'read only') {
      f.controller.setReadMode(true)
      flushSync()
    } else f.binding.dispose()
    const reply = await pending
    // A shell-side stop fails the tool call; the editor run is then ended by the loop.
    if (kind === 'session stop')
      expect(reply).toMatchObject({ ok: true, value: { execution: { mutated: false } } })
    else expect(reply.ok).toBe(false)
    expect(f.controller.editor.state.doc.eq(before)).toBe(true)
    expect(f.binding.writer!.view.status).toBe('idle')
    await vi.waitFor(() => expect(f.cancel).toHaveBeenCalled())
    f.stream.onDelta('<p>Too late</p>')
    f.stream.onDone()
    await new Promise((resolve) => setTimeout(resolve, 450))
    expect(f.controller.editor.state.doc.eq(before)).toBe(true)
  },
)

it('a manual edit during the draft makes Keep stale instead of adopting', async () => {
  const f = await fixture()
  const { pending } = await f.write()
  f.stream.onDelta('<p>Draft</p>')
  await vi.waitFor(() => expect(f.texts()).toContain('Draft'))
  f.controller.editor.commands.insertContentAt(1, 'Typed ')
  f.stream.onDone()
  expect(await pending).toMatchObject({ ok: false, code: 'stale' })
  expect(f.texts()).toEqual(['Typed Original words.'])
})
