// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import type { DocsHost } from '../src/web/host'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { setModuleLang, t } from '@gladoffice/docs-core/i18n/locale'
import {
  exportHtml,
  loadFile,
  noteDocumentSwapped,
  type FileActionContext,
} from '../src/renderer/file-actions'
import { toBase64 } from '@gladoffice/platform/base64'
import DocumentMenu from '../src/web-svelte/DocumentMenu.svelte'
import { createDocumentCommands } from '../src/renderer/document-commands'

const fontBytes = new Uint8Array(
  readFileSync(resolve('../../packages/fonts/hosted/quattrocento/51408a14450566cb.woff2')),
)
const picture =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='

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
  document.head.querySelectorAll('[data-html-fixture]').forEach((el) => el.remove())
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

function addResources(
  context: Awaited<ReturnType<typeof exportContext>>,
  fontSource = `data:font/woff2;base64,${toBase64(fontBytes)}`,
) {
  const style = document.head.appendChild(document.createElement('style'))
  style.dataset.htmlFixture = ''
  style.textContent = `@font-face{font-family:Quattrocento;src:url("${fontSource}");font-weight:400}`
  // jsdom drops the src descriptor from its CSSOM; preserve the browser's rule text.
  Object.defineProperty(style.sheet!.cssRules[0]!, 'cssText', { value: style.textContent })
  context.editor.view.dom.style.fontFamily = 'Quattrocento'
  context.editor.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [
          {
            type: 'text',
            text: 'Exported content',
            marks: [{ type: 'docTextStyle', attrs: { font: 'Quattrocento' } }],
          },
          { type: 'docInlineImage', attrs: { dataUrl: picture, widthPx: 1, heightPx: 1 } },
        ],
      },
    ],
  })
}

async function exportFromMenu(
  context: Awaited<ReturnType<typeof exportContext>>,
  format: 'single' | 'folder',
) {
  let saving: Promise<boolean> | undefined
  const target = document.body.appendChild(document.createElement('div'))
  const menu = mount(DocumentMenu, {
    target,
    props: {
      commands: createDocumentCommands({
        hasDocument: () => true,
        print() {},
        exportHtml: (chosen) => (saving = exportHtml(context, undefined, chosen)),
        preferences() {},
        shortcuts() {},
        zoom() {},
        canIndent: () => false,
        hangingIndent() {},
      }),
      lang: 'en',
      canSave: true,
      onOpen() {},
      onSave() {},
      onSaveAs() {},
      onError(error: unknown) {
        throw error
      },
    },
  })
  try {
    flushSync()
    target.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    await tick()
    const pick = (label: string) =>
      [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
        .find((item) => item.textContent?.trim() === label)!
        .click()
    pick('Export')
    await tick()
    pick(format === 'folder' ? 'HTML (website folder .zip)' : 'HTML (single file)')
    expect(saving).toBeDefined()
    expect(await saving, JSON.stringify(context.setStatus.mock.calls)).toBe(true)
    expect(context.host.exportFile).toHaveBeenCalledOnce()
  } finally {
    await unmount(menu)
    target.remove()
  }
}

it('Docs HTML website folder exports real document content, styles, fonts and pictures', async () => {
  const context = await exportContext()
  addResources(context)
  await exportFromMenu(context, 'folder')
  const file = context.host.exportFile.mock.calls[0]![0]
  expect(file).toMatchObject({ name: 'Report-html.zip', mimeType: 'application/zip' })
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(file.bytes)
  for (const path of ['index.html', 'css/site.css', 'css/index.css', 'js/site.js', 'tokens.css'])
    expect(zip.file(path), path).not.toBeNull()
  const html = new DOMParser().parseFromString(
    await zip.file('index.html')!.async('string'),
    'text/html',
  )
  expect(html.body.textContent).toContain('Exported content')
  expect(html.querySelector('style')).toBeNull()
  expect(html.querySelector('img')!.getAttribute('src')).toMatch(/^assets\//)
  const fonts = Object.keys(zip.files).filter((path) => path.endsWith('.woff2'))
  expect(fonts).toHaveLength(1)
  expect(await zip.file(fonts[0]!)!.async('uint8array')).toEqual(fontBytes)
  const css = await zip.file('css/site.css')!.async('string')
  expect(css).toContain('../fonts/')
  expect(await zip.file(html.querySelector('img')!.getAttribute('src')!)!.async('base64')).toBe(
    picture.split(',')[1],
  )
})

it('Docs single HTML embeds local pictures and used web fonts', async () => {
  const context = await exportContext()
  addResources(context)
  await exportFromMenu(context, 'single')
  const html = exportedText(context.host)
  expect(html.includes(`data:font/woff2;base64,${toBase64(fontBytes)}`)).toBe(true)
  expect(html).toContain(picture)
  expect(context.host.exportFile.mock.calls[0]![0].name).toBe('Report.html')
})

it('Docs HTML export reports a font that could not be embedded and offers a retry', async () => {
  const context = await exportContext()
  addResources(context, `${location.origin}/document-font.woff2`)
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(null, { status: 503 }))
  expect(await exportHtml(context)).toBe(false)
  expect(context.host.exportFile).not.toHaveBeenCalled()
  expect(context.setStatus).toHaveBeenLastCalledWith(expect.stringContaining('then export again'))
  fetcher.mockImplementation(
    async () => new Response(fontBytes, { headers: { 'content-type': 'font/woff2' } }),
  )
  expect(await exportHtml(context)).toBe(true)
  expect(exportedText(context.host)).not.toContain('/document-font.woff2')
})

it('Docs HTML resource preparation cancels after source replacement', async () => {
  const context = await exportContext()
  context.editor.commands.insertContent({
    type: 'docInlineImage',
    attrs: { dataUrl: `${location.origin}/local-picture.png`, widthPx: 1, heightPx: 1 },
  })
  let release!: (response: Response) => void
  const fetching = new Promise<Response>((resolve) => {
    release = resolve
  })
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(() => fetching)
  const pending = exportHtml(context, undefined, 'folder')
  await vi.waitFor(() =>
    expect(fetcher, JSON.stringify(context.setStatus.mock.calls)).toHaveBeenCalled(),
  )
  noteDocumentSwapped(context.editor)
  release(
    new Response(
      Uint8Array.from(atob(picture.split(',')[1]!), (char) => char.charCodeAt(0)),
      { headers: { 'content-type': 'image/png' } },
    ),
  )
  expect(await pending).toBe(false)
  expect(context.host.exportFile).not.toHaveBeenCalled()
})

it('Docs exports a real DOCX fixture in both HTML formats', async () => {
  const context = await exportContext()
  const bytes = new Uint8Array(
    readFileSync(resolve('tests/pagination-corpus/docx/17-single-page.docx')),
  )
  context.doc.parsed = await parseDocx(bytes)
  context.editor.commands.setContent(blocksToPmDoc(context.doc.parsed.blocks) as never)
  const text = context.editor.state.doc.textContent
  expect(text.length).toBeGreaterThan(10)
  for (const format of ['single', 'folder'] as const) {
    expect(await exportHtml(context, undefined, format)).toBe(true)
    const file = context.host.exportFile.mock.calls.at(-1)![0]
    let html: string
    if (format === 'single') html = new TextDecoder().decode(file.bytes)
    else {
      const { default: JSZip } = await import('jszip')
      html = await (await JSZip.loadAsync(file.bytes)).file('index.html')!.async('string')
    }
    expect(new DOMParser().parseFromString(html, 'text/html').body.textContent).toContain(text)
  }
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
    // only the click's own feedback (shell.md, Long actions), nothing after the change
    expect(context.setStatus.mock.calls).toEqual(
      change === 'closed before request' ? [] : [[t('appExportingHtml')]],
    )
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
  // only the click's own feedback (shell.md, Long actions), nothing after the newer open
  expect(context.setStatus.mock.calls).toEqual([[t('appExportingHtml')]])
  nextSource.reject(new Error('New source unavailable'))
  parsing.next = null
  expect(await opening).toBe('failed')
})
