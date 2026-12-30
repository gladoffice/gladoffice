// SPDX-License-Identifier: Apache-2.0
// File › Import Illustrator or PDF… (docs/spec/svg-editor.md, Import of .ai and PDF)
import { describe, expect, it, vi } from 'vitest'
import { readSvgFile } from '../io/svg-file'
import { testPdf, testPdfium } from '../io/vector-testing'
import { createBlankProject } from '../model/factories'
import { Editor, type EditorHost } from '../store/editor.svelte'
import { vectorDrawings } from '../io/vector-file'
import type { VectorRequest } from '../io/vector-worker'
import { importVectorDocument, openVectorFile } from './file-operations'

// jsdom has no module workers: the import runs in the test, its PDFium read from disk; a
// held import (`hold`) waits until released, so a test can cancel it while it runs
let hold: Promise<void> | null = null
vi.mock('../io/vector-run', () => ({
  runVectorImport: async (request: VectorRequest, signal?: AbortSignal) => {
    if (hold) await hold
    if (signal?.aborted) throw signal.reason
    return vectorDrawings(await testPdfium(), request.bytes, request.name, request.pages)
  },
}))

function editorWith(host: Partial<EditorHost>): Editor {
  const editor = new Editor({
    host: {
      request: () => undefined,
      exportFile: async () => false,
      pickFile: async () => null,
      ...host,
    },
  })
  editor.document.replaceProject(createBlankProject(), true)
  return editor
}

describe('Import Illustrator or PDF', () => {
  it('File › Import Illustrator or PDF opens each page in its own tab', async () => {
    const bytes = await testPdf('1 0 0 rg 0 0 50 50 re f', '0 0 1 rg 0 0 20 20 re f')
    const openNew = vi.fn()
    const editor = editorWith({ openNew, pickFile: async () => ({ name: 'art.ai', bytes }) })
    const before = editor.document.project
    await importVectorDocument(editor)

    expect(editor.document.project).toBe(before)
    const files = openNew.mock.calls.map(([file]) => file as { name: string; bytes: Uint8Array })
    expect(files.map((f) => f.name)).toEqual(['art 1.svg', 'art 2.svg'])
    const first = readSvgFile(new TextDecoder().decode(files[0]!.bytes), files[0]!.name)
    expect(Object.values(first.project.nodes).some((n) => n.type === 'path')).toBe(true)
  })

  it('a host without tabs gets the first page in this drawing, undoably', async () => {
    const bytes = await testPdf('1 0 0 rg 0 0 50 50 re f')
    const editor = editorWith({ pickFile: async () => ({ name: 'art.pdf', bytes }) })
    const before = editor.document.project
    await importVectorDocument(editor)

    expect(editor.document.project).not.toBe(before)
    expect(editor.document.isDirty()).toBe(true)
    editor.document.undo()
    expect(editor.document.project).toBe(before)
  })

  it('an .ai without PDF content shows why and opens nothing', async () => {
    const bytes = await testPdf(
      'BT /F1 8 Tf 10 50 Td (This is an Adobe Illustrator File that was saved without PDF Content.) Tj ET',
    )
    const openNew = vi.fn()
    const editor = editorWith({ openNew, pickFile: async () => ({ name: 'old.ai', bytes }) })
    const toast = vi.spyOn(editor, 'showToast')
    await importVectorDocument(editor)

    expect(openNew).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledWith({ key: 'io.vector.aiWithoutPdf' }, 'error')
  })

  it('Cancel on the importing toast stops the import and opens nothing', async () => {
    const bytes = await testPdf('1 0 0 rg 0 0 50 50 re f')
    const openNew = vi.fn()
    const editor = editorWith({ openNew, pickFile: async () => ({ name: 'big.pdf', bytes }) })
    const toast = vi.spyOn(editor, 'showToast')
    let release!: () => void
    hold = new Promise((resolve) => (release = resolve))
    const running = importVectorDocument(editor)
    await vi.waitFor(() => expect(toast).toHaveBeenCalled())
    const [message, , action] = toast.mock.calls[0]!
    expect(message).toEqual({ key: 'io.vector.importing', vars: { name: 'big.pdf' } })
    action!.onClick()
    release()
    hold = null
    await running

    expect(openNew).not.toHaveBeenCalled()
    expect(toast).toHaveBeenCalledTimes(1)
  })

  it('an .ai the shell opens fills this tab with its first page and opens the rest', async () => {
    const bytes = await testPdf('1 0 0 rg 0 0 50 50 re f', '0 0 1 rg 0 0 20 20 re f')
    const openNew = vi.fn()
    const editor = editorWith({ openNew })
    const before = editor.document.project
    await openVectorFile(editor, bytes, 'logo.ai')

    expect(editor.document.project).not.toBe(before)
    expect(Object.values(editor.document.project.nodes).some((n) => n.type === 'path')).toBe(true)
    expect(openNew.mock.calls.map(([file]) => (file as { name: string }).name)).toEqual([
      'logo 2.svg',
    ])
    // the shell's file is never handed to the worker
    expect(bytes.byteLength).toBeGreaterThan(0)
  })

  it('an .ai import whose tab closes stops and opens nothing', async () => {
    const bytes = await testPdf('1 0 0 rg 0 0 50 50 re f', '0 0 1 rg 0 0 20 20 re f')
    const openNew = vi.fn()
    const editor = editorWith({ openNew })
    const before = editor.document.project
    const closed = new AbortController()
    let release!: () => void
    hold = new Promise((resolve) => (release = resolve))
    const running = openVectorFile(editor, bytes, 'logo.ai', closed.signal)
    closed.abort()
    release()
    hold = null
    await running

    expect(editor.document.project).toBe(before)
    expect(openNew).not.toHaveBeenCalled()
  })

  it('an .ai the shell opens keeps what was drawn meanwhile and opens every page in a tab', async () => {
    const bytes = await testPdf('1 0 0 rg 0 0 50 50 re f', '0 0 1 rg 0 0 20 20 re f')
    const openNew = vi.fn()
    const editor = editorWith({ openNew })
    let release!: () => void
    hold = new Promise((resolve) => (release = resolve))
    const running = openVectorFile(editor, bytes, 'logo.ai')
    const drawn = readSvgFile(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect width="5" height="5"/></svg>',
      'x.svg',
    ).project
    editor.document.execute({ label: 'Draw', apply: () => drawn, invert: (prior) => prior })
    release()
    hold = null
    await running

    expect(editor.document.project).toBe(drawn)
    expect(openNew.mock.calls.map(([file]) => (file as { name: string }).name)).toEqual([
      'logo 1.svg',
      'logo 2.svg',
    ])
  })
})
