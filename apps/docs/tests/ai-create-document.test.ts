// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { executeTool } from '@gladoffice/docs-core/ai/tools'
import { bindDocsHost, type DocsHost } from '@gladoffice/docs-core/host'

const editors = new Set<Editor>()
afterEach(() => {
  for (const editor of editors) editor.destroy()
  editors.clear()
})

function createEditor(): Editor {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          attrs: { docxIndex: null },
          content: [{ type: 'text', text: 'x' }],
        },
      ],
    },
  })
  editors.add(editor)
  return editor
}

const NUM_IDS = { bullet: null, ordered: null }

/** Run one create_document call with an injected host. */
async function runWithHost(
  createDocument: NonNullable<DocsHost['createDocument']>,
  input: Record<string, unknown>,
) {
  const editor = createEditor()
  const dispose = bindDocsHost(editor, { createDocument })
  try {
    return await executeTool(editor, { id: 't1', name: 'create_document', input }, NUM_IDS)
  } finally {
    dispose()
  }
}

describe('create_document tool', () => {
  it('defaults to docx and forwards the request', async () => {
    const createDocument = vi.fn(async () => ({ ok: true }))
    const exec = await runWithHost(createDocument, {
      title: 'Summary',
      content: '<h1>Summary</h1><p>Body</p>',
    })
    expect(exec.isError).toBeUndefined()
    expect(createDocument).toHaveBeenCalledWith({
      type: 'docx',
      title: 'Summary',
      content: '<h1>Summary</h1><p>Body</p>',
    })
    expect(exec.output).toContain('Summary.docx')
    expect(exec.mutated).toBe(false)
  })

  it('reports the written path for direct-write types', async () => {
    const createDocument = vi.fn(async () => ({ ok: true, path: '/tmp/Summary.pdf' }))
    const exec = await runWithHost(createDocument, {
      type: 'pdf',
      title: 'Summary',
      content: '<p>Body</p>',
    })
    expect(exec.isError).toBeUndefined()
    expect(exec.output).toContain('/tmp/Summary.pdf')
  })

  it('rejects bad input without calling the bridge', async () => {
    const createDocument = vi.fn(async () => ({ ok: true }))
    for (const input of [
      { type: 'xlsx', title: 'T', content: '<p>x</p>' },
      { title: '  ', content: '<p>x</p>' },
      { title: 'T', content: '   ' },
    ]) {
      const exec = await runWithHost(createDocument, input)
      expect(exec.isError).toBe(true)
    }
    expect(createDocument).not.toHaveBeenCalled()
  })

  it('rejects docx content that parses into no blocks, so the model can retry', async () => {
    const createDocument = vi.fn(async () => ({ ok: true }))
    const exec = await runWithHost(createDocument, { title: 'T', content: '<p></p>' })
    expect(exec.isError).toBe(true)
    expect(createDocument).not.toHaveBeenCalled()
  })

  it('skips the HTML validation for markdown targets', async () => {
    const createDocument = vi.fn(async () => ({ ok: true, path: '/tmp/notes.md' }))
    const exec = await runWithHost(createDocument, {
      type: 'md',
      title: 'notes',
      content: '# Notes\n\n- a\n- b',
    })
    expect(exec.isError).toBeUndefined()
    expect(createDocument).toHaveBeenCalledOnce()
  })

  it('surfaces a main-process failure', async () => {
    const createDocument = vi.fn(async () => ({ ok: false, error: 'disk full' }))
    const exec = await runWithHost(createDocument, { title: 'T', content: '<p>x</p>' })
    expect(exec.isError).toBe(true)
    expect(exec.output).toContain('disk full')
  })
})
