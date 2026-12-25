// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  addQueueAnchor,
  clearQueueAnchors,
  removeQueueAnchors,
} from '@gladoffice/docs-core/editor/ai-queue-anchors'
import type { DocsEditQueueItem } from '@gladoffice/docs-core/ai/edit-queue'
import { editorEdits } from './helpers/editor-edits'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'
import { createDocsAgentQueue } from '../src/renderer/ai/agent-queue'
const disposals: Array<() => void> = []
afterEach(() =>
  disposals
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)
function fixture() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: ['First target.', 'Second target.'].map((text) => ({
        type: 'docParagraph',
        content: [{ type: 'text', text }],
      })),
    },
  })
  let items: DocsEditQueueItem[] = [
    { qid: 'first', instruction: 'Rewrite first.', capturedText: 'First' },
    { qid: 'orphan', instruction: 'Missing.', capturedText: 'Missing' },
    { qid: 'second', instruction: 'Rewrite second.', capturedText: 'Second' },
  ]
  addQueueAnchor(editor, 'first', 1, 6)
  const from = editor.state.doc.child(0).nodeSize + 1
  addQueueAnchor(editor, 'second', from, from + 6)
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => 1,
    edits: editorEdits(editor),
    editable: () => true,
    getNumIds: () => ({ bullet: null, ordered: null }),
  })
  const queue = createDocsAgentQueue({
    editor,
    adapter,
    getItems: () => items,
    update: (id, instruction) => {
      items = items.map((item) => (item.qid === id ? { ...item, instruction } : item))
    },
    consume: (ids) => {
      removeQueueAnchors(editor, ids)
      items = items.filter((item) => !ids.includes(item.qid))
    },
    clear: () => {
      clearQueueAnchors(editor)
      items = []
    },
  })
  disposals.push(
    () => editor.destroy(),
    () => adapter.dispose(),
    () => queue.dispose(),
  )
  return { editor, adapter, queue, items: () => items }
}
it('the queue port publishes live and orphaned items and consumes only unchanged accepted entries', async () => {
  const f = fixture()
  const listener = vi.fn()
  const unsubscribe = f.queue.subscribe(listener)
  expect(f.queue.snapshot.items.map((item) => item.live)).toEqual([true, false, true])
  const batch = await f.queue.prepareBatch()
  expect(batch).not.toBeNull()
  expect(f.items()).toHaveLength(3)
  expect(batch!.instruction.indexOf('Block 1')).toBeLessThan(batch!.instruction.indexOf('Block 0'))
  expect(batch!.displayText.indexOf('Rewrite first.')).toBeLessThan(
    batch!.displayText.indexOf('Rewrite second.'),
  )
  f.queue.editInstruction('first', 'New instruction while acceptance is pending.')
  f.queue.consume(batch!.id)
  expect(f.items()).toHaveLength(1)
  expect(f.items()[0].instruction).toBe('New instruction while acceptance is pending.')
  f.queue.consume(batch!.id)
  expect(f.items()).toHaveLength(1)
  const stillCaptured = await f.adapter.surface.inspect({ selectionId: batch!.selectionId })
  expect(stillCaptured.ok).toBe(true)
  f.queue.releaseBatch(batch!.id)
  expect(await f.adapter.surface.inspect({ selectionId: batch!.selectionId })).toMatchObject({
    ok: false,
    code: 'stale',
  })
  expect(listener).toHaveBeenCalled()
  unsubscribe()
})
it('queue edits enforce existing limits and clear and remove release real anchors', () => {
  const f = fixture()
  f.queue.editInstruction('first', '   ')
  expect(f.items()[0].instruction).toBe('Rewrite first.')
  f.queue.editInstruction('first', 'x'.repeat(501))
  expect(f.items()[0].instruction).toBe('Rewrite first.')
  f.queue.locate('second')
  expect(f.editor.state.selection.from).toBeGreaterThan(1)
  f.queue.remove('first')
  expect(f.items().some((item) => item.qid === 'first')).toBe(false)
  f.queue.clear()
  expect(f.items()).toEqual([])
  expect(f.queue.snapshot.items).toEqual([])
})
it('Update in Ask AI changes the queued instruction the panel shows and the next batch sends', async () => {
  const f = fixture()
  const shown: string[][] = []
  const unsubscribe = f.queue.subscribe((snapshot) =>
    shown.push(snapshot.items.map((item) => item.instruction)),
  )
  f.queue.editInstruction('second', '  Make the second one formal.  ')
  // the controller's queue holds the trimmed text; other items are untouched
  expect(f.items().map((item) => item.instruction)).toEqual([
    'Rewrite first.',
    'Missing.',
    'Make the second one formal.',
  ])
  // what the dock panel renders: the live snapshot and the pushed one
  expect(f.queue.snapshot.items.find((item) => item.id === 'second')?.instruction).toBe(
    'Make the second one formal.',
  )
  expect(shown.at(-1)).toEqual(['Rewrite first.', 'Missing.', 'Make the second one formal.'])
  const batch = await f.queue.prepareBatch()
  expect(batch!.instruction).toContain('Make the second one formal.')
  expect(batch!.instruction).not.toContain('Rewrite second.')
  expect(batch!.displayText).toContain('Make the second one formal.')
  f.queue.releaseBatch(batch!.id)
  // an unknown id changes nothing
  f.queue.editInstruction('nope', 'Ignored.')
  expect(f.items().map((item) => item.instruction)).not.toContain('Ignored.')
  unsubscribe()
})
