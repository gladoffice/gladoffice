// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import type { AgentStreamCallbacks, AgentTransport } from '@gladoffice/agent-core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createDocWriterController } from '@gladoffice/docs-core/ai/doc-writer-controller'
import { executeTool } from '@gladoffice/docs-core/ai/tools'
import { BLANK_BULLET_NUM_ID, BLANK_ORDERED_NUM_ID } from '@gladoffice/docx-engine'

const NUM_IDS = { bullet: BLANK_BULLET_NUM_ID, ordered: BLANK_ORDERED_NUM_ID }
const cleanup: Array<() => void> = []
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  vi.useRealTimers()
})
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
}
function fixture(content = '<p></p>') {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content,
  })
  let callbacks!: AgentStreamCallbacks
  const cancel = vi.fn()
  const transport: AgentTransport = {
    stream(_request, value) {
      callbacks = value
      return { cancel }
    },
  }
  const writer = createDocWriterController({ getTransport: () => transport })
  cleanup.push(
    () => editor.destroy(),
    () => writer.dispose(),
  )
  const execute = (input: Record<string, unknown> = {}, signal?: AbortSignal, tracked = false) =>
    executeTool(
      editor,
      {
        id: 'write',
        name: 'write_document',
        input: { plan: 'A title and useful paragraphs', ...input },
      },
      NUM_IDS,
      tracked ? { author: 'AI Assistant' } : undefined,
      signal,
      null,
      undefined,
      undefined,
      writer,
    )
  const decide = (keep: boolean) => {
    const snapshot = writer.snapshot
    if (snapshot.status !== 'partial') throw new Error('Expected a partial draft')
    expect(writer.decidePartial(snapshot.writeId, keep)).toBe(true)
  }
  const texts = () => {
    const values: string[] = []
    editor.state.doc.forEach((node) => values.push(node.textContent))
    return values
  }
  return {
    editor,
    writer,
    cancel,
    execute,
    decide,
    texts,
    get callbacks() {
      return callbacks
    },
  }
}

describe('real Docs writer and canonical document tools', () => {
  it('the real writer renders a history-free draft and keeps it as one undoable edit', async () => {
    const f = fixture()
    const depth = undoDepth(f.editor.state)
    const pending = f.execute()
    f.callbacks.onDelta('<h1>Title</h1><p>First')
    await vi.advanceTimersByTimeAsync(301)
    expect(f.texts()).toEqual(['Title', 'First', ''])
    expect(undoDepth(f.editor.state)).toBe(depth)
    f.callbacks.onDelta(' paragraph</p>')
    f.callbacks.onDone()
    expect(await pending).toMatchObject({ mutated: true })
    expect(f.texts()).toEqual(['Title', 'First paragraph'])
    expect(undoDepth(f.editor.state)).toBe(depth + 1)
    expect(f.editor.commands.undo()).toBe(true)
    expect(f.texts()).toEqual([''])
  })

  it.each(['discard', 'abort', 'dispose'] as const)(
    'discard and authority cancellation remove the real draft without changing content: %s',
    async (action) => {
      const f = fixture('<p>Original</p><p>Tail</p>')
      const before = f.editor.state.doc
      const depth = undoDepth(f.editor.state)
      const abort = new AbortController()
      const pending = f.execute({ afterBlockIndex: 0 }, abort.signal)
      f.callbacks.onDelta('<p>Unfinished draft</p>')
      await vi.advanceTimersByTimeAsync(301)
      expect(f.texts()).toEqual(['Original', 'Unfinished draft', 'Tail'])
      if (action === 'discard') {
        f.callbacks.onError('network stopped')
        await flush()
        f.decide(false)
      } else if (action === 'abort') abort.abort()
      else f.writer.dispose()
      expect(await pending).toMatchObject({ isError: true })
      expect(f.editor.state.doc.eq(before)).toBe(true)
      expect(undoDepth(f.editor.state)).toBe(depth)
      f.callbacks.onDelta('<p>Late attempt</p>')
      f.callbacks.onDone()
      await vi.advanceTimersByTimeAsync(301)
      expect(f.editor.state.doc.eq(before)).toBe(true)
    },
  )

  it('kept partial content preserves unrelated manual edits and track-change behavior', async () => {
    const f = fixture('<p>Original</p><p>Tail</p>')
    const pending = f.execute({ afterBlockIndex: 0 }, undefined, true)
    f.callbacks.onDelta('<p>Retained partial</p>')
    await vi.advanceTimersByTimeAsync(301)
    f.editor.view.dispatch(
      f.editor.state.tr.insertText(' manual', f.editor.state.doc.content.size - 1),
    )
    expect(f.writer.stop()).toBe(true)
    await flush()
    expect(f.texts()).toEqual(['Original', 'Retained partial', 'Tail manual'])
    f.decide(true)
    const result = await pending
    expect(result).toMatchObject({ mutated: true, output: expect.stringContaining('INCOMPLETE') })
    expect(f.texts()).toEqual(['Original', 'Retained partial', 'Tail manual'])
    const written = f.editor.state.doc.child(1).toJSON()
    expect(JSON.stringify(written)).toContain('AI Assistant')
    expect(JSON.stringify(written)).toContain('"type":"ins"')
    expect(f.cancel).toHaveBeenCalledTimes(1)
  })

  it('kept malformed partial tail lands the last actually rendered fragment', async () => {
    const f = fixture()
    const pending = f.execute()
    f.callbacks.onDelta('<p>Valid content</p>')
    await vi.advanceTimersByTimeAsync(301)
    f.callbacks.onDelta('<formula>\\frac{</formula>')
    await vi.advanceTimersByTimeAsync(301)
    f.callbacks.onError('connection lost')
    await flush()
    f.decide(true)
    expect(await pending).toMatchObject({
      mutated: true,
      output: expect.stringContaining('INCOMPLETE'),
    })
    expect(f.texts()).toEqual(['Valid content'])
  })
})
