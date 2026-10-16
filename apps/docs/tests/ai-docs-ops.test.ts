// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import type { Reply, ToolExecution } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createDocsAgentSurface, type DocsAgentOptions } from '../src/renderer/ai/agent-surface'

/**
 * The 2026-10-17 Docs agent additions, each through the shared surface: the call
 * changes the document (or only reads it) and Undo run restores it.
 */
const disposers: Array<() => void> = []
afterEach(() =>
  disposers
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)
const value = <T>(reply: Reply<T>): T => {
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

export function fixture(content: JSONContent[], overrides: Partial<DocsAgentOptions> = {}) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content },
  })
  const state = { editable: true }
  const adapter = createDocsAgentSurface({
    getEditor: () => editor,
    getSourceGeneration: () => 1,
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
      value(await adapter.surface.beginRun({ runId: 'run', attachmentIds: [] }))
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

describe('find_text', () => {
  it('lists matches with block indexes, table cells and occurrences without editing', async () => {
    const f = fixture([
      paragraph('Alpha beta alpha.'),
      table([
        ['x', 'y'],
        ['z', 'ALPHA cell'],
      ]),
      paragraph('No hit here.'),
    ])
    f.state.editable = false
    expect(await f.tools()).toContain('find_text')
    const before = f.editor.getJSON()
    const found = await f.call('find_text', { query: 'alpha' })
    expect(found.isError).toBeUndefined()
    expect(found.mutated).toBe(false)
    expect(found.output).toContain('3 matches')
    expect(found.output).toContain('- block 0, offset 0, occurrence 1: "Alpha"')
    expect(found.output).toContain('- block 0, offset 11, occurrence 1: "alpha"')
    expect(found.output).toContain('- block 1, table cell row 1 col 1, offset 0, occurrence 1')
    const exact = await f.call('find_text', { query: 'alpha', matchCase: true })
    expect(exact.output).toContain('1 match:')
    const regex = await f.call('find_text', { query: 'b\\w+a', mode: 'regex' })
    expect(regex.output).toContain('"beta"')
    const capped = await f.call('find_text', { query: 'a', maxResults: 1 })
    expect(capped.output).toMatch(/matches; the first 1 are listed/)
    expect((await f.call('find_text', { query: 'zzz' })).output).toBe('No match for "zzz".')
    const bad = await f.call('find_text', { query: '(', mode: 'regex' })
    expect(bad).toMatchObject({ isError: true, output: 'the pattern is not valid' })
    expect(f.editor.getJSON()).toEqual(before)
  })
})
