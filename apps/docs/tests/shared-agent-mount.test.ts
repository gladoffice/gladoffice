// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { getLang, setModuleLang, translate } from '@gladoffice/docs-core/i18n/locale'
import type { AgentHostPort, EditorContext, Reply } from '@gladoffice/platform'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { noteDocumentSwapped } from '../src/renderer/file-actions'
import { createDocsAgentMount } from '../src/renderer/ai/mount-controller.svelte'
import { testHost } from './helpers/docs-host'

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
async function fixture(hostExtras: Partial<AgentHostPort> = {}, aiAvailable = true) {
  const api = testHost()
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  const release = runtimeRoot(() => {
    controller = createDocumentController({
      host: api,
      lang: () => 'en',
      root: () => target,
      aiAvailable: () => aiAvailable,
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
  const host = { requestAgent, ...hostExtras } as unknown as AgentHostPort
  const context = { agentSessionId: 'mount-session', agentHost: host } as EditorContext
  const binding = createDocsAgentMount(controller, context)!
  disposals.push(() => binding.dispose())
  flushSync()
  let sequence = 0
  const begin = async (attachmentIds: string[] = []) => {
    const runId = `run-${++sequence}`
    await binding.surface.inspect({})
    value(await binding.surface.beginRun({ runId, attachmentIds }))
    return { runId }
  }
  return { controller, context, binding, requestAgent, begin }
}

it('the Docs mount forwards assess and verifyResponse to the editor surface', async () => {
  const f = await fixture()
  f.controller.editor.commands.setContent({
    type: 'doc',
    content: Array.from({ length: 12 }, (_, index) => ({
      type: 'docParagraph',
      content: [{ type: 'text', text: `Paragraph ${index}.` }],
    })),
  })
  const run = await f.begin()
  const blockIndexes = Array.from({ length: 12 }, (_, index) => index)
  const call = {
    id: 'c',
    name: 'apply_ops',
    input: { ops: [{ op: 'deleteBlocks', target: { blockIndexes } }] },
  }
  expect(value(await f.binding.surface.assess!({ runId: run.runId, call }))).toEqual({
    kind: 'delete-content',
    count: 12,
    unit: 'paragraphs',
  })
  expect(
    (await f.binding.surface.verifyResponse!({ runId: run.runId, text: 'Done.', executed: [] })).ok,
  ).toBe(true)
  await f.binding.surface.endRun({ runId: run.runId })
})

it('a request while the document opens waits for it, and ends with the mount or after 20 s', async () => {
  const f = await fixture()
  const outcome = vi.fn()
  f.controller.setDocLoading(true)
  flushSync()
  void f.binding.surface.inspect({}).then(outcome)
  void f.binding.surface.beginRun({ runId: 'early', attachmentIds: [] }).then(outcome)
  await f.binding.surface.endRun({ runId: 'none' })
  expect(outcome).not.toHaveBeenCalled()
  f.controller.setDocLoading(false)
  flushSync()
  await vi.waitFor(() => expect(outcome).toHaveBeenCalledTimes(2))
  for (const [reply] of outcome.mock.calls) expect(reply).toMatchObject({ ok: true })
  await f.binding.surface.endRun({ runId: 'early' })

  f.controller.setDocLoading(true)
  flushSync()
  vi.useFakeTimers()
  try {
    const late = f.binding.surface.inspect({})
    await vi.advanceTimersByTimeAsync(20_000)
    expect(await late).toMatchObject({ ok: false, code: 'forbidden' })
  } finally {
    vi.useRealTimers()
  }
  const closed = f.binding.surface.inspect({})
  f.binding.dispose()
  expect(await closed).toMatchObject({ ok: false, code: 'disposed' })
})

it('mount policy refuses a launch while loading and edits in read mode', async () => {
  const f = await fixture()
  const run = await f.begin()
  f.controller.setReadMode(true)
  flushSync()
  expect(
    await f.binding.surface.execute({
      runId: run.runId,
      call: {
        id: 'edit',
        name: 'replace_blocks',
        input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>No.</p>' },
      },
    }),
  ).toMatchObject({ ok: false, code: 'forbidden' })
  f.controller.setReadMode(false)
  flushSync()
  await f.binding.surface.endRun({ runId: run.runId })
  f.controller.setDocLoading(true)
  flushSync()
  expect(f.binding.launch()).toMatchObject({ ok: false, code: 'forbidden' })
  f.controller.setDocLoading(false)
  flushSync()
  expect((await f.binding.surface.inspect({})).ok).toBe(true)
})

it('explicit mount launch captures selection once without sending or launching on ordinary state changes', async () => {
  const f = await fixture()
  expect(f.requestAgent).not.toHaveBeenCalled()
  await f.binding.surface.inspect({}) // loaded: a press captures at once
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
  const captured = value(await f.binding.surface.inspect({ selectionId: id! }))
  expect(captured.selection?.summary).toBe('Original')
  f.binding.releaseSelection(id!)
  expect(await f.binding.surface.inspect({ selectionId: id! })).toMatchObject({
    ok: false,
    code: 'stale',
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
  await f.binding.surface.inspect({})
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

// docs-shared-agent.md, Browser adapter mount: the surface loads with its first use
it('the assistant lists the Docs tools before they load', async () => {
  const f = await fixture({}, false)
  const { manifest } = value(await f.binding.surface.inspect({}))
  const names = manifest.tools.map((tool) => tool.name)
  for (const name of ['apply_ops', 'replace_blocks', 'guide', 'read_blocks'])
    expect(names).toContain(name)
})

it('an op called right after open runs once the surface loads', async () => {
  const f = await fixture({}, false)
  const run = await f.begin()
  const call = {
    id: 'first',
    name: 'replace_blocks',
    input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>Loaded words.</p>' },
  }
  expect(value(await f.binding.surface.execute({ runId: run.runId, call }))).toMatchObject({
    mutated: true,
  })
  expect(f.controller.editor.state.doc.textContent).toBe('Loaded words.')
  await f.binding.surface.endRun({ runId: run.runId })
})

it('edits and store history from before the load stay undoable around an agent run', async () => {
  const f = await fixture({}, false)
  const { editor } = f.controller
  editor.commands.insertContentAt(1, 'Typed. ')
  const color = f.controller.pageColor
  f.controller.ribbonActions.onPageColor('#FFEEDD')
  flushSync()
  expect(f.controller.pageColor).toBe('#FFEEDD')
  const run = await f.begin()
  const call = {
    id: 'edit',
    name: 'replace_blocks',
    input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>Agent words.</p>' },
  }
  value(await f.binding.surface.execute({ runId: run.runId, call }))
  await f.binding.surface.endRun({ runId: run.runId })
  expect(value(await f.binding.surface.undoRun({ runId: run.runId }))).toBe('undone')
  expect(editor.state.doc.textContent).toBe('Typed. Original words.')
  expect(editor.commands.undo()).toBe(true)
  flushSync()
  expect(f.controller.pageColor).toBe(color)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.state.doc.textContent).not.toContain('Typed.')
})

it('an AI press over a selection before the load launches with it once loaded', async () => {
  const f = await fixture({}, false)
  f.controller.editor.commands.setTextSelection({ from: 1, to: 9 })
  expect(f.binding.launch()).toEqual({ ok: true, value: undefined })
  await vi.waitFor(() => expect(f.requestAgent).toHaveBeenCalledTimes(1))
  const { selectionId } = f.requestAgent.mock.lastCall![0]
  const captured = value(await f.binding.surface.inspect({ selectionId }))
  expect(captured.selection?.summary).toBe('Original')
})

it('with a provider configured the surface loads while idle, before the first press; without one nothing loads', async () => {
  const idle = vi.fn((run: () => void) => (run(), 0))
  vi.stubGlobal('requestIdleCallback', idle)
  try {
    const off = await fixture({}, false)
    // the code that reads pastes, as in every document
    expect(idle).toHaveBeenCalledTimes(1)
    off.binding.dispose()
    idle.mockClear()
    const f = await fixture()
    expect(idle).toHaveBeenCalledTimes(2)
    await vi.dynamicImportSettled()
    f.controller.editor.commands.setTextSelection({ from: 1, to: 9 })
    // loaded before the press: it captures at once
    expect(value(f.binding.launch())).toEqual(expect.any(String))
  } finally {
    vi.unstubAllGlobals()
  }
})

it('a selection changed while the agent loads drops the press', async () => {
  const f = await fixture({}, false)
  f.controller.editor.commands.setTextSelection({ from: 1, to: 9 })
  expect(f.binding.launch('send-preset', { presetId: 'docs.proofread-selection' }).ok).toBe(true)
  f.controller.editor.commands.setTextSelection({ from: 10, to: 15 })
  await f.binding.surface.inspect({})
  expect(f.requestAgent).not.toHaveBeenCalled()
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
  expect(await f.binding.surface.inspect({ selectionId: batch!.selectionId })).toMatchObject({
    ok: false,
    code: 'stale',
  })
  f.binding.queue.releaseBatch(batch!.id)
  f.binding.dispose()
  expect(await f.binding.surface.inspect({})).toMatchObject({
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
      runId: run.runId,
      call: {
        id: 'tracked',
        name: 'replace_blocks',
        input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>Tracked replacement.</p>' },
      },
    }),
  )
  expect(result.mutated).toBe(true)
  expect(JSON.stringify(f.controller.editor.getJSON())).toContain('"type":"ins"')
  expect(JSON.stringify(f.controller.editor.getJSON())).toContain('"type":"del"')
  expect(JSON.stringify(f.controller.editor.getJSON())).toContain('AI Assistant')
  await f.binding.surface.endRun({ runId: run.runId })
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
        runId: run.runId,
        call: {
          id: operationId,
          name: 'replace_blocks',
          input: { startBlockIndex: 0, endBlockIndex: 0, html: `<p>${text}</p>` },
        },
      }),
    )
    await f.binding.surface.endRun({ runId: run.runId })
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

// docs/spec/docs-shared-agent.md, Browser adapter mount: the dock-hosted Docs reads
// attached pictures through the shell host
it('the dock-hosted Docs inserts a picture attached to the run through the shell host', async () => {
  const original = globalThis.Image
  class DecodedImage {
    naturalWidth = 1
    naturalHeight = 1
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(_value: string) {
      queueMicrotask(() => this.onload?.())
    }
  }
  globalThis.Image = DecodedImage as unknown as typeof Image
  disposals.push(() => {
    globalThis.Image = original
  })
  const png = Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
    ),
    (c) => c.charCodeAt(0),
  )
  const readAttachment = vi.fn(async () => ({
    ok: true as const,
    value: { name: 'photo.PNG', bytes: png },
  }))
  const f = await fixture({ readAttachment })
  const run = await f.begin(['pic'])
  const result = await f.binding.surface.execute({
    runId: run.runId,
    call: { id: 'p', name: 'insert_picture', input: { url: 'attachment:pic', afterBlockIndex: 0 } },
  })
  expect(result).toMatchObject({ ok: true })
  expect(readAttachment).toHaveBeenCalledWith(
    expect.objectContaining({ runId: run.runId, attachmentId: 'pic' }),
  )
  expect(f.controller.editor.state.doc.child(1).attrs.blockType).toBe('image')
  // the attachment list's index names the same picture
  const byIndex = await f.binding.surface.execute({
    runId: run.runId,
    call: { id: 'q', name: 'insert_picture', input: { url: 'attachment:0', afterBlockIndex: 0 } },
  })
  expect(byIndex).toMatchObject({ ok: true })
  expect(readAttachment).toHaveBeenCalledTimes(2)
})
