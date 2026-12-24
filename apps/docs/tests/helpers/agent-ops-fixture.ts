// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createDocsAgentSurface, type DocsAgentOptions } from '../../src/renderer/ai/agent-surface'
import { editorEdits } from './editor-edits'

/**
 * A detached Docs editor behind the shared agent surface: a call changes the document (or
 * only reads it) and Undo run restores it. No controller stores (ai-docs-ops.test.ts).
 */
const disposers: Array<() => void> = []
afterEach(() =>
  disposers
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)
/** runs after the test, before the fixtures made earlier are disposed */
export const cleanup = (dispose: () => void): void => {
  disposers.push(dispose)
}
export const value = <T>(reply: Reply<T>): T => {
  expect(reply.ok, reply.ok ? '' : reply.message).toBe(true)
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}
export const paragraph = (text: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type: 'docParagraph',
  attrs,
  content: text ? [{ type: 'text', text }] : [],
})
const cell = (text: string): JSONContent => ({
  type: 'docTableCell',
  content: [paragraph(text)],
})
export const table = (rows: string[][]): JSONContent => ({
  type: 'docTable',
  content: rows.map((row) => ({ type: 'docTableRow', content: row.map(cell) })),
})

export function fixture(
  content: JSONContent[],
  overrides: Partial<DocsAgentOptions> = {},
  attachmentIds: string[] = [],
) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content },
  })
  const state = { editable: true }
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => 1,
    edits: editorEdits(editor),
    editable: () => state.editable,
    getNumIds: () => ({ bullet: null, ordered: null }),
    ...overrides,
  })
  disposers.push(
    () => editor.destroy(),
    () => adapter.dispose(),
  )
  let counter = 0
  let begun = false
  const call = async (name: string, input: Record<string, unknown>): Promise<ToolExecution> => {
    if (!begun) {
      await adapter.surface.inspect({})
      value(await adapter.surface.beginRun({ runId: 'run', attachmentIds }))
      begun = true
    }
    return value(
      await adapter.surface.execute({
        runId: 'run',
        call: { id: `tool-${++counter}`, name, input },
      }),
    )
  }
  const ops = (list: Array<Record<string, unknown>>) => call('apply_ops', { ops: list })
  const undo = async () => {
    value(await adapter.surface.endRun({ runId: 'run' }))
    return value(await adapter.surface.undoRun({ runId: 'run' }))
  }
  const tools = async () =>
    value(await adapter.surface.inspect({})).manifest.tools.map((tool) => tool.name)
  return { editor, state, adapter, call, ops, undo, tools }
}
