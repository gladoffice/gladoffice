// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { getLang, setModuleLang, translate } from '@gladoffice/docs-core/i18n/locale'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import type { AgentHostPort, EditorContext, Reply } from '@gladoffice/platform'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { noteDocumentSwapped } from '../src/renderer/file-actions'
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
async function fixture() {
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
    controller = createDocumentController({
      host: api,
      lang: () => 'en',
      root: () => target,
      aiAvailable: () => true,
    })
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
  const requestAgent = vi.fn()
  const host = { requestAgent } as unknown as AgentHostPort
  const context = { agentSessionId: 'mount-session', agentHost: host } as EditorContext
  const binding = createDocsAgentMount(controller, context)!
  disposals.push(() => binding.dispose())
  flushSync()
  let sequence = 0
  const request = () => ({ sessionId: 'mount-session', requestId: `request-${++sequence}` })
  const begin = async () => {
    const captured = value(await binding.surface.inspect(request()))
    const accessGeneration = ++sequence
    value(await binding.surface.setAccess({ generation: accessGeneration, available: true }))
    const runId = `run-${sequence}`
    value(
      await binding.surface.beginRun({
        ...request(),
        runId,
        contextId: captured.contextId,
        expected: captured.stamp,
        policyRevision: captured.manifest.policyRevision,
        accessGeneration,
        attachmentIds: [],
      }),
    )
    return { ...captured, runId }
  }
  return { controller, context, binding, request, requestAgent, begin }
}

it('mount policy rejects loading and retains permission transitions even after returning to edit mode', async () => {
  const f = await fixture()
  const run = await f.begin()
  f.controller.setReadMode(true)
  flushSync()
  f.controller.setReadMode(false)
  flushSync()
  expect(
    await f.binding.surface.execute({
      ...f.request(),
      runId: run.runId,
      operationId: 'old-permission',
      expected: run.stamp,
      call: { id: 'read', name: 'read_blocks', input: { startBlockIndex: 0, endBlockIndex: 0 } },
    }),
  ).toMatchObject({ ok: false, code: 'stale' })
  f.controller.setDocLoading(true)
  flushSync()
  expect(await f.binding.surface.inspect(f.request())).toMatchObject({
    ok: false,
    code: 'forbidden',
  })
  expect(f.binding.launch()).toMatchObject({ ok: false, code: 'forbidden' })
  f.controller.setDocLoading(false)
  flushSync()
  expect((await f.binding.surface.inspect(f.request())).ok).toBe(true)
})

it('explicit mount launch captures selection once without sending or launching on ordinary state changes', async () => {
  const f = await fixture()
  expect(f.requestAgent).not.toHaveBeenCalled()
  f.controller.editor.commands.setTextSelection({ from: 1, to: 9 })
  const id = value(f.binding.launch())
  expect(f.requestAgent).toHaveBeenCalledTimes(1)
  expect(f.requestAgent).toHaveBeenCalledWith(
    expect.objectContaining({
      requestId: expect.any(String),
      sessionId: 'mount-session',
      selectionId: id,
      intent: 'compose',
    }),
  )
  f.controller.editor.commands.setTextSelection(1)
  const captured = value(await f.binding.surface.inspect({ ...f.request(), selectionId: id }))
  expect(captured.selection?.summary).toBe('Original')
  f.binding.releaseSelection(id!)
  expect(await f.binding.surface.inspect({ ...f.request(), selectionId: id })).toMatchObject({
    ok: false,
    code: 'expired',
  })
  expect(f.binding.launch('send-preset')).toMatchObject({ ok: false, code: 'invalid' })
  f.context.agentHost = undefined
  expect(f.binding.launch()).toMatchObject({ ok: false, code: 'unsupported' })
  expect(f.requestAgent).toHaveBeenCalledTimes(1)
})

it('Docs launches omit the selection when nothing is selected', async () => {
  const f = await fixture()
  f.controller.editor.commands.setTextSelection(3)
  expect(f.binding.launch('send-preset', { presetId: 'docs.summarize' })).toEqual({
    ok: true,
    value: undefined,
  })
  expect(f.requestAgent).toHaveBeenLastCalledWith({
    requestId: expect.any(String),
    sessionId: 'mount-session',
    intent: 'send-preset',
    presetId: 'docs.summarize',
  })
  f.controller.editor.commands.setTextSelection({ from: 1, to: 9 })
  const id = value(f.binding.launch('send', { instruction: 'Make it formal' }))
  expect(f.requestAgent).toHaveBeenLastCalledWith({
    requestId: expect.any(String),
    sessionId: 'mount-session',
    intent: 'send',
    selectionId: id,
    instruction: 'Make it formal',
  })
  expect(f.binding.launch('send')).toMatchObject({ ok: false, code: 'invalid' })
  // The controller's AI actions reach the same launcher.
  f.controller.editor.commands.setTextSelection(3)
  expect(f.controller.launchAgent('compose')).toBe(true)
  expect(f.requestAgent).toHaveBeenLastCalledWith(expect.objectContaining({ intent: 'compose' }))
  expect(f.requestAgent.mock.lastCall?.[0]).not.toHaveProperty('selectionId')
  f.binding.dispose()
  expect(f.controller.launchAgent('compose')).toBe(false)
})

it('mount queue stays connected to controller changes and source replacement expires captures', async () => {
  const f = await fixture()
  const listener = vi.fn()
  f.binding.queue.subscribe(listener)
  f.controller.editor.commands.setTextSelection({ from: 1, to: 9 })
  f.controller.queueAdd('Rewrite this.')
  flushSync()
  expect(f.binding.queue.snapshot.items).toHaveLength(1)
  const queued = f.binding.queue.snapshot.items[0]
  f.controller.queueUpdate(queued.id, 'Updated externally.')
  flushSync()
  expect(listener.mock.lastCall?.[0].items[0].instruction).toBe('Updated externally.')
  const batch = await f.binding.queue.prepareBatch()
  expect(batch).not.toBeNull()
  noteDocumentSwapped(f.controller.editor)
  expect(
    await f.binding.surface.inspect({ ...f.request(), selectionId: batch!.selectionId }),
  ).toMatchObject({ ok: false, code: 'expired' })
  f.binding.queue.releaseBatch(batch!.id)
  f.binding.dispose()
  expect(await f.binding.surface.inspect(f.request())).toMatchObject({
    ok: false,
    code: 'disposed',
  })
  expect(f.binding.launch()).toMatchObject({ ok: false, code: 'disposed' })
})

it('mount uses current tracked-change policy and live queue language', async () => {
  const f = await fixture()
  f.controller.setProtection({ enforced: true, edit: 'trackedChanges' })
  flushSync()
  const run = await f.begin()
  const result = value(
    await f.binding.surface.execute({
      ...f.request(),
      runId: run.runId,
      operationId: 'tracked-edit',
      expected: run.stamp,
      call: {
        id: 'tracked',
        name: 'replace_blocks',
        input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>Tracked replacement.</p>' },
      },
    }),
  )
  expect(result.execution.mutated).toBe(true)
  expect(JSON.stringify(f.controller.editor.getJSON())).toContain('"type":"ins"')
  expect(JSON.stringify(f.controller.editor.getJSON())).toContain('"type":"del"')
  expect(JSON.stringify(f.controller.editor.getJSON())).toContain('AI Assistant')
  await f.binding.surface.endRun({ ...f.request(), runId: run.runId, outcome: 'finished' })
  f.controller.editor.commands.setTextSelection({ from: 1, to: 5 })
  f.controller.queueAdd('Rewrite target.')
  flushSync()
  const previous = getLang()
  try {
    for (const lang of ['en', 'de'] as const) {
      setModuleLang(lang)
      const batch = await f.binding.queue.prepareBatch()
      expect(batch?.displayText).toContain(translate(lang, 'aiQueueSubmitted', { count: 1 }))
      if (batch) f.binding.queue.releaseBatch(batch.id)
    }
  } finally {
    setModuleLang(previous)
  }
})

it('the dock track toggle follows the document and overrides it per tab', async () => {
  const f = await fixture()
  const states: unknown[] = []
  const track = f.binding.track
  track.subscribe((state) => states.push(state))
  expect(track.snapshot).toEqual({ track: false, forced: false })
  // Default: the document's Track Changes mode.
  f.controller.setTrackChanges(true)
  flushSync()
  expect(track.snapshot).toEqual({ track: true, forced: false })
  const edit = async (operationId: string, text: string) => {
    const run = await f.begin()
    value(
      await f.binding.surface.execute({
        ...f.request(),
        runId: run.runId,
        operationId,
        expected: run.stamp,
        call: {
          id: operationId,
          name: 'replace_blocks',
          input: { startBlockIndex: 0, endBlockIndex: 0, html: `<p>${text}</p>` },
        },
      }),
    )
    await f.binding.surface.endRun({ ...f.request(), runId: run.runId, outcome: 'finished' })
    return JSON.stringify(f.controller.editor.getJSON())
  }
  // A per-tab override off: AI edits apply directly although the document tracks.
  track.set(false)
  flushSync()
  expect(track.snapshot).toEqual({ track: false, forced: false })
  expect(await edit('untracked', 'Direct replacement.')).not.toContain('AI Assistant')
  // Override on while the document does not track.
  f.controller.setTrackChanges(false)
  track.set(true)
  flushSync()
  expect(await edit('tracked', 'Tracked replacement.')).toContain('AI Assistant')
  // A document that forces tracking cannot be switched off.
  track.set(false)
  f.controller.setProtection({ enforced: true, edit: 'trackedChanges' })
  flushSync()
  expect(track.snapshot).toEqual({ track: true, forced: true })
  // Following the document again.
  track.set(null)
  flushSync()
  expect(states.at(-1)).toEqual({ track: true, forced: true })
})

it('citation links navigate the editor and never render other markup: Docs selects the cited block', async () => {
  const f = await fixture()
  f.controller.editor.commands.setContent({
    type: 'doc',
    content: ['First.', 'Second block.', 'Third.'].map((text) => ({
      type: 'docParagraph',
      content: [{ type: 'text', text }],
    })),
  })
  flushSync()
  f.binding.navigate('docnav://block/1')
  const { from, to } = f.controller.editor.state.selection
  expect(f.controller.editor.state.doc.textBetween(from, to)).toBe('Second block.')
  for (const href of ['sheetnav://A1', 'docnav://block/x', 'javascript:alert(1)'])
    f.binding.navigate(href)
  expect(f.controller.editor.state.selection.from).toBe(from)
  f.binding.dispose()
  f.binding.navigate('docnav://block/0')
  expect(f.controller.editor.state.selection.from).toBe(from)
})
