// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import type { DocsHost } from '../src/web/host'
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
const parsing = vi.hoisted(() => ({ next: null as Promise<never> | null }))
vi.mock('../src/renderer/parse-off-thread', async (original) => {
  const actual = await original<typeof import('../src/renderer/parse-off-thread')>()
  return {
    ...actual,
    parseDocxOffThread: (...args: Parameters<typeof actual.parseDocxOffThread>) =>
      parsing.next ?? actual.parseDocxOffThread(...args),
  }
})

const exportedText = (host: { exportFile: ReturnType<typeof vi.fn<DocsHost['exportFile']>> }) =>
  new TextDecoder().decode(host.exportFile.mock.calls[0][0].bytes)

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function exportContext(text = 'Exported content') {
  setModuleLang('en')
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text }] }],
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
    host: { exportFile: vi.fn<DocsHost['exportFile']>(async () => true) },
    setStatus: vi.fn(),
  }
}

it('Docs HTML export uses the injected host and preserves document content', async () => {
  const first = await exportContext()
  const second = await exportContext()
  expect(await exportHtml(first)).toBe(true)
  expect(first.host.exportFile).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'Report.html', mimeType: 'text/html' }),
  )
  const html = exportedText(first.host)
  expect(html).toContain('Exported content')
  expect(html).toContain('<title>Report</title>')
  expect(html).not.toContain('contenteditable')
  expect(second.host.exportFile).not.toHaveBeenCalled()
  expect(first.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('Report.html'))
})

it('Docs HTML export declares the language of a Chinese, an Arabic and an English document', async () => {
  const cases = [
    ['春节快乐，万事如意，欢迎光临我们的新店', '<html lang="zh">'],
    ['مرحبا بكم في معرض الكتاب السنوي', '<html lang="ar" dir="rtl">'],
    ['Join us for a night of music and good food', '<html lang="en">'],
  ] as const
  for (const [text, tag] of cases) {
    const context = await exportContext(text)
    setModuleLang('fr')
    expect(await exportHtml(context)).toBe(true)
    const html = exportedText(context.host)
    expect(html.match(/<html[^>]*>/)?.[0], text).toBe(tag)
    // the content keeps the editor's own layout direction
    if (tag.includes('rtl')) expect(html).toMatch(/<div class="doc" dir="ltr"/)
  }
  // too little text to tell: the interface language
  const context = await exportContext('2026')
  setModuleLang('fr')
  expect(await exportHtml(context)).toBe(true)
  expect(exportedText(context.host)).toContain('<html lang="fr">')
})

it('Docs HTML export reports cancellation and host failures', async () => {
  const context = await exportContext()
  const canceled = { ...context, host: { exportFile: vi.fn(async () => false) } }
  expect(await exportHtml(canceled)).toBe(false)
  expect(canceled.setStatus).toHaveBeenLastCalledWith(expect.stringMatching(/cancel/i))
  const failed = {
    ...context,
    host: {
      exportFile: vi.fn(async (): Promise<boolean> => {
        throw new Error('Storage unavailable')
      }),
    },
  }
  expect(await exportHtml(failed)).toBe(false)
  expect(failed.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('Storage unavailable'))
})

it('Docs HTML export handles thrown picker cancellation and IO failure', async () => {
  const context = await exportContext()
  const before = context.editor.getJSON()
  context.host.exportFile.mockRejectedValueOnce(new DOMException('Picker closed', 'AbortError'))
  expect(await exportHtml(context)).toBe(false)
  expect(context.setStatus).toHaveBeenLastCalledWith(expect.stringMatching(/cancel/i))
  context.host.exportFile.mockRejectedValueOnce(new Error('Disk full'))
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
    expect(context.host.exportFile).not.toHaveBeenCalled()
    expect(context.setStatus).not.toHaveBeenCalled()
  },
)

it.each(['closed success', 'closed failure', 'replaced success', 'replaced failure'])(
  'Docs HTML export ignores stale completion and failure status: %s',
  async (change) => {
    const context = await exportContext()
    const result = deferred<boolean>()
    context.host.exportFile.mockImplementationOnce(() => result.promise)
    const pending = exportHtml(context)
    await vi.waitFor(() => expect(context.host.exportFile).toHaveBeenCalledOnce())
    if (change.startsWith('closed')) context.editor.destroy()
    else noteDocumentSwapped(context.editor)
    context.setStatus.mockClear()
    if (change.endsWith('failure')) result.reject(new Error('Old destination failed'))
    else result.resolve(true)
    expect(await pending).toBe(false)
    expect(context.setStatus).not.toHaveBeenCalled()
  },
)

it('Docs HTML export snapshots its bytes before later document edits', async () => {
  const context = await exportContext()
  const result = deferred<boolean>()
  context.host.exportFile.mockImplementationOnce(() => result.promise)
  const pending = exportHtml(context)
  await vi.waitFor(() => expect(context.host.exportFile).toHaveBeenCalledOnce())
  context.editor.commands.insertContent(' Later edit.')
  result.resolve(true)
  expect(await pending).toBe(true)
  expect(exportedText(context.host)).toContain('Exported content')
  expect(exportedText(context.host)).not.toContain('Later edit.')
  expect(context.editor.state.doc.textContent).toContain('Later edit.')
})

it('Docs HTML export cancels when a newer open starts before content capture', async () => {
  const context = await exportContext()
  const nextSource = deferred<never>()
  parsing.next = nextSource.promise
  const exporting = exportHtml(context)
  // Only the parse and its failure path run; no other setters are used.
  const opening = loadFile(context as unknown as FileActionContext, {
    path: 'Next.docx',
    name: 'Next.docx',
    hash: 'next',
    bytes: new Uint8Array([1]),
  })
  expect(await exporting).toBe(false)
  expect(context.host.exportFile).not.toHaveBeenCalled()
  expect(context.setStatus).not.toHaveBeenCalled()
  nextSource.reject(new Error('New source unavailable'))
  parsing.next = null
  expect(await opening).toBe('failed')
})
