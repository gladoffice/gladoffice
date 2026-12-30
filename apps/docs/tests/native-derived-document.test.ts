// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Blob as NodeBlob } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { URL as NodeURL } from 'node:url'
import { flushSync } from 'svelte'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { deleteColumn } from '@tiptap/pm/tables'
import JSZip from 'jszip'
import { buildBlankDocx } from '@gladoffice/docx-engine'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { createMarkdownCommands } from '../src/renderer/markdown-commands'
import { mountEditor } from '../src/web/mount'
import type { DocsHost } from '../src/web/host'
import { editDuringSave } from '../../../tools/testing/edit-during-save.mjs'

// The office converter is not deployed in these tests: its availability probe would
// otherwise read convert/manifest.json, which is not the network use these tests guard.
vi.mock('@gladoffice/office-convert', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/office-convert')>()),
  available: async () => false,
}))

const cleanups: (() => void | Promise<void>)[] = []
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const bridge = () =>
  (window as unknown as { __gladofficeDocs?: { editor: Editor; getStatus(): string } })
    .__gladofficeDocs
// The host the entry hands its controller: View › New Window calls it.
const hosts = vi.hoisted(() => ({
  last: undefined as DocsHost | undefined,
  controller: undefined as
    import('../src/renderer/document-controller.svelte').DocumentController | undefined,
}))
vi.mock('../src/renderer/document-controller.svelte', async (original) => {
  const actual = await original<typeof import('../src/renderer/document-controller.svelte')>()
  return {
    ...actual,
    createDocumentController: (options: Parameters<typeof actual.createDocumentController>[0]) => {
      hosts.last = options.host
      return (hosts.controller = actual.createDocumentController(options))
    },
  }
})

beforeEach(() => {
  localStorage.clear()
  document.title = ''
  // These are real in-memory browser APIs, so local source fetch stays real.
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('URL', NodeURL)
  if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto)
  vi.spyOn(globalThis, 'fetch')
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.stubGlobal('matchMedia', (media: string) =>
    Object.assign(new EventTarget(), {
      matches: false,
      media,
      onchange: null,
      addListener() {},
      removeListener() {},
    }),
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      status: 'loaded',
      ready: Promise.resolve(),
      check: () => true,
      load: async () => [],
    }),
  })
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
  })
  Element.prototype.scrollTo ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  const urls = vi
    .mocked(fetch)
    .mock.calls.map(([input]) =>
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    )
  expect(urls.every((url) => url.startsWith('blob:nodedata:'))).toBe(true)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
  delete (window as unknown as Record<string, unknown>).__gladofficeDocs
  delete (window as unknown as Record<string, unknown>).__gladofficeControl
})

function context(file?: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onSaveAsFirst: vi.fn(),
    exportFile: vi.fn(async () => true),
    openNew: vi.fn(),
    platform: {
      files: {
        open: vi.fn(async () => []),
        openHandles: vi.fn(async () => []),
        save: vi.fn(async (saved) => saved),
        export: vi.fn(async () => 'download' as const),
        fromFile: vi.fn(),
        get: vi.fn(),
        recent: vi.fn(async () => []),
        forget: vi.fn(async () => {}),
        lastSaveResult: vi.fn(),
      },
      settings: { get: vi.fn(async (_key, fallback) => fallback), set: vi.fn() },
      autosave: { put: vi.fn(), get: vi.fn(), list: vi.fn(async () => []), remove: vi.fn() },
      dialogs: { confirm: vi.fn(async () => true), alert: vi.fn() },
    },
  }
}
async function source(): Promise<OfficeFile> {
  const zip = await JSZip.loadAsync(await buildBlankDocx())
  const xml = await zip.file('word/document.xml')!.async('string')
  zip.file(
    'word/document.xml',
    xml.replace('<w:p/>', '<w:p><w:r><w:t>Original document.</w:t></w:r></w:p>'),
  )
  zip.file('customXml/preserved.xml', '<extension>Preserve the original archive.</extension>')
  return {
    id: 'derived-source',
    name: 'Source.docx',
    mimeType: DOCX_MIME,
    lastModified: 1234,
    bytes: await zip.generateAsync({ type: 'uint8array' }),
  }
}
async function open(options: { file?: OfficeFile | null; canDerive?: boolean } = {}) {
  const ctx = context(options.file === null ? undefined : (options.file ?? (await source())))
  if (options.canDerive === false) delete ctx.openNew
  const target = document.body.appendChild(document.createElement('div'))
  const blank = vi.fn()
  window.addEventListener('gladoffice-new-request', blank)
  cleanups.push(() => window.removeEventListener('gladoffice-new-request', blank))
  const handle = await mountEditor(target, ctx)
  const api = hosts.last!
  let disposed = false
  const dispose = async () => {
    if (disposed) return
    disposed = true
    handle.dispose()
    await Promise.resolve()
    flushSync()
  }
  cleanups.push(dispose)
  return { ctx, target, handle, api, blank, dispose }
}
async function ready(view: Awaited<ReturnType<typeof open>>) {
  // a save answers "not ready" until the opened file has loaded
  const file = await vi.waitFor(() => view.handle.save(), { timeout: 10_000 })
  await vi.waitFor(() => expect(bridge()?.editor.isDestroyed).toBe(false))
  return { editor: bridge()!.editor, file }
}
function append(editor: Editor, text: string) {
  flushSync(() =>
    editor.view.dispatch(
      closeHistory(editor.state.tr).insertText(text, editor.state.doc.content.size - 1),
    ),
  )
}
function copied(view: Awaited<ReturnType<typeof open>>) {
  expect(view.ctx.openNew).toHaveBeenCalledOnce()
  expect(view.blank).not.toHaveBeenCalled()
  expect(view.ctx.platform.files.save).not.toHaveBeenCalled()
  expect(view.ctx.platform.files.export).not.toHaveBeenCalled()
  return vi.mocked(view.ctx.openNew!).mock.calls[0][0]
}
async function documentXml(file: OfficeFile) {
  return (await JSZip.loadAsync(file.bytes)).file('word/document.xml')!.async('string')
}

it('Docs Save and Save As report the fonts left out of the file', async () => {
  const view = await open()
  const { editor } = await ready(view)
  editor.commands.selectAll()
  editor.commands.setMark('docTextStyle', { fontAscii: 'Lost Sans' })
  const fonts = { embed: true, scope: 'font' as const, families: ['Lost Sans'] }
  expect((await view.handle.save({ format: 'gladdoc', fonts })).unembedded).toEqual(['Lost Sans'])
  expect((await view.handle.save({ format: 'html' })).unembedded).toBeUndefined()
  expect((await view.handle.save({ background: true })).unembedded).toBeUndefined()
  expect((await view.handle.save()).unembedded).toEqual(['Lost Sans'])
})

it('Docs New Window derives a saved document without changing the source', async () => {
  const view = await open()
  const { editor, file } = await ready(view)
  const titleCalls = vi.mocked(view.ctx.onTitle).mock.calls.length
  await view.api.openCopy()
  const copy = copied(view)
  expect(copy).toMatchObject({ name: file.name, mimeType: file.mimeType, bytes: file.bytes })
  expect(copy.id).not.toBe(file.id)
  expect(copy.id).toMatch(/^[0-9a-f-]{36}$/i)
  expect(copy.bytes).not.toBe(file.bytes)
  expect(copy.bytes).not.toBe(view.ctx.file!.bytes)
  expect(bridge()!.editor).toBe(editor)
  expect(editor.state.doc.textContent).toBe('Original document.')
  expect(vi.mocked(view.ctx.onTitle).mock.calls).toHaveLength(titleCalls)
  expect(view.ctx.onDirty).toHaveBeenLastCalledWith(false)
  copy.bytes[0] ^= 0xff
  expect(await view.handle.save()).toEqual(file)
})

it('Docs New Window includes unsaved edits and preserves source undo and dirty state', async () => {
  const view = await open()
  const { editor, file } = await ready(view)
  append(editor, ' Unsaved edit.')
  await view.api.openCopy()
  const copy = copied(view)
  expect(copy.id).not.toBe(file.id)
  expect(copy).toMatchObject({ name: file.name, mimeType: DOCX_MIME })
  expect(await documentXml(copy)).toContain('Unsaved edit.')
  expect(bridge()!.editor).toBe(editor)
  await vi.waitFor(() => expect(view.ctx.onDirty).toHaveBeenLastCalledWith(true))
  const stillSource = await view.handle.save()
  expect(stillSource).toMatchObject({ id: file.id, name: file.name, mimeType: file.mimeType })
  expect(await documentXml(stillSource)).toContain('Unsaved edit.')
  flushSync(() => expect(editor.commands.undo()).toBe(true))
  expect(editor.state.doc.textContent).toBe('Original document.')
  flushSync(() => expect(editor.commands.redo()).toBe(true))
  expect(editor.state.doc.textContent).toBe('Original document. Unsaved edit.')
})

it('Docs New Window copies a pathless edited document', async () => {
  const view = await open({ file: null })
  const { editor, file } = await ready(view)
  const titleCalls = vi.mocked(view.ctx.onTitle).mock.calls.length
  append(editor, 'New unsaved content.')
  await view.api.openCopy()
  const copy = copied(view)
  expect(copy.id).not.toBe(file.id)
  expect(copy.name).toBe(file.name)
  expect(copy.mimeType).toBe(DOCX_MIME)
  expect(await documentXml(copy)).toContain('New unsaved content.')
  expect(editor.state.doc.textContent).toBe('New unsaved content.')
  expect(bridge()!.editor).toBe(editor)
  expect(vi.mocked(view.ctx.onTitle).mock.calls).toHaveLength(titleCalls)
  await vi.waitFor(() => expect(view.ctx.onDirty).toHaveBeenLastCalledWith(true))
  const stillSource = await view.handle.save()
  expect(stillSource).toMatchObject({ id: file.id, name: file.name, mimeType: file.mimeType })
  expect(await documentXml(stillSource)).toContain('New unsaved content.')
  flushSync(() => expect(editor.commands.undo()).toBe(true))
  expect(editor.state.doc.textContent).toBe('')
})

it('Docs New Window preserves Markdown source format and exact untouched bytes', async () => {
  const file = {
    id: 'markdown-source',
    name: 'Notes.md',
    mimeType: 'text/markdown',
    lastModified: 1234,
    bytes: new TextEncoder().encode('\uFEFF# Heading\r\n\r\nOriginal Markdown.\r\n'),
  }
  const view = await open({ file })
  await view.api.openCopy()
  const copy = copied(view)
  expect(copy.id).not.toBe(file.id)
  expect(copy).toMatchObject({ name: 'Notes.md', mimeType: 'text/markdown', bytes: file.bytes })
  expect(copy.bytes).not.toBe(file.bytes)
  copy.bytes[0] ^= 0xff
  expect(await view.handle.save()).toEqual(file)
})

it('Docs New Window fails explicitly when the host cannot open derived documents', async () => {
  const view = await open({ canDerive: false })
  const { file } = await ready(view)
  const result = await view.api.openCopy().then(
    () => null,
    (error) => error,
  )
  expect.soft(result).toBeInstanceOf(Error)
  expect.soft(view.blank).not.toHaveBeenCalled()
  expect(await view.handle.save()).toEqual(file)
  expect(view.ctx.platform.files.save).not.toHaveBeenCalled()
})

it('Docs New Window cancels pending serialization and ignores stale callbacks after disposal', async () => {
  const view = await open()
  const { editor } = await ready(view)
  append(editor, 'Pending copy.')
  const pending = view.api.openCopy().then(
    () => undefined,
    () => undefined,
  )
  await view.dispose()
  await pending
  await view.api.openCopy().catch(() => {})
  expect(view.ctx.openNew).not.toHaveBeenCalled()
  expect(view.blank).not.toHaveBeenCalled()
  expect(view.ctx.platform.files.save).not.toHaveBeenCalled()
})

it('an edit made while a save writes is in the next save, after that save completes', async () => {
  // every unsaved report is a revision the shell hears (docs/spec/shell.md, Save state)
  const view = await open()
  const onEdit = vi.fn<(rev: number) => void>()
  view.ctx.onEdit = onEdit
  const { editor } = await ready(view)
  append(editor, ' First.')
  await vi.waitFor(() => expect(onEdit).toHaveBeenCalled())
  const writing = await view.handle.save()
  expect(writing.rev).toBe(onEdit.mock.lastCall![0])
  append(editor, ' Second.')
  await vi.waitFor(() => expect(onEdit.mock.lastCall![0]).toBeGreaterThan(writing.rev!))
  view.handle.saved!(writing, writing.rev)
  const next = await view.handle.save()
  expect(next.rev).toBeGreaterThan(writing.rev!)
  expect(next.bytes).not.toEqual(writing.bytes)
  expect(view.ctx.onDirty).not.toHaveBeenCalled()
})

const markdown = (): OfficeFile => ({
  id: 'notes',
  name: 'Notes.md',
  bytes: new TextEncoder().encode('Original notes.\n'),
  mimeType: 'text/markdown',
  lastModified: 1,
})

it.each([
  ['Word', undefined],
  ['Markdown', markdown],
] as const)('an edit made while a save writes keeps the tab unsaved (%s)', async (_kind, file) => {
  const view = await open(file ? { file: file() } : {})
  const onEdit = vi.fn<(rev: number) => void>()
  view.ctx.onEdit = onEdit
  const { editor } = await ready(view)
  const reported = () => onEdit.mock.lastCall?.[0] ?? 0
  const after: number[] = []
  const { capture } = await editDuringSave({
    save: () => view.handle.save(),
    edit: async () => {
      const before = reported()
      append(editor, ` Edit ${after.length + 1}.`)
      await vi.waitFor(() => expect(reported()).toBeGreaterThan(before))
      after.push(reported())
    },
    reported,
    saved: (file) => view.handle.saved!(file, file.rev),
  })
  // the revision read with the document, after the queue's waits, holds the edit made then
  expect(capture.rev).toBe(after[1])
})

it('a Markdown file saved as Markdown leaves the tab saved', async () => {
  // the adopted text is no edit back to the file (e2e/web/docs-markdown.nightly.spec.ts)
  const view = await open({ file: markdown() })
  const onEdit = vi.fn<(rev: number) => void>()
  view.ctx.onEdit = onEdit
  const { editor } = await ready(view)
  append(editor, ' Edited.')
  await vi.waitFor(() => expect(onEdit).toHaveBeenCalled())
  const capture = await view.handle.save()
  expect(new TextDecoder().decode(capture.bytes)).toContain('Edited.')
  await view.handle.saved!(capture, capture.rev)
  flushSync()
  expect(onEdit.mock.lastCall![0]).toBe(capture.rev)
  append(editor, ' Later.')
  await vi.waitFor(() => expect(onEdit.mock.lastCall![0]).toBeGreaterThan(capture.rev!))
})

it('a save of the unchanged file answers its own bytes with the revision read with them', async () => {
  const view = await open()
  const onEdit = vi.fn<(rev: number) => void>()
  view.ctx.onEdit = onEdit
  const { editor, file } = await ready(view)
  append(editor, ' Undone.')
  await vi.waitFor(() => expect(onEdit).toHaveBeenCalled())
  editor.commands.undo()
  // back at the opened text: the file's own bytes, not a regenerated archive
  const capture = await vi.waitFor(async () => {
    const answer = await view.handle.save()
    expect(answer.bytes).toEqual(file.bytes)
    return answer
  })
  expect(capture.rev).toBe(onEdit.mock.lastCall![0])
})

it('a Save As in another format answers the revision read with the document', async () => {
  const view = await open()
  const onEdit = vi.fn<(rev: number) => void>()
  view.ctx.onEdit = onEdit
  const { editor } = await ready(view)
  append(editor, ' First.')
  await vi.waitFor(() => expect(onEdit).toHaveBeenCalled())
  // an edit that lands after the queue turn starts, just before the encoder reads the document
  const read = editor.getJSON.bind(editor)
  vi.spyOn(editor, 'getJSON').mockImplementationOnce(() => {
    append(editor, ' Second.')
    return read()
  })
  const capture = await view.handle.save({ format: 'txt' })
  expect(new TextDecoder().decode(capture.bytes)).toContain('Second.')
  expect(capture.rev).toBe(onEdit.mock.lastCall![0])
})

it('a Word recovery copy, unchecked by the field guard, is marked to save as a new file', async () => {
  const view = await open()
  const { editor } = await ready(view)
  append(editor, ' Edited.')
  expect((await view.handle.save({ background: true })).saveAsFirst).toBe(true)
  await view.api.openCopy()
  expect(copied(view).saveAsFirst).toBeUndefined()
  expect((await view.handle.save()).saveAsFirst).toBeUndefined()
})

it('a formula column deleted in the editor: Save refuses, the recovery copy keeps the edit', async () => {
  // the edit the field guard refuses goes through the mounted editor, so the recovery capture
  // must reach the writer as one (Codex review of fix/recovery-guard-saveas r2, P3)
  const run = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
  const field = (instr: string, result: string) =>
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
  const cell = (inner: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p>${inner}</w:p></w:tc>`
  const zip = await JSZip.loadAsync(await buildBlankDocx())
  const xml = await zip.file('word/document.xml')!.async('string')
  zip.file(
    'word/document.xml',
    xml.replace(
      '<w:p/>',
      `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>` +
        `<w:tr>${cell(field('=SUM(ABOVE)', '41'))}${cell(field('DATE', '2026'))}</w:tr></w:tbl>` +
        `<w:p>${run('After')}</w:p>`,
    ),
  )
  const file = { ...(await source()), bytes: await zip.generateAsync({ type: 'uint8array' }) }
  const view = await open({ file })
  const { editor } = await ready(view)
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes('41')) at = pos + node.text!.indexOf('41')
  })
  expect(at).toBeGreaterThan(0)
  flushSync(() => {
    editor.commands.setTextSelection(at)
    deleteColumn(editor.state, editor.view.dispatch)
  })
  await expect(view.handle.save()).rejects.toThrow(/Saving would lose a field/)
  const copy = await view.handle.save({ background: true })
  expect(copy.saveAsFirst).toBe(true)
  const written = await documentXml(copy)
  expect(written).not.toMatch(/=SUM\(ABOVE\)/)
  expect(written).toMatch(/DATE/)
})

it('a Markdown undo back to the opened text reports a revision', async () => {
  // else the recovery copy keeps the undone edit and a crash brings it back
  const file = {
    id: 'markdown-undo',
    name: 'Notes.md',
    mimeType: 'text/markdown',
    lastModified: 1234,
    bytes: new TextEncoder().encode('# Heading\n\nOriginal Markdown.\n'),
  }
  const view = await open({ file })
  const onEdit = vi.fn<(rev: number) => void>()
  view.ctx.onEdit = onEdit
  const { editor } = await ready(view)
  append(editor, ' Typed.')
  await vi.waitFor(() => expect(onEdit).toHaveBeenCalled())
  const typed = onEdit.mock.lastCall![0]
  flushSync(() => editor.commands.undo())
  await vi.waitFor(() => expect(onEdit.mock.lastCall![0]).toBeGreaterThan(typed))
})

it('Docs New Window without a document asks the shell for a blank document', async () => {
  const view = await open()
  const { file } = await ready(view)
  view.api.requestNew()
  expect(view.blank).toHaveBeenCalledOnce()
  expect((view.blank.mock.calls[0][0] as CustomEvent).detail).toEqual({ kind: 'docs' })
  expect(view.ctx.openNew).not.toHaveBeenCalled()
  expect(await view.handle.save()).toEqual(file)
})

const textFile = (name: string, text: string): OfficeFile => ({
  id: name,
  name,
  mimeType: 'text/plain',
  lastModified: 1234,
  bytes: new TextEncoder().encode(text),
})
const center = (editor: Editor, at = 0) =>
  flushSync(() => {
    const node = editor.state.doc.nodeAt(at)!
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, align: 'center' }),
    )
  })
const shape = (editor: Editor) =>
  (editor.getJSON().content ?? []).map((node) => [
    node.type,
    node.attrs?.align ?? null,
    editor.schema.nodeFromJSON(node).textContent,
  ])

it.each([
  ['Notes.txt', 'Plain words.\nMore.\n'],
  ['Notes.md', '# Heading\n\nPlain **words**.\n'],
  ['Notes.html', '<h1>Heading</h1><p>Plain <b>words</b>.</p>'],
])(
  'a recovery copy of %s holds formatting its format cannot, as a Word document',
  async (name, text) => {
    const view = await open({ file: textFile(name, text) })
    const { editor } = await ready(view)
    append(editor, ' Typed.')
    // typing alone stays in the file's own format
    const typed = await view.handle.save({ background: true })
    expect([typed.name, typed.saveAsFirst]).toEqual([name, undefined])
    expect(new TextDecoder().decode(typed.bytes)).toContain('Typed.')
    center(editor)
    append(editor, ' After.')
    const copy = await view.handle.save({ background: true })
    expect(copy).toMatchObject({
      id: name,
      name: 'Notes.docx',
      mimeType: DOCX_MIME,
      asNew: true,
    })
    const open1 = shape(editor)
    expect(open1[0]![1]).toBe('center')
    // the formatting undone, the copy is in the file's own format again
    flushSync(() => {
      editor.commands.undo()
      editor.commands.undo()
    })
    expect((await view.handle.save({ background: true })).name).toBe(name)
    await view.dispose()
    const restored = await ready(await open({ file: copy }))
    expect(shape(restored.editor)).toEqual(open1)
  },
)

it('a Markdown recovery copy stays Markdown while Markdown holds every edit', async () => {
  const file = textFile(
    'Rich.md',
    '---\na: b\n---\n\n# Title\n\nSome *text* with `code`.\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nlet a\n```\n\nEnd.\n',
  )
  const view = await open({ file })
  const { editor } = await ready(view)
  const at = (text: string) => {
    let found = 0
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text!.includes(text)) found = pos + node.text!.indexOf(text)
    })
    return found
  }
  const name = async () => (await view.handle.save({ background: true })).name
  const steps: [string, () => void][] = [
    ['typing', () => void editor.commands.insertContentAt(at('Some'), 'New ')],
    ['a cell', () => void editor.commands.insertContentAt(at('2'), 'x')],
    ['a list item', () => void editor.commands.insertContentAt(at('two') + 3, ' more')],
    [
      'a new paragraph',
      () =>
        void editor
          .chain()
          .setTextSelection(at('End.') + 2)
          .splitBlock()
          .run(),
    ],
    [
      'bold',
      () =>
        void editor
          .chain()
          .setTextSelection({ from: at('Some'), to: at('Some') + 4 })
          .setMark('bold')
          .run(),
    ],
  ]
  const commands = createMarkdownCommands(
    () => editor,
    () => true,
    () => editor.state.doc.attrs.markdownId,
  )
  for (const id of ['heading-1', 'quote', 'bullet-list', 'code-block', 'divider'] as const)
    steps.push([
      id,
      () => {
        editor.commands.setTextSelection(at('Title'))
        expect(commands.execute(id)).toBe(true)
      },
    ])
  for (const [step, run] of steps) {
    flushSync(run)
    expect([step, await name()]).toEqual([step, 'Rich.md'])
  }
})

it('a page colour given to a Markdown document is in its recovery copy', async () => {
  const view = await open({ file: textFile('Notes.md', 'Words.\n') })
  const { editor } = await ready(view)
  append(editor, ' Typed.')
  flushSync(() => {
    const file = hosts.controller!.fileCtxRef.current
    file.setPageColor('FFEEDD')
    file.setPageColorDirty(true)
  })
  const copy = await view.handle.save({ background: true })
  expect(copy.name).toBe('Notes.docx')
  expect(await documentXml(copy)).toContain('FFEEDD')
})

it('formatting a Save as Markdown dropped is in the next recovery copy', async () => {
  const view = await open({ file: textFile('Notes.md', 'Words.\n') })
  const { editor } = await ready(view)
  center(editor)
  view.handle.saved!(await view.handle.save())
  append(editor, ' Typed.')
  expect((await view.handle.save({ background: true })).name).toBe('Notes.docx')
})

it.each(['list.md', 'list.txt', 'list.html'])(
  'a text file with a byte that is not UTF-8 says so, and its first Save asks where: %s',
  async (name) => {
    // docs/spec/conversions.md, section 1
    const whole = await open({ file: textFile(name, 'Größe, 東京\n'.repeat(3)) })
    await ready(whole)
    expect(whole.ctx.onSaveAsFirst).not.toHaveBeenCalled()
    await whole.dispose()
    const file = textFile(name, 'Größe, 東京\n'.repeat(3))
    const view = await open({ file: { ...file, bytes: Uint8Array.of(...file.bytes, 0xe9) } })
    await ready(view)
    expect(view.ctx.onSaveAsFirst).toHaveBeenCalledOnce()
    expect(bridge()!.getStatus()).toContain('invalid-bytes')
  },
)
