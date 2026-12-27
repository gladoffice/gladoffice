// SPDX-License-Identifier: Apache-2.0
import { createDocsAgentStores } from '../src/renderer/ai/store-access'
// The in-app Docs agent's style and note tools through the real document controller's
// stores (docs/spec/docs-shared-agent.md): list_styles, read_notes, insert_endnote,
// edit_note and delete_note change what the document saves, and Undo run restores it.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { Reply } from '@gladoffice/platform'
import { parseDocx } from '@gladoffice/docx-engine'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { currentDocGeneration } from '../src/renderer/file-actions'
import { createDocsAgentSurface } from '../src/renderer/ai/agent-surface'
import { testHost } from './helpers/docs-host'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }
const cleanup: Array<() => void> = []
beforeEach(() => vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null))
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
  vi.restoreAllMocks()
})

function ok<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}

async function openRun() {
  const root = document.body.appendChild(document.createElement('div'))
  let doc!: ReturnType<typeof createDocumentController>
  const release = runtimeRoot(() => {
    doc = createDocumentController({ host: testHost(), lang: () => 'en', root: () => root })
    doc.editor.unmount()
    doc.editor.mount(root)
  })
  cleanup.push(() => {
    release()
    root.remove()
  })
  await vi.waitFor(() => expect(doc.doc).not.toBeNull())
  doc.editor.setOptions({
    editorProps: { ...doc.editor.options.editorProps, handleScrollToSelection: () => true },
  })
  doc.editor.commands.setContent({
    type: 'doc',
    content: ['First claim here.', 'Second claim here.'].map((text, docxIndex) => ({
      type: 'docParagraph',
      attrs: { docxIndex },
      content: [{ type: 'text', text }],
    })),
  })
  flushSync()
  const agent = createDocsAgentSurface({
    getEditor: () => doc.editor,
    getSourceGeneration: () => currentDocGeneration(doc.editor),
    edits: doc.edits,
    editable: () => true,
    getNumIds: () => ({ bullet: null, ordered: null }),
    stores: createDocsAgentStores(doc.agentStores),
  })
  cleanup.push(() => agent.dispose())
  await agent.surface.inspect({})
  ok(await agent.surface.beginRun({ runId: 'e1', attachmentIds: [] }))
  const offered = ok(await agent.surface.inspect({})).manifest.tools.map((tool) => tool.name)
  let seq = 0
  const run = async (name: string, input: Record<string, unknown> = {}) => {
    const out = ok(
      await agent.surface.execute({ runId: 'e1', call: { id: `c${++seq}`, name, input } }),
    )
    flushSync()
    return out
  }
  const undoRun = async () => {
    ok(await agent.surface.endRun({ runId: 'e1' }))
    return ok(await agent.surface.undoRun({ runId: 'e1' }))
  }
  const saved = async () => parseDocx((await doc.serializeDocument()).bytes)
  return { doc, offered, run, undoRun, saved }
}

const noteRefs = (doc: Awaited<ReturnType<typeof openRun>>['doc']) => {
  const refs: string[] = []
  doc.editor.state.doc.descendants((node) => {
    if (node.type.name === 'docNoteRef') refs.push(`${node.attrs.kind}:${node.attrs.id}`)
  })
  return refs
}

it('list_styles lists the document styles, a style defined in the run marked unsaved', async () => {
  const f = await openRun()
  expect(f.offered).toContain('list_styles')
  const before = await f.run('list_styles')
  expect(before.isError).not.toBe(true)
  expect(before.mutated).toBe(false)
  expect(before.output).toMatch(/^Normal\b.*paragraph/m)
  expect(before.output).toMatch(/^Heading1\b.*heading 1/m)
  expect(before.output).not.toContain('E1Quote')
  await f.run('define_style', {
    styleId: 'E1Quote',
    name: 'E1 quote',
    paragraph: { align: 'center' },
  })
  const after = await f.run('list_styles')
  expect(after.output).toMatch(/^E1Quote \(E1 quote\): paragraph.*unsaved/m)
})

it('read_notes lists footnotes and endnotes with ids, blocks and text from the live stores', async () => {
  const f = await openRun()
  expect(f.offered).toContain('read_notes')
  await f.run('insert_footnote', { blockIndex: 0, text: 'Footnote source.' })
  await f.run('insert_endnote', { blockIndex: 1, afterText: 'Second', text: 'Endnote source.' })
  const read = await f.run('read_notes')
  expect(read.isError).not.toBe(true)
  expect(read.mutated).toBe(false)
  const foot = f.doc.footnotes[0]!
  const end = f.doc.endnotes[0]!
  expect(read.output).toContain('Footnote source.')
  expect(read.output).toContain('Endnote source.')
  expect(read.output).toContain(foot.id)
  expect(read.output).toContain(end.id)
  expect(read.output).toMatch(/block 0/)
  expect(read.output).toMatch(/block 1/)
})

it('insert_endnote writes the endnote and its mark into the saved document; Undo run removes both', async () => {
  const f = await openRun()
  const result = await f.run('insert_endnote', {
    blockIndex: 0,
    afterText: 'First',
    text: 'See the appendix.',
  })
  expect(result.isError, result.output).not.toBe(true)
  expect(result.mutated).toBe(true)
  expect(f.doc.endnotes.map((note) => note.text)).toEqual(['See the appendix.'])
  const id = f.doc.endnotes[0]!.id
  expect(noteRefs(f.doc)).toEqual([`endnote:${id}`])
  // the mark follows "First"
  const first = f.doc.editor.state.doc.child(0)
  expect(first.child(1).type.name).toBe('docNoteRef')
  expect(first.child(0).text).toBe('First')
  const reopened = await f.saved()
  expect(reopened.endnotes.map((note) => note.text)).toEqual(['See the appendix.'])
  expect(await f.undoRun()).toBe('undone')
  flushSync()
  expect(f.doc.endnotes).toEqual([])
  expect(noteRefs(f.doc)).toEqual([])
})

it('edit_note changes the note text in the store and the save, keeping its id and mark', async () => {
  const f = await openRun()
  await f.run('insert_endnote', { blockIndex: 1, text: 'Source: annual report.' })
  const id = f.doc.endnotes[0]!.id
  const edit = await f.run('edit_note', {
    kind: 'endnote',
    id,
    find: 'annual',
    replace: 'quarterly',
  })
  expect(edit.isError, edit.output).not.toBe(true)
  expect(edit.output).toContain('1 occurrence')
  expect(f.doc.endnotes).toEqual([
    expect.objectContaining({ id, text: 'Source: quarterly report.' }),
  ])
  expect(noteRefs(f.doc)).toEqual([`endnote:${id}`])
  const reopened = await f.saved()
  expect(reopened.endnotes.map((note) => note.text)).toEqual(['Source: quarterly report.'])
  const missing = await f.run('edit_note', { kind: 'endnote', id, find: 'annual', replace: 'x' })
  expect(missing.isError).toBe(true)
  expect(f.doc.endnotes[0]!.text).toBe('Source: quarterly report.')
})

it('delete_note removes the note and its reference mark from the store and the save', async () => {
  const f = await openRun()
  await f.run('insert_footnote', { blockIndex: 0, text: 'Keep me.' })
  await f.run('insert_footnote', { blockIndex: 1, text: 'Drop me.' })
  const drop = f.doc.footnotes.find((note) => note.text === 'Drop me.')!
  const keep = f.doc.footnotes.find((note) => note.text === 'Keep me.')!
  const result = await f.run('delete_note', { kind: 'footnote', id: drop.id })
  expect(result.isError, result.output).not.toBe(true)
  expect(f.doc.footnotes.map((note) => note.text)).toEqual(['Keep me.'])
  expect(noteRefs(f.doc)).toEqual([`footnote:${keep.id}`])
  expect(f.doc.editor.state.doc.child(1).textContent).toBe('Second claim here.')
  const reopened = await f.saved()
  expect(reopened.footnotes.map((note) => note.text)).toEqual(['Keep me.'])
  const unknown = await f.run('delete_note', { kind: 'footnote', id: drop.id })
  expect(unknown.isError).toBe(true)
  expect(unknown.output).toContain('read_notes')
})
