// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'
import { createDocsAgentQueue } from '../src/renderer/ai/agent-queue'
import { removeQueueAnchors } from '@gladoffice/docs-core/editor/ai-queue-anchors'
import type { DocsEditQueueItem } from '@gladoffice/docs-core/ai/edit-queue'
import { createAgentSession } from '../../../packages/ai-web/src/agent-session'
import { forgetConfiguration, setConfiguration } from '../../../packages/ai-web/src/settings'
vi.mock('@gladoffice/agent-core', () => import('../../../packages/agent-core/src/index'))
const settings = vi.hoisted(() => ({ get: vi.fn(async () => null), set: vi.fn(async () => {}) }))
vi.mock('@gladoffice/platform', () => ({ platform: { settings } }))
const disposals: Array<() => void | Promise<void>> = []
afterEach(async () => {
  for (const dispose of disposals.splice(0).reverse()) await dispose()
  await forgetConfiguration()
  vi.restoreAllMocks()
})
const config = {
  provider: 'openai' as const,
  apiKey: 'DOCS_PRIVATE_KEY_SENTINEL',
  model: 'mock-model',
  remember: false,
}
function response(calls: Array<{ name: string; input: Record<string, unknown> }> = [], text = '') {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: {
            content: text,
            ...(calls.length
              ? {
                  tool_calls: calls.map((call, i) => ({
                    id: `provider-${i}`,
                    type: 'function',
                    function: { name: call.name, arguments: JSON.stringify(call.input) },
                  })),
                }
              : {}),
          },
          finish_reason: calls.length ? 'tool_calls' : 'stop',
        },
      ],
    }),
  )
}
function fixture(fetch: typeof globalThis.fetch) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: ['First original.', 'Second original.', 'Manual area.'].map((text) => ({
        type: 'docParagraph',
        content: [{ type: 'text', text }],
      })),
    },
  })
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => 1,
    editable: () => true,
    getNumIds: () => ({ bullet: null, ordered: null }),
  })
  const session = createAgentSession({ surface: adapter.surface, sessionId: 'real-docs', fetch })
  disposals.push(
    () => editor.destroy(),
    () => adapter.dispose(),
    () => session.dispose(),
  )
  return { editor, adapter, session }
}

it('the real shared loop applies canonical Docs tools and undoes its whole run', async () => {
  await setConfiguration(config)
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      response([
        {
          name: 'replace_blocks',
          input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>First AI change.</p>' },
        },
        {
          name: 'replace_blocks',
          input: { startBlockIndex: 1, endBlockIndex: 1, html: '<p>Second AI change.</p>' },
        },
      ]),
    )
    .mockResolvedValueOnce(response([], 'Updated both paragraphs.'))
  const f = fixture(fetch)
  await f.session.inspect()
  expect(fetch).not.toHaveBeenCalled()
  const result = await f.session.send({ text: 'Update the first two paragraphs.' })
  expect(result.outcome, result.error ?? '').toBe('finished')
  expect(result.changes).toHaveLength(2)
  expect(f.editor.state.doc.child(0).textContent).toBe('First AI change.')
  expect(f.editor.state.doc.child(1).textContent).toBe('Second AI change.')
  f.editor.commands.insertContentAt(f.editor.state.doc.content.size - 1, ' Later manual work.')
  expect(await f.session.undo(result.runId)).toEqual({ ok: true, value: 'not-latest' })
  f.editor.commands.undo()
  expect(await f.session.undo(result.runId)).toEqual({ ok: true, value: 'undone' })
  expect(f.editor.state.doc.child(0).textContent).toBe('First original.')
  expect(f.editor.state.doc.child(1).textContent).toBe('Second original.')
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(
    fetch.mock.calls.every(([url]) => String(url) === 'https://api.openai.com/v1/chat/completions'),
  ).toBe(true)
  expect(JSON.stringify(f.session.snapshot)).not.toContain(config.apiKey)
  expect(JSON.stringify(f.editor.getJSON())).not.toContain(config.apiKey)
})

it('Stop ignores a delayed provider tool response and preserves the real document', async () => {
  await setConfiguration(config)
  let complete!: (response: Response) => void
  const fetch = vi.fn<typeof globalThis.fetch>(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  const f = fixture(fetch)
  const before = f.editor.getJSON()
  const pending = f.session.send({ text: 'Rewrite the first paragraph.' })
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  await f.session.stop()
  complete(
    response([
      {
        name: 'replace_blocks',
        input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>Too late.</p>' },
      },
    ]),
  )
  expect((await pending).outcome).toBe('canceled')
  expect(f.editor.getJSON()).toEqual(before)
  expect(f.session.snapshot.runs).toEqual([])
})

it('the shared session keeps explicit image attachments and captured selection without saving', async () => {
  await setConfiguration(config)
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(response([{ name: 'replace_selection', input: { html: 'Selected' } }]))
    .mockResolvedValueOnce(response([], 'Updated the selection.'))
  const f = fixture(fetch)
  f.editor.commands.setTextSelection({ from: 1, to: 6 })
  const captured = f.adapter.captureSelection()
  if (!captured.ok) throw new Error(captured.message)
  f.editor.commands.setTextSelection(22)
  const result = await f.session.send({
    text: 'Rewrite this word.',
    selectionId: captured.value.id,
    attachments: [{ id: 'image-id', image: { base64: 'AQID', mime: 'image/png' } }],
  })
  expect(result.outcome, result.error ?? '').toBe('finished')
  expect(f.editor.state.doc.child(0).textContent).toBe('Selected original.')
  expect(f.editor.state.doc.child(1).textContent).toBe('Second original.')
  expect(String(fetch.mock.calls[0][1]?.body)).toContain('data:image/png;base64,AQID')
  expect(String(fetch.mock.calls[0][1]?.body)).toContain('Selected text (5 characters)')
})

it('tools act on the selection captured at context build, not on a mid-run click elsewhere', async () => {
  await setConfiguration(config)
  let complete!: (response: Response) => void
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve
        }),
    )
    .mockResolvedValueOnce(response([], 'Updated the selection.'))
  const f = fixture(fetch)
  f.editor.commands.setTextSelection({ from: 1, to: 6 })
  const pending = f.session.send({ text: 'Rewrite this word.' })
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  expect(String(fetch.mock.calls[0][1]?.body)).toContain('Selected text (5 characters)')
  const second = f.editor.state.doc.child(0).nodeSize + 1
  f.editor.commands.setTextSelection({ from: second, to: second + 6 })
  complete(response([{ name: 'replace_selection', input: { html: 'Selected' } }]))
  const result = await pending
  expect(result.outcome, result.error ?? '').toBe('finished')
  expect(f.editor.state.doc.child(0).textContent).toBe('Selected original.')
  expect(f.editor.state.doc.child(1).textContent).toBe('Second original.')
  expect(await f.session.undo(result.runId)).toEqual({ ok: true, value: 'undone' })
  expect(f.editor.state.doc.child(0).textContent).toBe('First original.')
})

it('the shared session maps its original selection through AI edits despite later clicks', async () => {
  await setConfiguration(config)
  let complete!: (response: Response) => void
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      response([
        {
          name: 'insert_content',
          input: { html: '<p>Lead-in</p>', afterBlockIndex: -1 },
        },
      ]),
    )
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve
        }),
    )
    .mockResolvedValueOnce(response([], 'Updated the selection.'))
  const f = fixture(fetch)
  f.editor.commands.setTextSelection({ from: 1, to: 6 })
  const pending = f.session.send({ text: 'Add an introduction and rewrite this word.' })
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  const second = f.editor.state.doc.child(0).nodeSize + f.editor.state.doc.child(1).nodeSize + 1
  f.editor.commands.setTextSelection({ from: second, to: second + 6 })
  complete(response([{ name: 'replace_selection', input: { html: 'Selected' } }]))
  const result = await pending
  expect(result.outcome, result.error ?? '').toBe('finished')
  expect(f.editor.state.doc.child(0).textContent).toBe('Lead-in')
  expect(f.editor.state.doc.child(1).textContent).toBe('Selected original.')
  expect(f.editor.state.doc.child(2).textContent).toBe('Second original.')
})

it('one shared batch run keeps ordered display text separate from canonical execution instructions', async () => {
  await setConfiguration(config)
  const { addQueueAnchor } = await import('@gladoffice/docs-core/editor/ai-queue-anchors')
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(
      response([
        {
          name: 'replace_blocks',
          input: { startBlockIndex: 2, endBlockIndex: 2, html: '<p>Third queued.</p>' },
        },
        {
          name: 'replace_blocks',
          input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>First queued.</p>' },
        },
      ]),
    )
    .mockResolvedValueOnce(response([], 'Updated the queued passages.'))
  const f = fixture(fetch)
  addQueueAnchor(f.editor, 'first', 1, 6)
  const from = f.editor.state.doc.child(0).nodeSize + f.editor.state.doc.child(1).nodeSize + 1
  addQueueAnchor(f.editor, 'third', from, from + 6)
  let items: DocsEditQueueItem[] = [
    { qid: 'first', instruction: 'Rewrite first.', capturedText: 'First' },
    { qid: 'orphan', instruction: 'Removed passage.', capturedText: 'Removed' },
    { qid: 'third', instruction: 'Rewrite third.', capturedText: 'Manual' },
  ]
  const queue = createDocsAgentQueue({
    editor: f.editor,
    adapter: f.adapter,
    getItems: () => items,
    update: (id, instruction) => {
      items = items.map((item) => (item.qid === id ? { ...item, instruction } : item))
    },
    consume: (ids) => {
      removeQueueAnchors(f.editor, ids)
      items = items.filter((item) => !ids.includes(item.qid))
    },
    clear: () => {
      items = []
    },
  })
  disposals.push(() => queue.dispose())
  const batch = await queue.prepareBatch()
  if (!batch) throw new Error('Expected a prepared batch')
  const unsubscribe = f.session.subscribe((snapshot) => {
    if (snapshot.status === 'running') queue.consume(batch.id)
  })
  disposals.push(unsubscribe)
  const result = await f.session.send({
    text: batch.instruction,
    displayText: batch.displayText,
    selectionId: batch.selectionId,
  })
  expect(result.outcome, result.error ?? '').toBe('finished')
  expect(result.changes).toHaveLength(2)
  const shown = f.session.snapshot.displayMessages?.find((message) => message.role === 'user')
  expect(shown).toMatchObject({ role: 'user', text: batch.displayText })
  expect(String(fetch.mock.calls[0][1]?.body)).toContain('ordered bottom-up')
  expect(items).toEqual([])
  queue.releaseBatch(batch.id)
  expect(f.editor.state.doc.child(1).textContent).toBe('Second original.')
})
