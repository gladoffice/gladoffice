// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import {
  exportHtml,
  loadFile,
  noteDocumentSwapped,
  type FileActionContext,
} from '../src/renderer/file-actions'

vi.mock('react', () => {
  throw new Error('File actions must load without React')
})

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function exportContext() {
  setModuleLang('en')
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Exported content' }] }],
    },
  })
  editors.push(editor)
  return {
    editor,
    doc: {
      parsed: await parseDocx(await buildBlankDocx()),
      filePath: null,
      fileName: 'Report.docx',
      hash: '',
    },
    host: {
      exportHtml: vi.fn<DesktopApi['exportHtml']>(async () => ({ ok: true, path: 'Report.html' })),
    },
    setStatus: vi.fn(),
  }
}

it('Docs HTML export uses the injected host and preserves document content', async () => {
  const first = await exportContext()
  const second = await exportContext()
  expect(await exportHtml(first, 'chosen.html')).toBe(true)
  expect(first.host.exportHtml).toHaveBeenCalledExactlyOnceWith(
    'Report.docx',
    expect.stringContaining('Exported content'),
    'chosen.html',
  )
  const html = first.host.exportHtml.mock.calls[0][1]
  expect(html).toContain('<title>Report</title>')
  expect(html).not.toContain('contenteditable')
  expect(second.host.exportHtml).not.toHaveBeenCalled()
  expect(first.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('Report.html'))
})

it('Docs HTML export reports cancellation and host failures', async () => {
  const context = await exportContext()
  const canceled = { ...context, host: { exportHtml: vi.fn(async () => ({ ok: false })) } }
  expect(await exportHtml(canceled)).toBe(false)
  expect(canceled.setStatus).toHaveBeenLastCalledWith(expect.stringMatching(/cancel/i))
  const failed = {
    ...context,
    host: { exportHtml: vi.fn(async () => ({ ok: false, error: 'Storage unavailable' })) },
  }
  expect(await exportHtml(failed)).toBe(false)
  expect(failed.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('Storage unavailable'))
})

it('Docs HTML export handles thrown picker cancellation and IO failure', async () => {
  const context = await exportContext()
  const before = context.editor.getJSON()
  context.host.exportHtml.mockRejectedValueOnce(new DOMException('Picker closed', 'AbortError'))
  expect(await exportHtml(context)).toBe(false)
  expect(context.setStatus).toHaveBeenLastCalledWith(expect.stringMatching(/cancel/i))
  context.host.exportHtml.mockRejectedValueOnce(new Error('Disk full'))
  expect(await exportHtml(context)).toBe(false)
  expect(context.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('Disk full'))
  expect(context.editor.getJSON()).toEqual(before)
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept
    reject = fail
  })
  return { promise, resolve, reject }
}

it.each(['closed before request', 'closed while waiting', 'replaced while waiting'])(
  'Docs HTML export rejects closed and replaced sources before reading content: %s',
  async (change) => {
    const context = await exportContext()
    if (change === 'closed before request') context.editor.destroy()
    const pending = exportHtml(context)
    if (change === 'closed while waiting') context.editor.destroy()
    if (change === 'replaced while waiting') {
      noteDocumentSwapped(context.editor)
      context.editor.commands.setContent('<p>Replacement document</p>')
    }
    expect(await pending).toBe(false)
    expect(context.host.exportHtml).not.toHaveBeenCalled()
    expect(context.setStatus).not.toHaveBeenCalled()
  },
)

it.each(['closed success', 'closed failure', 'replaced success', 'replaced failure'])(
  'Docs HTML export ignores stale completion and failure status: %s',
  async (change) => {
    const context = await exportContext()
    const result = deferred<Awaited<ReturnType<DesktopApi['exportHtml']>>>()
    context.host.exportHtml.mockImplementationOnce(() => result.promise)
    const pending = exportHtml(context)
    await vi.waitFor(() => expect(context.host.exportHtml).toHaveBeenCalledOnce())
    if (change.startsWith('closed')) context.editor.destroy()
    else noteDocumentSwapped(context.editor)
    context.setStatus.mockClear()
    if (change.endsWith('failure')) result.reject(new Error('Old destination failed'))
    else result.resolve({ ok: true, path: 'Old document.html' })
    expect(await pending).toBe(false)
    expect(context.setStatus).not.toHaveBeenCalled()
  },
)

it('Docs HTML export snapshots its bytes before later document edits', async () => {
  const context = await exportContext()
  const result = deferred<Awaited<ReturnType<DesktopApi['exportHtml']>>>()
  context.host.exportHtml.mockImplementationOnce(() => result.promise)
  const pending = exportHtml(context)
  await vi.waitFor(() => expect(context.host.exportHtml).toHaveBeenCalledOnce())
  context.editor.commands.insertContent(' Later edit.')
  result.resolve({ ok: true, path: 'Report.html' })
  expect(await pending).toBe(true)
  expect(context.host.exportHtml.mock.calls[0][1]).toContain('Exported content')
  expect(context.host.exportHtml.mock.calls[0][1]).not.toContain('Later edit.')
  expect(context.editor.state.doc.textContent).toContain('Later edit.')
})

it('Docs HTML export cancels when a newer open starts before content capture', async () => {
  const context = await exportContext()
  const nextSource = deferred<Response>()
  vi.spyOn(globalThis, 'fetch').mockImplementationOnce(() => nextSource.promise)
  const exporting = exportHtml(context)
  // Only the pre-open fetch and its failure path run; no other setters are used.
  const opening = loadFile(context as unknown as FileActionContext, {
    path: 'Next.docx',
    name: 'Next.docx',
    hash: 'next',
    dataUrl: 'blob:next-document',
  })
  expect(await exporting).toBe(false)
  expect(context.host.exportHtml).not.toHaveBeenCalled()
  expect(context.setStatus).not.toHaveBeenCalled()
  nextSource.reject(new Error('New source unavailable'))
  expect(await opening).toBe('failed')
})
