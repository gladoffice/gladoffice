// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import type { AgentStreamCallbacks, AgentTransport } from '@gladoffice/agent-core'
import type { Reply } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createDocWriterController } from '@gladoffice/docs-core/ai/doc-writer-controller'
import { editorEdits } from './helpers/editor-edits'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'

const dispose: Array<() => void> = []
afterEach(() =>
  dispose
    .splice(0)
    .reverse()
    .forEach((close) => close()),
)
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
const value = <T>(reply: Reply<T>): T => {
  expect(reply.ok).toBe(true)
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}
async function fixture() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>Original</p><p>Manual area</p>',
  })
  let callbacks!: AgentStreamCallbacks
  let source = 1
  let editable = true
  const cancel = vi.fn()
  const stream = vi.fn<AgentTransport['stream']>((_request, next) => {
    callbacks = next
    return { cancel }
  })
  const writer = createDocWriterController({ getTransport: () => ({ stream }) })
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => source,
    edits: editorEdits(editor),
    editable: () => editable,
    getNumIds: () => ({ bullet: null, ordered: null }),
    getWriter: () => writer,
  })
  dispose.push(
    () => editor.destroy(),
    () => writer.dispose(),
    () => adapter.dispose(),
  )
  const context = value(await adapter.surface.inspect({}))
  expect(context.manifest.tools.some((tool) => tool.name === 'write_document')).toBe(true)
  expect(stream).not.toHaveBeenCalled()
  value(await adapter.surface.beginRun({ runId: 'run', attachmentIds: [] }))
  expect(stream).not.toHaveBeenCalled()
  const pending = adapter.surface.execute({
    runId: 'run',
    call: {
      id: 'write',
      name: 'write_document',
      input: { plan: 'One useful paragraph', afterBlockIndex: 0 },
    },
  })
  // the tool executors load with the first call (agent-surface.ts, loadTools)
  await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(1))
  const decide = () => {
    const state = writer.snapshot
    if (state.status !== 'partial') throw new Error('Expected pending partial output')
    expect(writer.decidePartial(state.writeId, true)).toBe(true)
  }
  return {
    editor,
    writer,
    adapter,
    pending,
    decide,
    cancel,
    get callbacks() {
      return callbacks
    },
    replaceSource() {
      source++
      adapter.refresh()
    },
    makeReadOnly() {
      editable = false
    },
  }
}

describe('reusable writer through the guarded shared Docs surface', () => {
  it('a kept stopped stream installs one undoable edit', async () => {
    const f = await fixture()
    f.callbacks.onDelta('<p>Accepted partial</p>')
    expect(f.writer.stop()).toBe(true)
    await flush()
    // Shared preparation is detached. A UI preview must be wired separately.
    expect(f.editor.state.doc.textContent).toBe('OriginalManual area')
    f.decide()
    const result = value(await f.pending)
    expect(result).toMatchObject({
      mutated: true,
      output: expect.stringContaining('INCOMPLETE'),
    })
    expect(f.editor.state.doc.child(1).textContent).toBe('Accepted partial')
    value(await f.adapter.surface.endRun({ runId: 'run' }))
    expect(value(await f.adapter.surface.undoRun({ runId: 'run' }))).toBe('undone')
    expect(f.editor.state.doc.textContent).toBe('OriginalManual area')
  })

  it.each(['cancel', 'source', 'dispose'] as const)(
    'terminal %s discards an open partial decision and rejects late provider output',
    async (kind) => {
      const f = await fixture()
      f.callbacks.onDelta('<p>Uncommitted</p>')
      f.callbacks.onError('private provider diagnostics')
      await flush()
      const state = f.writer.snapshot
      if (state.status !== 'partial') throw new Error('Expected partial output')
      if (kind === 'cancel') await f.adapter.surface.endRun({ runId: 'run' })
      else if (kind === 'source') f.replaceSource()
      else f.adapter.dispose()
      expect((await f.pending).ok).toBe(false)
      expect(f.writer.snapshot.status).toBe('idle')
      expect(f.writer.decidePartial(state.writeId, true)).toBe(false)
      f.callbacks.onDelta('<p>Too late</p>')
      f.callbacks.onDone()
      await flush()
      expect(f.editor.state.doc.textContent).toBe('OriginalManual area')
    },
  )

  it.each(['manual', 'permission'] as const)(
    'Keep cannot bypass a changed %s authority',
    async (kind) => {
      const f = await fixture()
      f.callbacks.onDelta('<p>Uncommitted</p>')
      f.callbacks.onError('interrupted')
      await flush()
      if (kind === 'manual')
        f.editor.commands.insertContentAt(f.editor.state.doc.content.size - 1, ' edited')
      else f.makeReadOnly()
      f.decide()
      expect(await f.pending).toMatchObject({
        ok: false,
        code: kind === 'manual' ? 'stale' : 'forbidden',
      })
      expect(f.editor.state.doc.textContent).toBe(
        'OriginalManual area' + (kind === 'manual' ? ' edited' : ''),
      )
      expect(f.writer.snapshot.status).toBe('idle')
    },
  )
})
