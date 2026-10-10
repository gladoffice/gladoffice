// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor, type JSONContent } from '@tiptap/core'
import { decodeText, encodeText, type OfficeFile } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { MarkdownMetadata } from '../src/renderer/markdown-metadata'
import {
  importMarkdownFile,
  exportMarkdownFile,
  type MarkdownImportResult,
  type MarkdownExportResult,
} from '../src/renderer/markdown-files'
import {
  createMarkdownSession,
  type MarkdownInitialization,
  type MarkdownSessionAdapter,
} from '../src/web/markdown-session'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function file(text = '# Original\n', name = 'notes.md'): OfficeFile {
  return {
    id: crypto.randomUUID(),
    name,
    bytes: encodeText(text, 'utf-8', false),
    mimeType: 'text/markdown',
    lastModified: 17,
  }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
function harness(adapter?: MarkdownSessionAdapter) {
  let editor: Editor | undefined
  const initializeDocx = vi.fn(async (input: MarkdownInitialization) => {
    if (!input.isCurrent()) return false
    editor?.destroy()
    editor = new Editor({
      element: document.createElement('div'),
      extensions: [...editorExtensions, MarkdownMetadata],
      editorProps: { handleScrollToSelection: () => true },
      content: input.document,
    })
    editors.push(editor)
    return true
  })
  const readDocument = vi.fn((): JSONContent | null => editor?.getJSON() ?? null)
  const session = createMarkdownSession({ initializeDocx, readDocument }, adapter)
  return {
    session,
    initializeDocx,
    readDocument,
    get editor() {
      if (!editor) throw new Error('Not initialized')
      return editor
    },
  }
}
const adapter = (overrides: Partial<MarkdownSessionAdapter> = {}): MarkdownSessionAdapter => ({
  importFile: importMarkdownFile,
  exportFile: exportMarkdownFile,
  ...overrides,
})
const captured = async (view: ReturnType<typeof harness>) => {
  const result = await view.session.serialize()
  expect(result.ok, JSON.stringify(result)).toBe(true)
  if (!result.ok) throw new Error('Capture failed')
  return result
}

it('Markdown sessions keep source identity and exact bytes separate from editing DOCX', async () => {
  const source = file('unused')
  source.bytes = encodeText(
    '---\r\ntitle: Example\r\n---\r\nHeading\r\n=======\r\n',
    'utf-16be',
    true,
  )
  const exportFile = vi.fn(exportMarkdownFile)
  const view = harness(adapter({ exportFile }))
  expect(await view.session.open(source)).toMatchObject({ ok: true })
  const initialized = view.initializeDocx.mock.calls[0][0]
  expect(initialized.file).toEqual({ id: source.id, name: source.name })
  expect([...initialized.docxBytes.subarray(0, 2)]).toEqual([80, 75])
  expect(initialized.parsed.blocks.length).toBeGreaterThan(0)
  expect(initialized.document.attrs?.markdownId).toBeTruthy()
  expect(view.session.dirty).toBe(false)
  const result = await captured(view)
  expect(result.file).toEqual(source)
  expect(result.file.bytes).not.toBe(source.bytes)
  expect(exportFile).not.toHaveBeenCalled()
  source.bytes.fill(0)
  expect((await captured(view)).file.bytes).toEqual(result.file.bytes)
})

it('Markdown sessions serialize live metadata and reopen recovery as Markdown', async () => {
  const fetch = vi.fn(() => {
    throw new Error('Unexpected network')
  })
  vi.stubGlobal('fetch', fetch)
  const source = file('> Quote\n\n```ts\nconst value = 1\n```\n\n7. Seven\n\n- [x] Done\n')
  const view = harness()
  await view.session.open(source)
  view.editor.commands.insertContentAt(1, 'Edited ')
  expect(view.session.dirty).toBe(true)
  const recovery = await captured(view)
  const markdown = decodeText(recovery.file.bytes)!.text
  expect(markdown).toContain('> Edited Quote')
  expect(markdown).toContain('```ts')
  expect(markdown).toContain('7. Seven')
  expect(markdown).toContain('- [x] Done')
  expect(recovery.file.id).toBe(source.id)
  expect(view.session.dirty).toBe(true)
  const restored = harness()
  await restored.session.open(recovery.file)
  expect(restored.session.snapshot()?.source.id).not.toBe(view.session.snapshot()?.source.id)
  expect((await captured(restored)).file.bytes).toEqual(recovery.file.bytes)
  expect(restored.editor.getText()).toContain('Edited Quote')
  expect(fetch).not.toHaveBeenCalled()
})

it('Markdown sessions restore original bytes after undo to the clean snapshot', async () => {
  const source = file('Title\n=====\n\n__authored__\n')
  const view = harness()
  await view.session.open(source)
  view.editor.commands.insertContentAt(1, 'Changed ')
  expect(view.session.dirty).toBe(true)
  expect((await captured(view)).file.bytes).not.toEqual(source.bytes)
  view.editor.commands.undo()
  expect(view.session.dirty).toBe(false)
  expect((await captured(view)).file).toEqual(source)
})

it('Markdown sessions adopt saved identity without cleaning later edits', async () => {
  const view = harness()
  await view.session.open(file())
  view.editor.commands.insertContentAt(1, 'First ')
  const first = await captured(view)
  const saved: OfficeFile = { ...first.file, id: 'saved-id', name: 'renamed.md', lastModified: 99 }
  view.editor.commands.insertContentAt(1, 'Later ')
  expect(view.session.adoptSaved(saved, first.receipt)).toBe(true)
  expect(view.session.snapshot()?.file).toEqual(saved)
  expect(view.session.dirty).toBe(true)
  const later = await captured(view)
  expect(later.file.id).toBe('saved-id')
  expect(later.file.name).toBe('renamed.md')
  expect(decodeText(later.file.bytes)!.text).toContain('Later First Original')
  view.editor.commands.deleteRange({ from: 1, to: 7 })
  expect(view.session.dirty).toBe(false)
  expect((await captured(view)).file).toEqual(saved)
  expect(view.initializeDocx).toHaveBeenCalledTimes(1)
})

it('Markdown background captures preserve an earlier save receipt', async () => {
  const view = harness()
  await view.session.open(file())
  view.editor.commands.insertContentAt(1, 'Saved ')
  const pending = await captured(view)
  view.editor.commands.insertContentAt(1, 'Background ')
  for (let i = 0; i < 6; i++) await captured(view)
  expect(view.session.adoptSaved({ ...pending.file, name: 'new.md' }, pending.receipt)).toBe(true)
  expect(view.session.dirty).toBe(true)
  expect(view.session.snapshot()?.file.name).toBe('new.md')
})

it('Markdown sessions reject mismatched, foreign and out-of-order save receipts', async () => {
  const view = harness()
  const other = harness()
  await view.session.open(file())
  await other.session.open(file())
  const earlier = await captured(view)
  view.editor.commands.insertContentAt(1, 'Second ')
  const later = await captured(view)
  expect(view.session.adoptSaved(file('unrelated'), later.receipt)).toBe(false)
  expect(other.session.adoptSaved(later.file, later.receipt)).toBe(false)
  expect(view.session.adoptSaved(later.file, { ...later.receipt })).toBe(false)
  expect(view.session.adoptSaved(later.file, later.receipt)).toBe(true)
  expect(view.session.adoptSaved(earlier.file, earlier.receipt)).toBe(false)
  expect(view.session.adoptSaved(later.file, later.receipt)).toBe(false)
  await view.session.open(file('# Another\n'))
  expect(view.session.adoptSaved(later.file, later.receipt)).toBe(false)
})

it('Markdown sessions expose copied source and enriched document snapshots', async () => {
  const view = harness()
  await view.session.open(file('```js\noriginal()\n```\n'))
  const first = view.session.snapshot()!
  expect(first.document.attrs?.markdownId).toBe(first.source.id)
  expect(first.document.content?.[0].attrs?.markdown.attrs.language).toBe('js')
  first.file.bytes.fill(0)
  first.source.frontmatter = 'mutated'
  first.document.content = []
  const current = view.session.snapshot()!
  expect(current.file.bytes.some((byte) => byte !== 0)).toBe(true)
  expect(current.source.frontmatter).toBe('')
  expect(current.document.content).toHaveLength(1)
  expect(view.session.dirty).toBe(false)
})

it('Markdown sessions refuse unsupported saves and recovery without changing the baseline', async () => {
  const view = harness()
  const original = file()
  await view.session.open(original)
  view.editor.commands.insertContent({ type: 'docProtected', attrs: { blockType: 'unknown' } })
  const save = await view.session.serialize()
  expect(save).toMatchObject({ ok: false, reason: 'diagnostics' })
  expect(save).not.toHaveProperty('file')
  expect(save).not.toHaveProperty('receipt')
  expect(await view.session.serialize()).toEqual(save)
  expect(view.session.snapshot()?.file).toEqual(original)
  expect(
    view.session.snapshot()?.document.content?.some((node) => node.type === 'docProtected'),
  ).toBe(true)
  expect(view.session.dirty).toBe(true)
})

it('Markdown sessions ignore imports superseded before initialization', async () => {
  const delayed = deferred<MarkdownImportResult>()
  const importFile = vi.fn(importMarkdownFile).mockImplementationOnce(() => delayed.promise)
  const view = harness(adapter({ importFile }))
  const old = view.session.open(file('# Old\n'))
  expect(await view.session.serialize()).toMatchObject({ ok: false, reason: 'not-ready' })
  expect(await view.session.open(file('# New\n'))).toMatchObject({ ok: true })
  delayed.resolve(await importMarkdownFile(file('# Old\n').bytes))
  expect(await old).toMatchObject({ ok: false, reason: 'stale' })
  expect(view.initializeDocx).toHaveBeenCalledTimes(1)
  expect(view.editor.getText()).toBe('New')
})

it('Markdown sessions guard initialization superseded by a newer open', async () => {
  const view = harness()
  const pending = deferred<boolean>()
  const initialized = deferred<MarkdownInitialization>()
  view.initializeDocx.mockImplementationOnce(async (input) => {
    initialized.resolve(input)
    return pending.promise
  })
  const first = view.session.open(file('# First\n'))
  const input = await initialized.promise
  expect(input.isCurrent()).toBe(true)
  await view.session.open(file('# Second\n'))
  expect(input.isCurrent()).toBe(false)
  pending.resolve(true)
  expect(await first).toMatchObject({ ok: false, reason: 'stale' })
  expect(view.editor.getText()).toBe('Second')
})

it('Markdown sessions ignore serialization superseded by opening or Save As', async () => {
  const delayed = deferred<MarkdownExportResult>()
  const exportFile = vi.fn(exportMarkdownFile)
  const view = harness(adapter({ exportFile }))
  await view.session.open(file())
  view.editor.commands.insertContentAt(1, 'First ')
  const first = await captured(view)
  view.editor.commands.insertContentAt(1, 'Later ')
  exportFile.mockImplementationOnce(() => delayed.promise)
  const background = view.session.serialize()
  view.session.adoptSaved({ ...first.file, id: 'renamed', name: 'new.md' }, first.receipt)
  delayed.resolve({ ok: true, bytes: file('late').bytes, markdown: 'late', diagnostics: [] })
  expect(await background).toMatchObject({ ok: false, reason: 'stale' })
  const next = deferred<MarkdownExportResult>()
  exportFile.mockImplementationOnce(() => next.promise)
  const obsolete = view.session.serialize()
  await view.session.open(file('# New\n'))
  next.resolve({ ok: true, bytes: file('old').bytes, markdown: 'old', diagnostics: [] })
  expect(await obsolete).toMatchObject({ ok: false, reason: 'stale' })
})

it('Markdown sessions invalidate pending work on disposal', async () => {
  const delayed = deferred<MarkdownExportResult>()
  const view = harness(adapter({ exportFile: () => delayed.promise }))
  await view.session.open(file())
  const previous = await captured(view)
  view.editor.commands.insertContentAt(1, 'Edited ')
  const pending = view.session.serialize()
  view.session.dispose()
  delayed.resolve({ ok: true, bytes: file('late').bytes, markdown: 'late', diagnostics: [] })
  expect(await pending).toMatchObject({ ok: false, reason: 'disposed' })
  expect(view.session.adoptSaved(previous.file, previous.receipt)).toBe(false)
  expect(await view.session.open(file())).toMatchObject({ ok: false, reason: 'disposed' })
  expect(view.session.snapshot()).toBeNull()
  expect(view.session.dirty).toBe(false)
  view.session.dispose()

  const importing = deferred<MarkdownImportResult>()
  const unopened = harness(adapter({ importFile: () => importing.promise }))
  const open = unopened.session.open(file())
  unopened.session.dispose()
  importing.resolve(await importMarkdownFile(file().bytes))
  expect(await open).toMatchObject({ ok: false, reason: 'disposed' })
  expect(unopened.initializeDocx).not.toHaveBeenCalled()

  const initializing = harness()
  const input = deferred<MarkdownInitialization>()
  const initialized = deferred<boolean>()
  initializing.initializeDocx.mockImplementationOnce(async (value) => {
    input.resolve(value)
    return initialized.promise
  })
  const initialization = initializing.session.open(file())
  const request = await input.promise
  initializing.session.dispose()
  expect(request.isCurrent()).toBe(false)
  initialized.resolve(true)
  expect(await initialization).toMatchObject({ ok: false, reason: 'disposed' })
})

it('Markdown sessions require metadata and a settled current editor before capture', async () => {
  const view = harness()
  expect(await view.session.serialize()).toMatchObject({ ok: false, reason: 'not-ready' })
  await view.session.open(file())
  const document: JSONContent = view.editor.getJSON()
  document.attrs = { ...document.attrs, markdownId: 'foreign' }
  view.readDocument.mockReturnValue(document)
  expect(await view.session.serialize()).toMatchObject({ ok: false, reason: 'stale' })
  view.readDocument.mockReturnValue(null)
  expect(await view.session.serialize()).toMatchObject({ ok: false, reason: 'not-ready' })
  const invalid = harness()
  invalid.readDocument.mockReturnValue({ type: 'doc', content: [] })
  expect(await invalid.session.open(file())).toMatchObject({ ok: false, reason: 'diagnostics' })
  expect(invalid.session.snapshot()).toBeNull()
})

it('Markdown sessions propagate current failures and suppress obsolete rejections', async () => {
  const delayed = deferred<MarkdownImportResult>()
  const importFile = vi.fn(importMarkdownFile)
  const view = harness(adapter({ importFile }))
  await view.session.open(file())
  importFile.mockRejectedValueOnce(new Error('Current failure'))
  await expect(view.session.open(file())).rejects.toThrow('Current failure')
  expect(view.session.snapshot()?.document.content).toHaveLength(1)
  expect((await captured(view)).file.name).toBe('notes.md')
  importFile.mockImplementationOnce(() => delayed.promise)
  const old = view.session.open(file())
  await view.session.open(file('# New\n'))
  delayed.reject(new Error('Obsolete failure'))
  expect(await old).toMatchObject({ ok: false, reason: 'stale' })
  importFile.mockResolvedValueOnce({
    ok: false,
    diagnostics: [{ code: 'unsupported-html', path: 'doc', severity: 'error' }],
  })
  expect(await view.session.open(file())).toMatchObject({ ok: false, reason: 'diagnostics' })
  expect(view.editor.getText()).toBe('New')

  const exportFile = vi.fn(exportMarkdownFile)
  const exporting = harness(adapter({ exportFile }))
  await exporting.session.open(file())
  exporting.editor.commands.insertContentAt(1, 'Edited ')
  exportFile.mockRejectedValueOnce(new Error('Export failure'))
  await expect(exporting.session.serialize()).rejects.toThrow('Export failure')
  expect(exporting.session.dirty).toBe(true)
  const rejected = deferred<MarkdownExportResult>()
  exportFile.mockImplementationOnce(() => rejected.promise)
  const obsolete = exporting.session.serialize()
  exporting.session.dispose()
  rejected.reject(new Error('Obsolete export failure'))
  expect(await obsolete).toMatchObject({ ok: false, reason: 'disposed' })
})
