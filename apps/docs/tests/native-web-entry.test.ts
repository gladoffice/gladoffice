// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { flushSync } from 'svelte'
import type { Editor } from '@tiptap/core'
import { closeHistory, undoDepth } from '@tiptap/pm/history'
import JSZip from 'jszip'
import * as CFB from 'cfb'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildBlankDocx } from '@gladoffice/docx-engine'
import { htmlDir, htmlLang } from '@gladoffice/i18n'
import type {
  AgentWriterPort,
  AgentWriterUpdate,
  BrowserFileHandle,
  EditorContext,
  EditorHandle,
  OfficeFile,
  PlatformStorage,
  StoreName,
} from '@gladoffice/platform'
import { createPlatform } from '@gladoffice/platform'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { fr as appFr } from '@gladoffice/docs-core/i18n/app/fr'
import { mountEditor } from '../src/web/mount'
import type { DocsHost } from '../src/web/host'
import { noteDocumentSwapped } from '../src/renderer/file-actions'
import { context } from './helpers/editor-context'
import { pickOption } from './helpers/select'
import { loadSelect } from '@gladoffice/ui/svelte/lazy-select'
import { validateDocsFamily } from '../src/web/docs-formats'
import { decryptDocx, isEncryptedPackage } from '@gladoffice/docs-core/docx-crypto'
import { openedGitFileInfo } from '../src/web/git-file-info'

// These tests mount the production entry and its real document/editor tree.
// Only unavailable browser layout/font APIs and local source URLs are shimmed.
const cleanups: (() => void | Promise<void>)[] = []
const sourceUrls = new Map<string, Blob>()
const observers: { disconnect: ReturnType<typeof vi.fn> }[] = []
let urlId = 0
// digests and lazy tabs outlasted vi.waitFor's default 1 s on GitHub's runner (2026-12-20)
const settle = <T>(check: () => T | Promise<T>, options: { timeout?: number } = {}) =>
  vi.waitFor(check, { timeout: 10_000, ...options })
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const bridge = () =>
  (
    window as unknown as {
      __gladofficeDocs?: {
        editor: Editor
        getStatus(): string
        exportHtml(): Promise<boolean>
      }
    }
  ).__gladofficeDocs
// The host the entry hands its controller, read back for the host's own cases.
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
const host = () => hosts.last!
// Holds the editor's parse of the initial file, as a slow worker would.
const parseGate = vi.hoisted(() => ({
  hold: undefined as Promise<void> | undefined,
  /** the parse fails with it, as when its code does not arrive */
  error: undefined as Error | undefined,
}))
// Keep the actual streaming implementation; only control when the next chunk arrives.
const streaming = vi.hoisted(() => ({ callbacks: null as Array<() => void> | null }))
vi.mock('@gladoffice/docs-core/phased-content', async (original) => {
  const actual = await original<typeof import('@gladoffice/docs-core/phased-content')>()
  return {
    ...actual,
    setContentPhased: (...args: Parameters<typeof actual.setContentPhased>) =>
      actual.setContentPhased(
        args[0],
        args[1],
        streaming.callbacks ? (callback) => streaming.callbacks!.push(callback) : args[2],
      ),
  }
})
vi.mock('../src/renderer/parse-off-thread', async (original) => {
  const actual = await original<typeof import('../src/renderer/parse-off-thread')>()
  return {
    ...actual,
    parseDocxOffThread: async (...args: Parameters<typeof actual.parseDocxOffThread>) => {
      if (parseGate.hold) await parseGate.hold
      if (parseGate.error) throw parseGate.error
      return actual.parseDocxOffThread(...args)
    },
  }
})

beforeEach(() => {
  if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto)
  localStorage.clear()
  sourceUrls.clear()
  observers.length = 0
  document.title = ''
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
      disconnect = vi.fn()
      constructor() {
        observers.push(this)
      }
      observe() {}
      unobserve() {}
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
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/convert/manifest.json')) return new Response(null, { status: 404 })
      const blob = sourceUrls.get(url)
      if (!blob) throw new Error(`Unexpected request from the Docs entry: ${url}`)
      const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as ArrayBuffer)
        reader.onerror = () => reject(reader.error)
        reader.readAsArrayBuffer(blob)
      })
      return new Response(bytes, { headers: { 'Content-Type': blob.type } })
    }),
  )
  // Explicitly unconfigured; the actual AI bridge need not read unavailable IndexedDB.
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL(blob: Blob) {
        const url = `blob:docs-entry-${++urlId}`
        sourceUrls.set(url, blob)
        return url
      }
      static revokeObjectURL(url: string) {
        sourceUrls.delete(url)
      }
    },
  )
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  flushSync()
  streaming.callbacks = null
  const requestedUrls = vi
    .mocked(fetch)
    .mock.calls.map(([input]) =>
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    )
  // only local blobs, and the converter's same-origin deployment manifest
  const manifest = new URL('convert/manifest.json', document.baseURI).href
  const local = (url: string) => url.startsWith('blob:docs-entry-') || url === manifest
  expect(requestedUrls.every(local)).toBe(true)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
  delete (window as unknown as Record<string, unknown>).__gladofficeDocs
})

async function docx(): Promise<OfficeFile> {
  const zip = await JSZip.loadAsync(await buildBlankDocx())
  const xml = await zip.file('word/document.xml')!.async('string')
  zip.file(
    'word/document.xml',
    xml.replace('<w:p/>', '<w:p><w:r><w:t>Original document.</w:t></w:r></w:p>'),
  )
  zip.file(
    'customXml/untouched.xml',
    '<extension vendor="test">Keep this exact archive.</extension>',
  )
  return {
    id: 'entry-source',
    name: 'Source.docx',
    mimeType: DOCX_MIME,
    lastModified: 1234,
    bytes: await zip.generateAsync({ type: 'uint8array' }),
  }
}
async function open(file?: OfficeFile, sessionId?: string, extra: Partial<EditorContext> = {}) {
  const ctx = { ...context(file ?? (await docx())), ...extra }
  if (sessionId) ctx.agentSessionId = sessionId
  const target = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(target, ctx)
  let disposed = false
  const dispose = async () => {
    if (disposed) return
    disposed = true
    handle.dispose()
    await Promise.resolve()
    flushSync()
  }
  cleanups.push(dispose)
  return { ctx, target, handle, dispose }
}
async function editorReady(text = 'Original document.') {
  await settle(() => {
    flushSync()
    expect(bridge()?.editor?.isDestroyed, bridge()?.getStatus()).toBe(false)
    expect(bridge()?.editor.state.doc.textContent, bridge()?.getStatus()).toContain(text)
  })
  return bridge()!.editor
}
function append(editor: Editor, text: string) {
  flushSync(() => {
    editor.view.dispatch(
      closeHistory(editor.state.tr).insertText(text, editor.state.doc.content.size - 1),
    )
  })
}
async function xml(file: OfficeFile) {
  return (await JSZip.loadAsync(file.bytes)).file('word/document.xml')!.async('string')
}
function acknowledge(handle: EditorHandle, file: OfficeFile) {
  expect(handle.saved, 'The native entry must accept the shell persistence receipt').toBeTypeOf(
    'function',
  )
  flushSync(() => handle.saved!(file))
}

it('Docs browser entry saves edits made while a DOCX is progressively opening', async () => {
  const original = await docx()
  const archive = await JSZip.loadAsync(original.bytes)
  const main = await archive.file('word/document.xml')!.async('string')
  archive.file(
    'word/document.xml',
    main.replace(
      '<w:p><w:r><w:t>Original document.</w:t></w:r></w:p>',
      Array.from(
        { length: 300 },
        (_, index) => `<w:p><w:r><w:t>Paragraph ${index}</w:t></w:r></w:p>`,
      ).join(''),
    ),
  )
  original.bytes = await archive.generateAsync({ type: 'uint8array' })
  streaming.callbacks = []
  const { handle, ctx } = await open(original)
  const editor = await editorReady('Paragraph 0')
  expect(streaming.callbacks).toHaveLength(1)
  expect(editor.isEditable).toBe(true)
  flushSync(() => editor.commands.insertContentAt(1, 'EDIT DURING OPEN '))
  expect(editor.getText()).toContain('EDIT DURING OPEN')
  while (streaming.callbacks.length) flushSync(() => streaming.callbacks!.shift()!())
  await Promise.resolve()
  await Promise.resolve()
  flushSync()
  const saved = await handle.save()
  const savedXml = await xml(saved)
  expect(savedXml).toContain('EDIT DURING OPEN')
  expect(savedXml).toContain('Paragraph 299')
  expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
  editor.commands.undo()
  expect(editor.getText()).not.toContain('EDIT DURING OPEN')
  expect(editor.getText()).toContain('Paragraph 299')
})

function liveListeners(
  added: Parameters<Window['addEventListener']>[],
  removed: Parameters<Window['removeEventListener']>[],
) {
  const capture = (options?: boolean | EventListenerOptions) =>
    typeof options === 'boolean' ? options : (options?.capture ?? false)
  return added
    .filter(([type, listener, options]) => {
      if (typeof options === 'object' && options.signal?.aborted) return false
      return !removed.some(
        ([removedType, removedListener, removedOptions]) =>
          removedType === type &&
          removedListener === listener &&
          capture(removedOptions) === capture(options),
      )
    })
    .map(([type]) => type)
}

it.each(['theme', 'aiPanelPrefs'] as const)(
  'Docs browser entry cleans up when %s settings initialization fails',
  async (key) => {
    const ctx = context(await docx())
    const failure = new Error(`${key} settings unavailable`)
    ctx.platform.settings.get = async <T>(requested: string, fallback: T): Promise<T> => {
      if (requested === key) throw failure
      return fallback
    }
    const target = document.body.appendChild(document.createElement('div'))
    const addWindow = vi.spyOn(window, 'addEventListener')
    const removeWindow = vi.spyOn(window, 'removeEventListener')
    const addDocument = vi.spyOn(document, 'addEventListener')
    const removeDocument = vi.spyOn(document, 'removeEventListener')
    // Restore any leaked resources only after assertions, so the red legacy
    // implementation cannot contaminate the next independently mounted case.
    cleanups.push(() => {
      for (const args of addWindow.mock.calls) window.removeEventListener(...args)
      for (const args of addDocument.mock.calls) document.removeEventListener(...args)
      for (const url of sourceUrls.keys()) URL.revokeObjectURL(url)
      delete document.documentElement.dataset.gladofficeWeb
    })
    await expect(
      mountEditor(target, ctx).then((handle) => {
        cleanups.push(() => handle.dispose())
        return handle
      }),
    ).rejects.toBe(failure)
    expect.soft(sourceUrls.size, 'Failed initialization must revoke acquired source URLs').toBe(0)
    expect.soft(liveListeners(addWindow.mock.calls, removeWindow.mock.calls)).toEqual([])
    expect.soft(liveListeners(addDocument.mock.calls, removeDocument.mock.calls)).toEqual([])
    expect.soft(document.documentElement.dataset.gladofficeWeb).toBeUndefined()
    expect.soft(target.children).toHaveLength(0)
  },
)

it('Docs browser entry retains language changes received while preferences are loading', async () => {
  const ctx = context(await docx())
  let releaseTheme!: () => void
  const theme = new Promise<void>((resolve) => {
    releaseTheme = resolve
  })
  let themeRequested!: () => void
  const requested = new Promise<void>((resolve) => {
    themeRequested = resolve
  })
  ctx.platform.settings.get = async <T>(key: string, fallback: T): Promise<T> => {
    if (key === 'theme') {
      themeRequested()
      await theme
    }
    return fallback
  }
  const target = document.body.appendChild(document.createElement('div'))
  let firstFontLabel: string | null = null
  const observer = new MutationObserver(() => {
    firstFontLabel ??= target.querySelector('.rb-font-family')?.getAttribute('aria-label') ?? null
  })
  observer.observe(target, { childList: true, subtree: true, attributes: true })
  cleanups.push(() => observer.disconnect())
  const pending = mountEditor(target, ctx)
  await requested
  window.dispatchEvent(new CustomEvent('gladoffice-lang-changed', { detail: { lang: 'fr' } }))
  releaseTheme()
  const handle = await pending
  cleanups.push(async () => {
    handle.dispose()
    await Promise.resolve()
    flushSync()
  })
  await editorReady()
  expect(document.documentElement.lang).toBe(htmlLang('fr'))
  expect(document.documentElement.dir).toBe(htmlDir('fr'))
  expect(firstFontLabel).toBe(translate('fr', 'ribbonFontFamilyTip'))
  expect(target.querySelector('[data-docs-root="svelte"]')).not.toBeNull()
})

it('Docs browser entry mounts the native Svelte root and preserves untouched bytes', async () => {
  const file = await docx()
  const view = await open(file)
  await editorReady()
  const saved = await view.handle.save()
  expect(saved).toEqual(file)
  expect(saved.bytes).not.toBe(file.bytes)
  saved.bytes[0] ^= 0xff
  expect(await view.handle.save()).toEqual(file)
  expect(view.ctx.platform.files.save).not.toHaveBeenCalled()
  expect(view.target.querySelector('[data-docs-root="svelte"]')).not.toBeNull()
})

it('Docs browser entry adopts saved identity without resetting undo or cleaning later edits', async () => {
  const view = await open()
  const editor = await editorReady()
  await view.handle.save()
  append(editor, ' First edit.')
  const captured = await view.handle.save()
  expect(await xml(captured)).toContain('First edit.')
  append(editor, ' Later edit.')
  const receipt = { ...captured, name: 'Renamed.docx', lastModified: 6789 }
  acknowledge(view.handle, receipt)
  expect(bridge()!.editor).toBe(editor)
  expect(editor.state.doc.textContent).toContain('Later edit.')
  await settle(() => expect(view.ctx.onTitle).toHaveBeenLastCalledWith('Renamed.docx'))
  const pending = await view.handle.save()
  expect(pending.name).toBe('Renamed.docx')
  expect(await xml(pending)).toContain('Later edit.')
  await settle(() => expect(view.ctx.onDirty).toHaveBeenLastCalledWith(true))
  flushSync(() => expect(editor.commands.undo()).toBe(true))
  expect(editor.state.doc.textContent).toBe('Original document. First edit.')
  flushSync(() => expect(editor.commands.redo()).toBe(true))
  expect(editor.state.doc.textContent).toContain('Later edit.')
  const final = { ...(await view.handle.save()), lastModified: 8901 }
  acknowledge(view.handle, final)
  await settle(() => expect(view.ctx.onDirty).toHaveBeenLastCalledWith(false))
  expect(await view.handle.save()).toEqual(final)
})

it('Docs browser entry reports clean after undoing back to the opened DOCX', async () => {
  const view = await open()
  const editor = await editorReady()
  append(editor, ' Edited.')
  await settle(() => expect(view.ctx.onDirty).toHaveBeenLastCalledWith(true))
  flushSync(() => expect(editor.commands.undo()).toBe(true))
  await settle(() => expect(view.ctx.onDirty).toHaveBeenLastCalledWith(false))
})

it('Docs focus hand-over keeps the selection the editor holds', async () => {
  const view = await open()
  const editor = await editorReady()
  flushSync(() => editor.commands.setTextSelection({ from: 2, to: 6 }))
  const field = view.target.appendChild(document.createElement('input'))
  field.focus()
  // ProseMirror's own focus writes its selection to the page before the page's (left in
  // a Picture Format field, say) can replace it (docs/spec/shell.md, Focus)
  const focus = vi.spyOn(editor.view, 'focus')
  flushSync(() => view.handle.focus!())
  expect(focus).toHaveBeenCalledOnce()
  expect([editor.state.selection.from, editor.state.selection.to]).toEqual([2, 6])
})

it("Docs browser entry runs the editor's own Undo and Redo for the workspace control", async () => {
  const view = await open()
  const editor = await editorReady()
  append(editor, ' Edited.')
  expect(flushSync(() => view.handle.undo!())).toBe(true)
  expect(editor.state.doc.textContent).toBe('Original document.')
  expect(flushSync(() => view.handle.redo!())).toBe(true)
  expect(editor.state.doc.textContent).toBe('Original document. Edited.')
  expect(flushSync(() => view.handle.redo!())).toBe(false)
})

it("Docs browser entry hands File › Export's HTML to the workspace control without writing it", async () => {
  const view = await open()
  await editorReady()
  const original = await view.handle.save()
  expect(view.handle.exportFormats!().map((format) => format.id)).toEqual([
    'pdf',
    'images',
    'html',
    'epub',
  ])
  const file = await view.handle.exportAs!('html')
  expect(file).toMatchObject({ name: 'Source.html', mimeType: 'text/html' })
  expect(new TextDecoder().decode(file.bytes)).toContain('Original document.')
  // handed back, not written: the shell decides where the export goes
  expect(view.ctx.exportFile).not.toHaveBeenCalled()
  // File › Export › EPUB with no dialog, the option group's settings passed through
  const epub = await view.handle.exportAs!('epub', { settings: { toc: false } })
  expect(epub).toMatchObject({ name: 'Source.epub', mimeType: 'application/epub+zip' })
  expect(view.ctx.exportFile).not.toHaveBeenCalled()
  await expect(view.handle.exportAs!('docx')).rejects.toMatchObject({ code: 'unsupported' })
  expect(await view.handle.save()).toEqual(original)
})

it('Docs browser entry releases an unacknowledged capture when the next user save captures', async () => {
  const view = await open()
  const editor = await editorReady()
  append(editor, ' Cancelled save.')
  const cancelled = await view.handle.save()
  append(editor, ' Next save.')
  const next = await view.handle.save()
  acknowledge(view.handle, { ...cancelled, name: 'Cancelled.docx' })
  await crypto.subtle.digest('SHA-256', cancelled.bytes.slice().buffer)
  await new Promise<void>((resolve) => window.setTimeout(resolve, 50))
  expect(view.ctx.onTitle).not.toHaveBeenCalledWith('Cancelled.docx')
  acknowledge(view.handle, { ...next, name: 'Next.docx' })
  await settle(() => expect(view.ctx.onTitle).toHaveBeenLastCalledWith('Next.docx'))
  await settle(() => expect(view.ctx.onDirty).toHaveBeenLastCalledWith(false))
})

it('Docs browser entry handles iframe saved events and rejects foreign acknowledgements', async () => {
  const view = await open()
  const editor = await editorReady()
  await view.handle.save()
  append(editor, ' Persisted edit.')
  const captured = await view.handle.save()
  flushSync(() =>
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', {
        detail: { file: { ...captured, id: 'another-document', name: 'Foreign.docx' } },
      }),
    ),
  )
  // Let real digest validation and its queued continuations settle before checking
  // this negative result; an immediate capture can miss a late foreign rename.
  await crypto.subtle.digest('SHA-256', captured.bytes.slice().buffer)
  await new Promise<void>((resolve) => window.setTimeout(resolve, 50))
  // a user save in another second (dcterms:modified) would release `captured` (CI, 2026-12-20)
  expect((await view.handle.save({ background: true })).name).toBe('Source.docx')
  expect(view.ctx.onTitle).not.toHaveBeenCalledWith('Foreign.docx')
  const receipt = { ...captured, name: 'Event rename.docx', lastModified: 5678 }
  flushSync(() =>
    window.dispatchEvent(
      new CustomEvent('gladoffice-save-complete', { detail: { file: receipt } }),
    ),
  )
  await settle(() => expect(view.ctx.onTitle).toHaveBeenLastCalledWith(receipt.name))
  expect(await view.handle.save()).toEqual(receipt)
  expect(bridge()!.editor).toBe(editor)
  flushSync(() => expect(editor.commands.undo()).toBe(true))
  expect(editor.state.doc.textContent).toBe('Original document.')
})

it('Docs browser entry exports through the shell and preserves cancellation', async () => {
  const view = await open()
  await editorReady()
  const original = await view.handle.save()
  expect(await bridge()!.exportHtml()).toBe(false)
  expect(bridge()!.getStatus()).toBe(translate('en', 'appExportHtmlCanceled'))
  expect(view.ctx.exportFile).toHaveBeenCalledOnce()
  const exported = vi.mocked(view.ctx.exportFile!).mock.calls[0][0]
  expect(exported).toMatchObject({ name: 'Source.html', mimeType: 'text/html' })
  expect(new TextDecoder().decode(exported.bytes)).toContain('Original document.')
  expect(view.ctx.platform.files.save).not.toHaveBeenCalled()
  expect(await view.handle.save()).toEqual(original)
})

it('Docs browser entry stamps an export before it reads the shell writer', async () => {
  const view = await open()
  await editorReady()
  let clock = 1000
  const writer = vi.fn<(file: OfficeFile) => Promise<boolean>>(async () => false)
  // a host whose writer is a getter that advances the clock when it is read
  Object.defineProperty(view.ctx, 'exportFile', { get: () => ((clock = 2000), writer) })
  const now = vi.spyOn(Date, 'now').mockImplementation(() => clock)
  expect(await bridge()!.exportHtml()).toBe(false)
  now.mockRestore()
  expect(writer.mock.calls).toEqual([[expect.objectContaining({ lastModified: 1000 })]])
})

it('Docs browser entry changes language and AI availability without replacing the document', async () => {
  const view = await open()
  const editor = await editorReady()
  const original = await view.handle.save()
  expect(view.handle.setLang).toBeTypeOf('function')
  expect(view.handle.setAi).toBeTypeOf('function')
  flushSync(() => view.handle.setLang!('fr'))
  await settle(() => expect(document.documentElement.lang).toBe(htmlLang('fr')))
  expect(view.target.querySelector('.rb-font-family')?.getAttribute('aria-label')).toBe(
    translate('fr', 'ribbonFontFamilyTip'),
  )
  // The AI assistant is the shell's dock, opened from the shell's AI button; the Review tab's
  // AI controls follow the AI availability.
  const reviewTab = view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="review"]')!
  reviewTab.click()
  const aiEntries = () =>
    [...view.target.querySelectorAll<HTMLButtonElement>('.gladoffice-ai')].map(
      (button) => button.getAttribute('aria-label') ?? button.textContent?.trim(),
    )
  await settle(() => expect(view.target.querySelector('[data-command^="review."]')).not.toBeNull())
  expect(aiEntries()).toEqual([])
  flushSync(() => view.handle.setAi!(true))
  await settle(() =>
    expect(aiEntries()).toEqual(expect.arrayContaining([translate('fr', 'ribbonEditorBtn')])),
  )
  expect(view.target.querySelector('.ai-entry')).toBeNull()
  flushSync(() => view.handle.setAi!(false))
  expect(aiEntries()).toEqual([])
  expect(bridge()!.editor).toBe(editor)
  expect(editor.state.doc.textContent).toBe('Original document.')
  expect(await view.handle.save()).toEqual(original)
})

it('Docs browser entry releases its editor and legacy bridge on disposal', async () => {
  const addWindow = vi.spyOn(window, 'addEventListener')
  const removeWindow = vi.spyOn(window, 'removeEventListener')
  const view = await open()
  const editor = await editorReady()
  const captured = await view.handle.save()
  const hooks = addWindow.mock.calls.filter(([type]) =>
    ['gladoffice-save-complete', 'gladoffice-lang-changed', 'gladoffice-theme-changed'].includes(
      type,
    ),
  )
  expect(hooks.length).toBeGreaterThan(0)
  await view.dispose()
  expect(view.target.children).toHaveLength(0)
  await settle(() => expect(editor.isDestroyed).toBe(true))
  expect(bridge() === undefined, 'The disposed entry must release its __gladofficeDocs hook').toBe(
    true,
  )
  expect(sourceUrls.size).toBe(0)
  expect(observers.every((observer) => observer.disconnect.mock.calls.length > 0)).toBe(true)
  for (const [type, callback] of hooks) {
    expect(
      removeWindow.mock.calls.some(
        ([removedType, removedCallback]) => removedType === type && removedCallback === callback,
      ),
    ).toBe(true)
  }
  const titleCalls = vi.mocked(view.ctx.onTitle).mock.calls.length
  window.dispatchEvent(
    new CustomEvent('gladoffice-save-complete', {
      detail: { file: { ...captured, name: 'Too late.docx' } },
    }),
  )
  view.handle.saved?.(captured)
  expect(vi.mocked(view.ctx.onTitle).mock.calls.length).toBe(titleCalls)
  await expect(view.handle.save()).rejects.toThrow(/closed/i)
})

it('Docs browser entry runs every cleanup when some throw and reports them in order', async () => {
  const view = await open(undefined, 'docs-cleanup-agent')
  await editorReady()
  // the agent's dispose throws first, then a later cleanup (the AI attribute observer)
  const agentFailure = new Error('agent dispose failed')
  const cleanupFailure = new Error('cleanup failed')
  const queue = view.handle.agentQueue as unknown as { dispose(): void }
  queue.dispose = () => {
    throw agentFailure
  }
  const realDisconnect = MutationObserver.prototype.disconnect
  const disconnect = vi
    .spyOn(MutationObserver.prototype, 'disconnect')
    .mockImplementationOnce(function (this: MutationObserver) {
      // the observer is released before the failure, so no later test reaches it
      realDisconnect.call(this)
      throw cleanupFailure
    })
  expect(() => view.handle.dispose()).toThrow(
    new AggregateError([agentFailure, cleanupFailure], 'Failed to release the Docs editor'),
  )
  disconnect.mockRestore()
  // the cleanups after the failing ones still ran: the editor is unmounted
  await Promise.resolve()
  flushSync()
  expect(view.target.children).toHaveLength(0)
})

it('Docs browser entry preserves Markdown source and saves semantic edits as Markdown', async () => {
  const source = '\uFEFF# Source heading\r\n\r\nOriginal Markdown.\r\n'
  const file = {
    id: 'markdown-source',
    name: 'Notes.md',
    mimeType: 'text/markdown',
    lastModified: 1234,
    bytes: new TextEncoder().encode(source),
  }
  const view = await open(file)
  expect(view.target.querySelector('[data-docs-root="svelte"]')).not.toBeNull()
  const editor = await editorReady('Original Markdown.')
  expect(await view.handle.save()).toEqual(file)
  append(editor, ' Edited semantically.')
  const saved = await view.handle.save()
  expect(saved).toMatchObject({ id: file.id, name: 'Notes.md', mimeType: 'text/markdown' })
  expect(new TextDecoder().decode(saved.bytes)).toContain('# Source heading')
  expect(new TextDecoder().decode(saved.bytes)).toContain('Original Markdown. Edited semantically.')
  expect(saved.bytes[0]).not.toBe(0x50)
  acknowledge(view.handle, { ...saved, name: 'Renamed.md', lastModified: 9876 })
  await settle(() => expect(view.ctx.onTitle).toHaveBeenLastCalledWith('Renamed.md'))
  expect(await view.handle.save()).toEqual({ ...saved, name: 'Renamed.md', lastModified: 9876 })
  expect(view.ctx.platform.files.save).not.toHaveBeenCalled()
})

it('Docs browser entry sends no dirty report while capturing a Markdown save', async () => {
  // the shell counts every "dirty" report as a new edit: one sent by the save's own
  // capture kept the saved tab dirty (e2e/web/docs-markdown.nightly.spec.ts)
  const view = await open({
    id: 'markdown-quiet-save',
    name: 'Quiet.md',
    bytes: new TextEncoder().encode('Original Markdown.\n'),
    mimeType: 'text/markdown',
    lastModified: 123,
  })
  const editor = await editorReady('Original Markdown.')
  append(editor, ' Edited.')
  await settle(() => expect(view.ctx.onDirty).toHaveBeenLastCalledWith(true))
  const before = vi.mocked(view.ctx.onDirty).mock.calls.length
  const saved = await view.handle.save()
  flushSync()
  expect(vi.mocked(view.ctx.onDirty).mock.calls.slice(before)).toEqual([])
  acknowledge(view.handle, saved)
  await settle(() => expect(view.ctx.onDirty).toHaveBeenLastCalledWith(false))
})

it.each(['docx', 'markdown'] as const)(
  'Docs background captures preserve pending user save receipts for %s',
  async (kind) => {
    const file: OfficeFile =
      kind === 'docx'
        ? await docx()
        : {
            id: 'markdown-recovery-source',
            name: 'Recovery.md',
            bytes: new TextEncoder().encode('Original Markdown.\n'),
            mimeType: 'text/markdown',
            lastModified: 123,
          }
    const view = await open(file)
    const editor = await editorReady(kind === 'docx' ? 'Original document.' : 'Original Markdown.')
    append(editor, ' User save.')
    const userCapture = await view.handle.save()
    append(editor, ' Later recovery.')
    const recovery = await view.handle.save({ background: true })
    const persisted = { ...userCapture, name: kind === 'docx' ? 'Saved.docx' : 'Saved.md' }
    acknowledge(view.handle, persisted)
    // A new capture must wait for the queued asynchronous acknowledgment.
    const current = await view.handle.save({ background: true })
    expect(current.name).toBe(persisted.name)
    expect(editor.getText()).toContain('Later recovery.')
    expect(view.ctx.onDirty).toHaveBeenLastCalledWith(true)
    acknowledge(view.handle, { ...recovery, name: 'Unacknowledged recovery' })
    expect((await view.handle.save({ background: true })).name).toBe(persisted.name)
    expect(view.ctx.onTitle).toHaveBeenLastCalledWith(persisted.name)
    expect(view.ctx.onDirty).toHaveBeenLastCalledWith(true)
  },
)

it('Docs browser entry accepts byte buffers from another realm and rejects invalid payloads', async () => {
  const view = await open()
  await editorReady()
  const captured = await view.handle.save()
  const foreignBytes = runInNewContext('new Uint8Array(bytes)', {
    bytes: [...captured.bytes],
  }) as Uint8Array
  expect(foreignBytes instanceof Uint8Array).toBe(false)
  const persisted = { ...captured, bytes: foreignBytes, name: 'Across frames.docx' }
  acknowledge(view.handle, {
    ...persisted,
    bytes: [...foreignBytes] as unknown as Uint8Array,
    name: 'Invalid.docx',
  })
  expect((await view.handle.save({ background: true })).name).toBe(captured.name)
  acknowledge(view.handle, persisted)
  expect((await view.handle.save({ background: true })).name).toBe(persisted.name)
  expect(view.ctx.onDirty).toHaveBeenLastCalledWith(false)
})

it('Docs browser entry wires Markdown tools to source-format saves', async () => {
  const file: OfficeFile = {
    id: 'markdown-tools-source',
    name: 'Tools.md',
    bytes: new TextEncoder().encode('Semantic heading.\n'),
    mimeType: 'text/markdown',
    lastModified: 123,
  }
  const view = await open(file)
  const editor = await editorReady('Semantic heading.')
  // a lazy panel (docs-panels.ts), maybe in after the text; its style field is a LazySelect
  await loadSelect()
  const style = await settle(
    () => {
      flushSync()
      const select = view.target.querySelector<HTMLButtonElement>('[data-md-style]')
      return select ?? expect.unreachable('no Markdown style field yet')
    },
    { timeout: 15_000 },
  )
  flushSync(() => {
    editor.commands.setTextSelection(1)
    style.focus()
  })
  pickOption(style, 'heading-2')
  const captured = await view.handle.save()
  expect(captured.name).toBe('Tools.md')
  expect(new TextDecoder().decode(captured.bytes)).toBe('## Semantic heading.\n')
  flushSync(() => expect(editor.commands.undo()).toBe(true))
  expect(await view.handle.save()).toEqual(file)
  await view.dispose()
  const word = await open()
  await editorReady()
  expect(word.target.querySelector('[data-md-style]')).toBeNull()
})

it('Docs browser entry leaves shared AI unavailable without a shell session ID', async () => {
  const { handle } = await open()
  await editorReady()
  expect(handle.agent).toBeUndefined()
  handle.setAi?.(true)
  expect(handle.agent).toBeUndefined()
})

it('Docs browser entry exposes guarded real tools and revokes before controller teardown', async () => {
  const { handle, ctx, dispose } = await open(undefined, 'docs-native-agent')
  const editor = await editorReady()
  const surface = handle.agent!
  expect(surface).toBeDefined()
  const context = await surface.inspect({})
  expect(context.ok).toBe(true)
  if (!context.ok) throw new Error(context.message)
  expect(context.value.document).toContain('Original document.')
  const names = context.value.manifest.tools.map((tool) => tool.name)
  expect(names).toContain('set_header_footer')
  // library pictures need no attachment reader (agent-editors.md, Library pictures and SVG assets in Docs and PDF)
  expect(names).toEqual(expect.arrayContaining(['insert_picture', 'picture_search']))
  expect(names).not.toContain('write_document')
  handle.setAi?.(true)
  expect(await surface.beginRun({ runId: 'native-run', attachmentIds: [] })).toMatchObject({
    ok: true,
  })
  const call = {
    runId: 'native-run',
    call: {
      id: 'native-call',
      name: 'replace_blocks',
      input: { startBlockIndex: 0, endBlockIndex: 0, html: '<p>Shared AI edit.</p>' },
    },
  }
  const changed = await surface.execute(call)
  expect(changed).toMatchObject({ ok: true, value: { mutated: true } })
  expect(editor.state.doc.textContent).toBe('Shared AI edit.')
  expect(ctx.platform.files.save).not.toHaveBeenCalled()
  expect(ctx.platform.files.export).not.toHaveBeenCalled()
  const pending = surface.execute(call)
  const closing = dispose()
  expect(await pending).toMatchObject({ ok: false, code: 'disposed' })
  expect(await surface.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
  await closing
})

it('Docs browser entry advertises write_document and shows the live draft card with a shell writer port', async () => {
  let onUpdate: ((update: AgentWriterUpdate) => void) | undefined
  let writeSignal: AbortSignal | undefined
  const agentWriter: AgentWriterPort = {
    write(_request, listener, signal) {
      onUpdate = listener
      writeSignal = signal
      return { result: new Promise(() => {}), stop: vi.fn(), decide: vi.fn(async () => false) }
    },
  }
  const previous = document.documentElement.dataset.gladofficeAi
  document.documentElement.dataset.gladofficeAi = 'on'
  cleanups.push(() => {
    if (previous === undefined) delete document.documentElement.dataset.gladofficeAi
    else document.documentElement.dataset.gladofficeAi = previous
  })
  const file = await docx()
  const ctx = context(file)
  ctx.agentSessionId = 'docs-native-writer'
  ctx.agentWriter = agentWriter
  const target = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(target, ctx)
  cleanups.push(async () => {
    handle.dispose()
    await Promise.resolve()
    flushSync()
  })
  const editor = await editorReady()
  const surface = handle.agent!
  const inspected = await surface.inspect({})
  if (!inspected.ok) throw new Error(inspected.message)
  expect(inspected.value.manifest.tools.map((tool) => tool.name)).toContain('write_document')
  await surface.beginRun({ runId: 'writer-run', attachmentIds: [] })
  const pending = surface.execute({
    runId: 'writer-run',
    call: {
      id: 'writer-call',
      name: 'write_document',
      input: { plan: 'A paragraph', afterBlockIndex: 0 },
    },
  })
  await settle(() => expect(onUpdate).toBeDefined())
  onUpdate!({ status: 'writing', writeId: 1, html: '<p>Streaming draft</p>', blocks: 1 })
  flushSync()
  await settle(() => expect(editor.state.doc.textContent).toContain('Streaming draft'))
  expect(target.querySelector('.ai-writer-card')?.textContent).toContain(
    translate('en', 'aiWritingDocument', { blocks: 1 }),
  )
  await surface.endRun({ runId: 'writer-run' })
  expect((await pending).ok).toBe(false)
  expect(writeSignal?.aborted).toBe(true)
  flushSync()
  expect(editor.state.doc.textContent).toBe('Original document.')
  expect(target.querySelector('.ai-writer-card')).toBeNull()
})

it('Docs browser entry exposes its batch edit queue and releases captured selections', async () => {
  const requestAgent = vi.fn()
  const file = await docx()
  const ctx = context(file)
  ctx.agentSessionId = 'docs-native-queue'
  ctx.agentHost = { requestAgent } as unknown as NonNullable<typeof ctx.agentHost>
  const target = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(target, ctx)
  cleanups.push(async () => {
    handle.dispose()
    await Promise.resolve()
    flushSync()
  })
  const editor = await editorReady()
  expect(handle.agentQueue).toBeDefined()
  const rows = vi.fn()
  const unsubscribe = handle.agentQueue!.subscribe(rows)
  expect(rows).toHaveBeenLastCalledWith(expect.objectContaining({ items: [] }))
  const surface = handle.agent!
  editor.commands.setTextSelection({ from: 1, to: 9 })
  const captured = await surface.inspect({})
  if (!captured.ok) throw new Error(captured.message)
  const selectionId = captured.value.selection!.id
  expect(await surface.inspect({ selectionId })).toMatchObject({ ok: true })
  handle.releaseAgentSelection!(selectionId)
  expect(await surface.inspect({ selectionId })).toMatchObject({ ok: false, code: 'stale' })
  // Unknown IDs are ignored.
  handle.releaseAgentSelection!('unknown')
  unsubscribe()
})

it.each(['docm', 'dotx', 'dotm'] as const)(
  'Docs browser entry preserves source-format identity through save and copies: %s',
  async (extension) => {
    const file = await docx()
    const zip = await JSZip.loadAsync(file.bytes)
    const mainTypes = {
      docm: 'application/vnd.ms-word.document.macroEnabled.main+xml',
      dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml',
      dotm: 'application/vnd.ms-word.template.macroEnabledTemplate.main+xml',
    }
    const xml = await zip.file('[Content_Types].xml')!.async('string')
    zip.file('[Content_Types].xml', xml.replace(`${DOCX_MIME}.main+xml`, mainTypes[extension]))
    zip.file('word/vbaProject.bin', new Uint8Array([9, 8, 7, 0, 255]))
    file.bytes = await zip.generateAsync({ type: 'uint8array' })
    file.name = `Source.${extension}`
    file.mimeType = 'application/octet-stream'
    const view = await open(file)
    const editor = await editorReady()
    const clean = await view.handle.save()
    expect(clean.bytes).toEqual(file.bytes)
    expect(clean.name).toBe(file.name)
    expect(clean.mimeType).not.toBe('application/octet-stream')
    append(editor, ' Edited format.')
    const capture = await view.handle.save()
    const saved = await JSZip.loadAsync(capture.bytes)
    expect(await saved.file('word/vbaProject.bin')!.async('uint8array')).toEqual(
      new Uint8Array([9, 8, 7, 0, 255]),
    )
    expect(await saved.file('[Content_Types].xml')!.async('string')).toContain(mainTypes[extension])
    acknowledge(view.handle, { ...capture, name: `Renamed.${extension}` })
    await settle(() => expect(view.ctx.onTitle).toHaveBeenLastCalledWith(`Renamed.${extension}`))
    const openNew = vi.fn()
    view.ctx.openNew = openNew
    await host().openCopy()
    expect(openNew).toHaveBeenCalledWith(
      expect.objectContaining({ name: `Renamed.${extension}`, bytes: capture.bytes }),
    )
    expect(openNew.mock.calls[0][0].id).not.toBe(file.id)
    expect((await view.handle.save()).bytes).toEqual(capture.bytes)
    await view.dispose()
    const reopened = await open(capture)
    expect((await editorReady('Edited format.')).getText()).toContain('Original document.')
    await reopened.dispose()
  },
)

it.each(['txt', 'html'] as const)(
  'Docs browser entry opens and saves %s through native source sessions',
  async (extension) => {
    const text =
      extension === 'txt'
        ? '# Literal title\n\n**literal**'
        : '<h1>Literal title</h1><p><strong>Body</strong></p>'
    const file: OfficeFile = {
      id: `native-${extension}`,
      name: `source.${extension}`,
      bytes: new TextEncoder().encode(text),
      mimeType: `text/${extension === 'txt' ? 'plain' : 'html'}`,
      lastModified: 1,
    }
    const view = await open(file)
    const editor = await editorReady('Literal title')
    if (extension === 'html') {
      const said = (lang: 'en' | 'fr') =>
        translate(lang, 'appDocsFormatWarning', {
          details: translate(lang, 'appFormatNoteFormatting'),
        })
      expect(bridge()!.getStatus()).toBe(said('en'))
      view.handle.setLang!('fr')
      expect(bridge()!.getStatus()).toBe(said('fr'))
      view.handle.setLang!('en')
    }
    expect((await view.handle.save()).bytes).toEqual(file.bytes)
    append(editor, ' Edited source.')
    const capture = await view.handle.save()
    expect(capture.name).toBe(file.name)
    const saved = new TextDecoder().decode(capture.bytes)
    expect(saved).toContain('Edited source.')
    if (extension === 'txt') expect(saved).toContain('**literal**')
    else expect(saved).toContain('<strong>Body Edited source.</strong>')
    await view.dispose()
    const reopened = await open(capture)
    await editorReady('Edited source.')
    await reopened.dispose()
  },
)

it.each([true, false])(
  'Docs browser entry leaves out what an HTML page hides only for a conversion (%s)',
  async (conversion) => {
    const file: OfficeFile = {
      id: 'hidden-html',
      name: 'page.html',
      bytes: new TextEncoder().encode('<p>Seen</p><p hidden>Secret</p>'),
      mimeType: 'text/html',
      lastModified: 1,
    }
    const view = await open(file, undefined, { conversion })
    await editorReady('Seen')
    const markdown = await view.handle.save({ format: 'md', agent: true })
    expect(new TextDecoder().decode(markdown.bytes).includes('Secret')).toBe(!conversion)
  },
)

it('Docs browser entry routes injected legacy conversion through save and recovery', async () => {
  const editing = await docx()
  const file: OfficeFile = {
    id: 'legacy-rtf',
    name: 'source.rtf',
    mimeType: 'application/rtf',
    bytes: new TextEncoder().encode('{\\rtf1 Original document.}'),
    lastModified: 1,
  }
  const ctx = context(file)
  const convert = vi.fn(async (request: { direction: 'import' | 'export'; bytes: Uint8Array }) => {
    if (request.direction === 'import') return { bytes: editing.bytes, diagnostics: [] }
    const zip = await JSZip.loadAsync(request.bytes)
    expect(await zip.file('word/document.xml')!.async('string')).toContain('Legacy edit.')
    return {
      bytes: new TextEncoder().encode('{\\rtf1 Original document. Legacy edit.}'),
      diagnostics: [],
    }
  })
  const target = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(target, ctx, { converter: { convert } })
  cleanups.push(() => handle.dispose())
  const editor = await editorReady()
  expect((await handle.save()).bytes).toEqual(file.bytes)
  expect(convert).toHaveBeenCalledTimes(1)
  append(editor, ' Legacy edit.')
  const capture = await handle.save()
  expect(new TextDecoder().decode(capture.bytes)).toBe('{\\rtf1 Original document. Legacy edit.}')
  expect(capture.name).toBe('source.rtf')
  acknowledge(handle, { ...capture, name: 'renamed.rtf' })
  await settle(() => expect(ctx.onTitle).toHaveBeenLastCalledWith('renamed.rtf'))
  expect((await handle.save()).bytes).toEqual(capture.bytes)
})

it('a Pages document opens through the converter as a new Word copy', async () => {
  const editing = await docx()
  const file: OfficeFile = {
    id: 'apple-pages',
    name: 'letter.pages',
    mimeType: 'application/vnd.apple.pages',
    bytes: new Uint8Array([0x50, 0x4b, 3, 4]),
    lastModified: 1,
  }
  const convert = vi.fn(async (request: { direction: 'import' | 'export'; format: string }) => {
    expect(request).toMatchObject({ direction: 'import', format: 'pages' })
    return { bytes: editing.bytes, diagnostics: [] }
  })
  const target = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(target, context(file), { converter: { convert } })
  cleanups.push(() => handle.dispose())
  const editor = await editorReady()
  append(editor, ' Edited.')
  // a new file saved as Word: never written back as Pages, the original stays as it was
  const capture = await handle.save()
  expect(capture.name).toBe('letter.docx')
  expect(capture.id).not.toBe(file.id)
  expect(capture.mimeType).toBe(DOCX_MIME)
  await validateDocsFamily(capture.bytes, 'docx')
  expect(convert).toHaveBeenCalledTimes(1)
  expect(handle.saveFormats?.().map((format) => format.id)).not.toContain('pages')
})

it('Docs browser entry reports conversion progress to the saving shell', async () => {
  const file: OfficeFile = {
    id: 'legacy-rtf-progress',
    name: 'source.rtf',
    mimeType: 'application/rtf',
    bytes: new TextEncoder().encode('{\\rtf1 Original document.}'),
    lastModified: 1,
  }
  const editing = await docx()
  const convert = vi.fn(
    async (request: {
      direction: 'import' | 'export'
      onProgress?: (phase: 'download' | 'start' | 'convert', fraction?: number) => void
    }) => {
      if (request.direction === 'import') return { bytes: editing.bytes, diagnostics: [] }
      request.onProgress?.('download', 0.5)
      request.onProgress?.('convert')
      return { bytes: new TextEncoder().encode('{\\rtf1 Saved.}'), diagnostics: [] }
    },
  )
  const target = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(target, context(file), { converter: { convert } })
  cleanups.push(() => handle.dispose())
  const editor = await editorReady()
  append(editor, ' Edited.')
  const onProgress = vi.fn()
  const capture = await handle.save({ onProgress })
  expect(new TextDecoder().decode(capture.bytes)).toBe('{\\rtf1 Saved.}')
  expect(onProgress).toHaveBeenCalledTimes(2)
})

it('Docs browser entry rejects retained HTML export callbacks after disposal', async () => {
  const view = await open()
  await editorReady()
  const retained = bridge()!.exportHtml
  await view.dispose()
  expect(await retained()).toBe(false)
  expect(view.ctx.exportFile).not.toHaveBeenCalled()
  expect(view.ctx.platform.files.export).not.toHaveBeenCalled()
})

it.each(['shell picker', 'shell download', 'shell cancel'])(
  'Docs derived exports use the real platform without save receipts or storage mutations: %s',
  async (route) => {
    // jsdom supplies Node's TextEncoder, whose arrays otherwise belong to a
    // different realm than the browser platform's strict byte-buffer contract.
    const NativeTextEncoder = TextEncoder
    vi.stubGlobal(
      'TextEncoder',
      class extends NativeTextEncoder {
        encode(input?: string) {
          return new Uint8Array(super.encode(input))
        }
      },
    )
    const source = await docx()
    const ctx = context(source)
    const records = new Map<StoreName, Map<string, unknown>>([
      ['files', new Map([[source.id, { id: source.id, file: source, accessedAt: 1 }]])],
      ['autosaves', new Map([[source.id, source]])],
    ])
    const storage: PlatformStorage = {
      get: async <T>(store: StoreName, key: string) => records.get(store)?.get(key) as T,
      all: async <T>(store: StoreName) => [...(records.get(store)?.values() ?? [])] as T[],
      keys: async () => [],
      write: vi.fn(async () => {}),
      update: async () => {},
    }
    const writer = { write: vi.fn(async (_bytes: Uint8Array) => {}), close: vi.fn(async () => {}) }
    // a picker closed at once never opened and downloads instead (docs/spec/shell.md,
    // Saving): the user closes this one after reading it for a second
    let clock = 0
    // the user keeps the suggested name: a picked name must keep the export's extension
    const picker = vi.fn(async (options: { suggestedName: string }): Promise<BrowserFileHandle> => {
      if (route.endsWith('cancel')) {
        clock += 1000
        throw new DOMException('Picker closed', 'AbortError')
      }
      return {
        name: options.suggestedName,
        // a new file from the save picker reads back empty, as in a browser (the newer-project
        // check reads the target before writing over it, gladaudio.md, Versions)
        getFile: vi.fn(async () => new File([], options.suggestedName)),
        createWritable: async () => writer,
      }
    })
    const download = vi.fn(async (_file: OfficeFile) => {})
    const platform = createPlatform({
      storage,
      download,
      now: () => clock,
      pickers: () => (route.endsWith('download') ? {} : { showSaveFilePicker: picker }),
    })
    const output = vi.spyOn(platform.files, 'export')
    const save = vi.spyOn(platform.files, 'save')
    const recovery = vi.spyOn(platform.autosave, 'put')
    ctx.platform = platform
    ctx.exportFile = vi.fn(async (file) => {
      await platform.files.export(file)
      return true
    })
    const target = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(target, ctx)
    cleanups.push(() => handle.dispose())
    const editor = await editorReady()
    await handle.save({ background: true })
    append(editor, ' Export without saving.')
    await settle(() => expect(ctx.onDirty).toHaveBeenLastCalledWith(true))
    const documentBefore = editor.state.doc
    const historyBefore = undoDepth(editor.state)
    const captured = await handle.save({ background: true })
    const successful = !route.endsWith('cancel')
    const htmlResult = await bridge()!.exportHtml()
    flushSync()
    expect(htmlResult, bridge()!.getStatus()).toBe(successful)
    const imageBytes = new Uint8Array([0, 1, 255, 127, 128])
    expect(await host().saveImageAs('data:image/png;base64,AAH/f4A=')).toEqual(
      successful ? { ok: true, path: 'Image.png' } : { ok: false },
    )
    expect(output).toHaveBeenCalledTimes(2)
    const html = output.mock.calls[0][0]
    expect(html.id).not.toBe(source.id)
    expect(html).toMatchObject({ name: 'Source.html', mimeType: 'text/html' })
    expect(new TextDecoder().decode(html.bytes)).toContain('Export without saving.')
    const image = output.mock.calls[1][0]
    expect(image).toMatchObject({ name: 'Image.png', mimeType: 'image/png', bytes: imageBytes })
    if (route.endsWith('download')) {
      expect(picker).not.toHaveBeenCalled()
      expect(download).toHaveBeenCalledTimes(2)
      expect(download.mock.calls[0][0].bytes).toEqual(html.bytes)
      expect(download.mock.calls[1][0].bytes).toEqual(imageBytes)
    } else {
      expect(picker).toHaveBeenCalledTimes(2)
      expect(download).not.toHaveBeenCalled()
      expect(writer.write).toHaveBeenCalledTimes(successful ? 2 : 0)
      expect(writer.close).toHaveBeenCalledTimes(successful ? 2 : 0)
      if (successful) {
        expect(writer.write.mock.calls[0][0]).toEqual(html.bytes)
        expect(writer.write.mock.calls[1][0]).toEqual(imageBytes)
      }
    }
    expect(save).not.toHaveBeenCalled()
    expect(recovery).not.toHaveBeenCalled()
    expect(storage.write).not.toHaveBeenCalled()
    for (const { id } of [source, html, image])
      expect(platform.files.lastSaveResult(id)).toBeUndefined()
    expect(await platform.files.get(source.id)).toEqual(source)
    expect(await platform.autosave.get(source.id)).toEqual(source)
    // A background capture and derived exports cannot mint a user-save receipt.
    await handle.saved!({ ...captured, name: 'Forged persistence.docx' })
    expect(ctx.onTitle).not.toHaveBeenCalledWith('Forged persistence.docx')
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    expect(editor.state.doc).toBe(documentBefore)
    expect(undoDepth(editor.state)).toBe(historyBefore)
    const after = await handle.save({ background: true })
    expect(after.name).toBe('Source.docx')
    expect(await xml(after)).toContain('Export without saving.')
    expect((await JSZip.loadAsync(after.bytes)).file('customXml/untouched.xml')).not.toBeNull()
    flushSync(() => expect(editor.commands.undo()).toBe(true))
    expect(editor.state.doc.textContent).toBe('Original document.')
  },
)

it.each(['success', 'failure'])(
  'Docs browser entry cancels HTML export completion after disposal: %s',
  async (outcome) => {
    const view = await open()
    await editorReady()
    let resolve!: (value: boolean) => void
    let reject!: (error: unknown) => void
    vi.mocked(view.ctx.exportFile!).mockImplementationOnce(
      () =>
        new Promise<boolean>((accept, fail) => {
          resolve = accept
          reject = fail
        }),
    )
    const pending = bridge()!.exportHtml()
    await settle(() => expect(view.ctx.exportFile).toHaveBeenCalledOnce())
    await view.dispose()
    if (outcome === 'success') resolve(true)
    else reject(new Error('Old output failed'))
    expect(await pending).toBe(false)
  },
)

it('Docs browser entry binds image exports to the owning source generation', async () => {
  const view = await open()
  const editor = await editorReady()
  const exporting = host().saveImageAs('data:image/png;base64,AAH/f4A=')
  noteDocumentSwapped(editor)
  expect(await exporting).toEqual({ ok: false })
  expect(view.ctx.exportFile).not.toHaveBeenCalled()
  expect(view.ctx.platform.files.export).not.toHaveBeenCalled()
})

it('Docs browser entry saves in a chosen format and ignores a relabeled acknowledgement', async () => {
  const view = await open()
  const editor = await editorReady()
  expect(view.handle.saveFormats!().map((format) => format.id)).toEqual([
    'docx',
    'docm',
    'dotx',
    'dotm',
    'gladdoc',
    'gladdoc_folder',
    'txt',
    'md',
    'html',
  ])
  append(editor, ' Chosen format.')
  const markdown = await view.handle.save({ format: 'md' })
  expect(markdown).toMatchObject({
    id: 'entry-source',
    name: 'Source.md',
    mimeType: 'text/markdown',
  })
  expect(new TextDecoder().decode(markdown.bytes)).toContain('Original document. Chosen format.')
  const template = await view.handle.save({ format: 'dotx' })
  expect(template.name).toBe('Source.dotx')
  expect(
    await (await JSZip.loadAsync(template.bytes)).file('[Content_Types].xml')!.async('string'),
  ).toContain('wordprocessingml.template.main+xml')
  expect(await xml(template)).toContain('Chosen format.')
  // the Markdown bytes are never adopted as this Word session's file
  acknowledge(view.handle, markdown)
  await Promise.resolve()
  expect(view.ctx.onTitle).not.toHaveBeenCalledWith('Source.md')
  const docx = await view.handle.save()
  expect(docx.name).toBe('Source.docx')
  expect(await xml(docx)).toContain('Chosen format.')
  await expect(view.handle.save({ format: 'exe' })).rejects.toThrow('exe')
})

it('Docs Save As in another format returns its conversion notes with the capture', async () => {
  const file = await docx()
  const zip = await JSZip.loadAsync(file.bytes)
  const types = await zip.file('[Content_Types].xml')!.async('string')
  zip.file(
    '[Content_Types].xml',
    types.replace(
      `${DOCX_MIME}.main+xml`,
      'application/vnd.ms-word.document.macroEnabled.main+xml',
    ),
  )
  zip.file('word/vbaProject.bin', new Uint8Array([9, 8, 7]))
  const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  zip.file(
    'word/_rels/document.xml.rels',
    rels.replace(
      '</Relationships>',
      '<Relationship Id="rIdVba" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>',
    ),
  )
  const view = await open({
    ...file,
    name: 'Macros.docm',
    bytes: await zip.generateAsync({ type: 'uint8array' }),
  })
  await editorReady()
  expect((await view.handle.save()).notices).toBeUndefined()
  expect((await view.handle.save({ background: true })).notices).toBeUndefined()
  const converted = await view.handle.save({ format: 'docx' })
  expect(converted.name).toBe('Macros.docx')
  expect(converted.notices).toEqual([
    translate('en', 'appDocsFormatWarning', { details: translate('en', 'appFormatNoteScripts') }),
  ])
})

it('Docs browser entry shows converter progress and cancels an opening conversion', async () => {
  const file: OfficeFile = {
    id: 'legacy-odt',
    name: 'source.odt',
    mimeType: 'application/vnd.oasis.opendocument.text',
    bytes: new Uint8Array([80, 75, 3, 4]),
    lastModified: 1,
  }
  let report!: (phase: 'download' | 'start' | 'convert', fraction?: number) => void
  let signal: AbortSignal | undefined
  const late = await docx()
  let finish!: () => void
  const converter = {
    convert: vi.fn(
      (request: {
        signal?: AbortSignal
        onProgress?: (phase: 'download' | 'start' | 'convert', fraction?: number) => void
      }) =>
        new Promise<{ bytes: Uint8Array; diagnostics: [] }>((resolve) => {
          signal = request.signal
          report = request.onProgress!
          finish = () => resolve({ bytes: late.bytes, diagnostics: [] })
        }),
    ),
  }
  const target = document.body.appendChild(document.createElement('div'))
  const mounting = mountEditor(target, context(file), { converter })
  await settle(() => expect(report).toBeTypeOf('function'))
  const status = () => target.querySelector('.docs-conversion[role="status"]')
  expect(status()?.textContent).toContain(translate('en', 'appDocsConverterStart'))
  report('download', 0.42)
  expect(status()?.querySelector('p')?.textContent).toBe(
    translate('en', 'appDocsConverterDownload', { percent: '42%' }),
  )
  report('convert')
  expect(status()?.querySelector('p')?.textContent).toBe(
    translate('en', 'appDocsConverterConvert', { percent: '' }).trim(),
  )
  status()!.querySelector('button')!.click()
  expect(signal?.aborted).toBe(true)
  finish()
  await expect(mounting).rejects.toMatchObject({
    name: 'AbortError',
    message: translate('en', 'appDocsConverterCancelled'),
  })
  expect(status()).toBeNull()
  expect(target.querySelector('.tiptap')).toBeNull()
})

it('Docs converter progress follows a live language switch while a file opens', async () => {
  const file: OfficeFile = {
    id: 'legacy-odt',
    name: 'source.odt',
    mimeType: 'application/vnd.oasis.opendocument.text',
    bytes: new Uint8Array([80, 75, 3, 4]),
    lastModified: 1,
  }
  let report!: (phase: 'download' | 'start' | 'convert', fraction?: number) => void
  const converter = {
    convert: vi.fn(
      (request: {
        signal?: AbortSignal
        onProgress?: (phase: 'download' | 'start' | 'convert', fraction?: number) => void
      }) =>
        new Promise<never>((_resolve, reject) => {
          report = request.onProgress!
          request.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
        }),
    ),
  }
  const target = document.body.appendChild(document.createElement('div'))
  const mounting = mountEditor(target, context(file), { converter })
  await settle(() => expect(report).toBeTypeOf('function'))
  const status = () => target.querySelector('.docs-conversion[role="status"]')
  report('download', 0.42)
  window.dispatchEvent(new CustomEvent('gladoffice-lang-changed', { detail: { lang: 'fr' } }))
  const percent = new Intl.NumberFormat('fr', { style: 'percent' }).format(0.42)
  expect(status()?.querySelector('p')?.textContent).toBe(
    translate('fr', 'appDocsConverterDownload', { percent }),
  )
  expect(status()?.querySelector('button')?.textContent).toBe(translate('fr', 'appCancel'))
  status()!.querySelector('button')!.click()
  await expect(mounting).rejects.toMatchObject({
    name: 'AbortError',
    message: translate('fr', 'appDocsConverterCancelled'),
  })
})

it('Docs browser entry lists its save formats only once the converter has answered', async () => {
  let answer!: () => void
  const converter = {
    convert: vi.fn(),
    canExport: vi.fn(() => false),
    ready: new Promise<void>((resolve) => (answer = resolve)),
  }
  const target = document.body.appendChild(document.createElement('div'))
  let mounted = false
  const mounting = mountEditor(target, context(await docx()), { converter }).then((handle) => {
    mounted = true
    return handle
  })
  // the editor is up, but the shell is not told it mounted while the probe is pending
  await settle(() => expect(target.querySelector('.tiptap')).not.toBeNull(), {
    timeout: 10_000,
  })
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(mounted).toBe(false)
  converter.canExport.mockReturnValue(true)
  answer()
  const handle = await mounting
  expect(handle.saveFormats!().map((format) => format.id)).toContain('odt')
  handle.dispose()
})

it('Docs browser entry tells the shell while an opening conversion shows its progress', async () => {
  const file: OfficeFile = {
    id: 'legacy-rtf',
    name: 'source.rtf',
    mimeType: 'application/rtf',
    bytes: new TextEncoder().encode('{\\rtf1 Legacy}'),
    lastModified: 1,
  }
  const converted = await docx()
  let finish!: () => void
  const converter = {
    convert: vi.fn(
      () =>
        new Promise<{ bytes: Uint8Array; diagnostics: [] }>((resolve) => {
          finish = () => resolve({ bytes: converted.bytes, diagnostics: [] })
        }),
    ),
  }
  const target = document.body.appendChild(document.createElement('div'))
  const ctx = context(file)
  const shown: boolean[] = []
  ctx.onOpeningProgress = (value) => {
    shown.push(value)
    // the progress is on the page whenever the shell is told it is shown
    expect(!!target.querySelector('.docs-conversion[role="status"]')).toBe(value)
  }
  const mounting = mountEditor(target, ctx, { converter })
  await settle(() => expect(finish).toBeTypeOf('function'))
  expect(shown).toEqual([true])
  finish()
  const handle = await mounting
  expect(shown).toEqual([true, false])
  handle.dispose()
})

it.each(['odt', 'rtf', 'doc'])(
  'Docs browser entry reports an unavailable converter when opening %s',
  async (extension) => {
    const file: OfficeFile = {
      id: `legacy-${extension}`,
      name: `source.${extension}`,
      mimeType: 'application/octet-stream',
      bytes: new Uint8Array([1, 2, 3]),
      lastModified: 1,
    }
    const target = document.body.appendChild(document.createElement('div'))
    const ctx = context(file)
    ctx.lang = 'fr'
    await expect(mountEditor(target, ctx)).rejects.toThrow(
      translate('fr', 'appDocsConverterUnavailable'),
    )
    expect(target.querySelector('.docs-conversion')).toBeNull()
  },
)

it.each(['md', 'txt'] as const)(
  'Docs browser entry saves a %s session as a Word document',
  async (extension) => {
    const file: OfficeFile = {
      id: `native-${extension}-to-docx`,
      name: `source.${extension}`,
      bytes: new TextEncoder().encode('Plain source text\n'),
      mimeType: extension === 'md' ? 'text/markdown' : 'text/plain',
      lastModified: 1,
    }
    const view = await open(file)
    const editor = await editorReady('Plain source text')
    const own = view.handle.saveFormats!().find((format) => format.id === extension)
    expect(own).toBeDefined()
    expect(own!.notice).toBeUndefined()
    append(editor, ' Typed in Docs.')
    const docx = await view.handle.save({ format: 'docx' })
    expect(docx.name).toBe('source.docx')
    expect(docx.mimeType).toBe(DOCX_MIME)
    await expect(validateDocsFamily(docx.bytes, 'docx')).resolves.toBeUndefined()
    expect(await xml(docx)).toContain('Typed in Docs.')
    // the session still saves its own format
    const source = await view.handle.save()
    expect(source.name).toBe(file.name)
    expect(new TextDecoder().decode(source.bytes)).toContain('Typed in Docs.')
  },
)

/** Stand-in French strings for keys that may still carry English placeholders. */
function frenchStrings(values: Record<string, string>) {
  // the French app shard as the editor loads it on demand
  const dictionary = appFr as Record<string, string>
  const original = { ...dictionary }
  cleanups.push(() => void Object.assign(dictionary, original))
  Object.assign(dictionary, values)
}

it("Docs browser entry reports open and save failures in the user's language", async () => {
  frenchStrings({
    appDocsSourceUnsupported: 'FR source',
    appDocsEncryptionUnsupported: 'FR chiffré',
    appDocsSaveAsUnsupported: 'FR type {format}',
    appDocsClosed: 'FR fermé',
    appDocsFormatMismatch: 'FR format {format}',
  })
  const french = (file: OfficeFile) => ({ ...context(file), lang: 'fr' })
  const source = await docx()
  const target = document.body.appendChild(document.createElement('div'))
  await expect(mountEditor(target, french({ ...source, name: 'Notes.xyz' }))).rejects.toThrow(
    'FR source',
  )
  // a compound file without an encrypted package (a .doc named .docx)
  const compound = CFB.utils.cfb_new()
  CFB.utils.cfb_add(compound, '/WordDocument', new Uint8Array(600))
  const encrypted = {
    ...source,
    bytes: new Uint8Array(CFB.write(compound, { type: 'array' }) as ArrayLike<number>),
  }
  await expect(mountEditor(target, french(encrypted))).rejects.toThrow('FR chiffré')
  const macro = await JSZip.loadAsync(source.bytes)
  const types = await macro.file('[Content_Types].xml')!.async('string')
  macro.file(
    '[Content_Types].xml',
    types.replace(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
      'application/vnd.ms-word.document.macroEnabled.main+xml',
    ),
  )
  const mismatched = { ...source, bytes: await macro.generateAsync({ type: 'uint8array' }) }
  await expect(mountEditor(target, french(mismatched))).rejects.toThrow('FR format docx')
  const handle = await mountEditor(target, french(source))
  cleanups.push(() => handle.dispose())
  await editorReady()
  await expect(handle.save({ format: 'xyz' })).rejects.toThrow('FR type xyz')
  handle.dispose()
  await expect(handle.save()).rejects.toThrow('FR fermé')
})

/** Valid content types pass the up-front check; the body fails in the editor's parse. */
async function corruptDocx(): Promise<OfficeFile> {
  const zip = await JSZip.loadAsync((await docx()).bytes)
  zip.file('word/document.xml', '<not-closed')
  return { ...(await docx()), bytes: await zip.generateAsync({ type: 'uint8array' }) }
}
const notReady = { name: 'EditorNotReadyError' }

it('a Word file whose body cannot be read shows the open failure and never saves over the original', async () => {
  frenchStrings({ appDocsInvalidPackage: 'FR fichier endommagé' })
  const corrupt = await corruptDocx()
  await expect(validateDocsFamily(corrupt.bytes, 'docx')).resolves.toBeUndefined()
  const ctx = { ...context(corrupt), lang: 'fr', onOpenFailed: vi.fn() }
  const target = document.body.appendChild(document.createElement('div'))
  cleanups.push(() => target.remove())
  // The shell's failure panel shows the message: the mount rejects with it when the parse
  // fails first, or the mounted editor reports it once the parse fails.
  const mounted = await mountEditor(target, ctx).catch((error: unknown) => error as Error)
  if (mounted instanceof Error) {
    expect(mounted.message).toBe('FR fichier endommagé')
    expect(ctx.onOpenFailed).not.toHaveBeenCalled()
  } else {
    cleanups.push(() => mounted.dispose())
    await settle(() => expect(ctx.onOpenFailed).toHaveBeenCalledWith('FR fichier endommagé'))
    await expect(mounted.save()).rejects.toMatchObject(notReady)
  }
  flushSync()
  expect(target.querySelector('.tiptap')).toBeNull()
  expect(bridge()?.editor?.isDestroyed ?? true).toBe(true)
  expect(ctx.onDirty).not.toHaveBeenCalled()
  expect(ctx.platform.files.save).not.toHaveBeenCalled()
})

it('late body failure becomes the shell failure panel and never saves', async () => {
  frenchStrings({ appDocsInvalidPackage: 'FR fichier endommagé' })
  const corrupt = await corruptDocx()
  let release!: () => void
  parseGate.hold = new Promise<void>((resolve) => (release = resolve))
  cleanups.push(() => {
    release()
    parseGate.hold = undefined
  })
  const ctx = { ...context(corrupt), lang: 'fr', onOpenFailed: vi.fn() }
  const target = document.body.appendChild(document.createElement('div'))
  cleanups.push(() => target.remove())
  // the editor is shown at once while the body still parses
  const handle = await mountEditor(target, ctx)
  cleanups.push(() => handle.dispose())
  flushSync()
  expect(target.querySelector('.gladoffice-file-menu-trigger')).not.toBeNull()
  // until the file settles there is nothing to save, in the foreground or as a recovery copy
  await expect(handle.save()).rejects.toMatchObject(notReady)
  await expect(handle.save({ background: true })).rejects.toMatchObject(notReady)
  await expect(handle.save({ format: 'md' })).rejects.toMatchObject(notReady)
  expect(ctx.onOpenFailed).not.toHaveBeenCalled()
  release()
  await settle(() => expect(ctx.onOpenFailed).toHaveBeenCalledWith('FR fichier endommagé'))
  expect(ctx.onOpenFailed).toHaveBeenCalledTimes(1)
  // the editor released itself: nothing is left to use or to save over the original
  flushSync()
  expect(target.querySelector('.tiptap')).toBeNull()
  expect(bridge()?.editor?.isDestroyed ?? true).toBe(true)
  await expect(handle.save()).rejects.toMatchObject(notReady)
  expect(ctx.onDirty).not.toHaveBeenCalled()
  expect(ctx.platform.files.save).not.toHaveBeenCalled()
})

it.each(['before', 'after'])(
  "code that does not arrive while a file opens fails the open with the browser's own message, %s the mount returns",
  async (when) => {
    const message = 'Failed to fetch dynamically imported module: /assets/engine-1a2b.js'
    let fail!: () => void
    let answer!: () => void
    parseGate.hold = new Promise<void>((resolve) => (fail = resolve))
    parseGate.error = new TypeError(message)
    cleanups.push(() => {
      fail()
      answer()
      parseGate.hold = parseGate.error = undefined
    })
    const converter = {
      convert: vi.fn(),
      // the mount returns once the converter has answered
      ready: new Promise<void>((resolve) => (answer = resolve)),
    }
    const ctx = { ...context(await docx()), onOpenFailed: vi.fn() }
    const target = document.body.appendChild(document.createElement('div'))
    cleanups.push(() => target.remove())
    const mounting = mountEditor(target, ctx, { converter })
    await settle(() => expect(target.querySelector('.tiptap')).not.toBeNull())
    if (when === 'before') {
      const rejected = expect(mounting).rejects.toThrow(message)
      fail()
      // the failure is told in the same task
      await new Promise((resolve) => setTimeout(resolve))
      answer()
      await rejected
      expect(ctx.onOpenFailed).not.toHaveBeenCalled()
    } else {
      answer()
      const handle = await mounting
      cleanups.push(() => handle.dispose())
      fail()
      await settle(() => expect(ctx.onOpenFailed).toHaveBeenCalledWith(message))
    }
  },
)

it('Docs browser entry shows an HTML altChunk', async () => {
  const zip = await JSZip.loadAsync((await docx()).bytes)
  const body = await zip.file('word/document.xml')!.async('string')
  zip.file(
    'word/document.xml',
    body.replace('<w:p><w:r><w:t>Original document.', '<w:altChunk r:id="rIdChunk"/>$&'),
  )
  zip.file(
    'word/afchunk.htm',
    '<html><body><h2>Embedded heading</h2><p>From HTML.</p></body></html>',
  )
  const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  zip.file(
    'word/_rels/document.xml.rels',
    rels.replace(
      '</Relationships>',
      '<Relationship Id="rIdChunk" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/aFChunk" Target="afchunk.htm"/></Relationships>',
    ),
  )
  const types = await zip.file('[Content_Types].xml')!.async('string')
  zip.file(
    '[Content_Types].xml',
    types.replace('</Types>', '<Default Extension="htm" ContentType="text/html"/></Types>'),
  )
  const file = { ...(await docx()), bytes: await zip.generateAsync({ type: 'uint8array' }) }
  const view = await open(file)
  const editor = await editorReady()
  expect(editor.state.doc.textContent).toContain('Embedded heading')
  expect(editor.state.doc.textContent).toContain('From HTML.')
  // untouched: the original bytes, chunk and all
  expect((await view.handle.save()).bytes).toEqual(file.bytes)
})

// the fixtures' password, set before the product became GladOffice
const PASSWORD = 'GladOffice pässwörd 1'
function encryptedFile(): OfficeFile {
  const here = import.meta.dirname
  const fixture = join(here, '../../../packages/docs-core/tests/fixtures/encrypted/agile.docx')
  return {
    id: 'encrypted-source',
    name: 'Secret.docx',
    mimeType: DOCX_MIME,
    lastModified: 1234,
    bytes: new Uint8Array(readFileSync(fixture)),
  }
}
/** Mount without waiting: the password dialog shows before the mount settles. */
function mountPending(file: OfficeFile) {
  const ctx = context(file)
  ctx.onOpeningProgress = vi.fn()
  const target = document.body.appendChild(document.createElement('div'))
  const mounted = mountEditor(target, ctx)
  mounted.then(
    (handle) => cleanups.push(() => handle.dispose()),
    () => {},
  )
  const dialog = async () => {
    await settle(() => expect(target.querySelector('input')).not.toBeNull())
    const input = target.querySelector<HTMLInputElement>('input')!
    const buttons = [
      ...target.querySelectorAll<HTMLButtonElement>('.gladoffice-dialog-actions button'),
    ]
    return {
      text: () => target.textContent ?? '',
      submit(password: string) {
        flushSync(() => {
          input.value = password
          input.dispatchEvent(new Event('input', { bubbles: true }))
        })
        flushSync(() => buttons[1].click())
      },
      cancel: () => flushSync(() => buttons[0].click()),
    }
  }
  return { ctx, target, mounted, dialog }
}
async function openEncrypted(tryWrongFirst = false) {
  const file = encryptedFile()
  const view = mountPending(file)
  const dialog = await view.dialog()
  expect(dialog.text()).toContain(translate('en', 'appOpenPwdBody', { name: 'Secret.docx' }))
  expect(view.ctx.onOpeningProgress).toHaveBeenCalledWith(true)
  if (tryWrongFirst) {
    dialog.submit('wrong password')
    await settle(() => expect(dialog.text()).toContain(translate('en', 'appDocPwdWrong')))
  }
  dialog.submit(PASSWORD)
  const handle = await view.mounted
  expect(view.ctx.onOpeningProgress).toHaveBeenLastCalledWith(false)
  expect(view.target.querySelector('.pwd-dialog')).toBeNull()
  return { file, handle, editor: await editorReady('Agile secret text.') }
}

it('Docs browser entry opens an encrypted docx after asking for its password', async () => {
  const { editor } = await openEncrypted(true)
  expect(editor.state.doc.textContent).toContain('Filler paragraph.')
})

it('Docs browser entry saves an untouched encrypted docx byte-identical', async () => {
  const { file, handle } = await openEncrypted()
  expect((await handle.save()).bytes).toEqual(file.bytes)
  expect((await handle.save({ background: true })).bytes).toEqual(file.bytes)
})

it('Docs browser entry saves an edited encrypted docx with the same password', async () => {
  const { handle, editor } = await openEncrypted()
  append(editor, ' Edited secret.')
  for (const saved of [await handle.save(), await handle.save({ background: true })]) {
    expect(saved.name).toBe('Secret.docx')
    expect(isEncryptedPackage(saved.bytes)).toBe(true)
    const plain = (await decryptDocx(saved.bytes, PASSWORD)).plain
    expect(await xml({ ...saved, bytes: plain })).toContain('Edited secret.')
  }
  const template = await handle.save({ format: 'dotx' })
  expect(template.name).toBe('Secret.dotx')
  expect(isEncryptedPackage(template.bytes)).toBe(true)
  expect(template.notices).toBeUndefined()
})

it('Docs browser entry warns when Save As writes an encrypted document unencrypted', async () => {
  const { handle } = await openEncrypted()
  const markdown = await handle.save({ format: 'md' })
  expect(new TextDecoder().decode(markdown.bytes)).toContain('Agile secret text.')
  expect(markdown.notices).toContain(
    translate('en', 'appDocsSavedWithoutPassword', { format: 'md' }),
  )
})

it('Docs browser entry rejects the open when the password dialog is cancelled', async () => {
  const view = mountPending(encryptedFile())
  ;(await view.dialog()).cancel()
  await expect(view.mounted).rejects.toThrow(translate('en', 'appDocsPasswordCancelled'))
  expect(view.target.querySelector('.pwd-dialog')).toBeNull()
})

// .gladdoc, the git-friendly Docs format (docs/spec/gladdoc.md)
const GLADDOC_MIME = 'application/vnd.gladoffice.document+zip'
async function gladdocFile(newer = false): Promise<OfficeFile> {
  const { docxToGladdoc, packGladdoc } = await import('@gladoffice/gladdoc')
  const source = await docx()
  const files = docxToGladdoc(source.bytes)
  if (newer) {
    // a newer GladOffice's minor, with an envelope field this reader does not know
    const json = new TextDecoder().decode(files.get('document.json'))
    const changed = json.replace('"minor": 0,', '"minor": 1,\n  "colour": "red",')
    expect(changed).not.toBe(json)
    files.set('document.json', new TextEncoder().encode(changed))
  }
  return {
    id: 'gladdoc-source',
    name: 'Source.gladdoc',
    mimeType: GLADDOC_MIME,
    lastModified: 1,
    bytes: packGladdoc(files),
  }
}
/** the block lines of a .gladdoc's body: `<id> <kind> | <text>` */
async function bodyLines(bytes: Uint8Array) {
  const { unpackGladdoc } = await import('@gladoffice/gladdoc')
  const body = new TextDecoder().decode(unpackGladdoc(bytes).get('text/document.gdt'))
  return Object.assign(
    body.split('\n').filter((line) => /^[0-9a-z]{8} /.test(line)),
    { body },
  )
}

it('a .gladdoc opens in Docs', async () => {
  const file = await gladdocFile()
  const { handle } = await open(file)
  await editorReady()
  // a clean save writes the bytes it opened; the folder form is listed beside the file
  expect((await handle.save()).bytes).toEqual(file.bytes)
  const formats = handle.saveFormats!()
  // it carries embedded fonts like the Word types (docs/spec/font-embedding.md, 2)
  expect(formats.find((format) => format.id === 'gladdoc')).toEqual({
    id: 'gladdoc',
    extensions: ['gladdoc'],
    mimeType: GLADDOC_MIME,
    fonts: true,
  })
  expect(formats.find((format) => format.id === 'gladdoc_folder')).toMatchObject({
    extensions: ['gladdoc'],
    folder: true,
  })
  // a misnamed one opens by its stored mimetype
  const misnamed = await open({ ...file, id: 'misnamed', name: 'Source' })
  await editorReady()
  expect((await misnamed.handle.save()).bytes).toEqual(file.bytes)
})

it('saving a .gladdoc carries the ids of the opened file', async () => {
  const file = await gladdocFile()
  const { handle } = await open(file)
  const editor = await editorReady()
  append(editor, ' Edited.')
  const capture = await handle.save()
  expect(capture.name).toBe('Source.gladdoc')
  expect(capture.mimeType).toBe(GLADDOC_MIME)
  const before = await bodyLines(file.bytes)
  const after = await bodyLines(capture.bytes)
  expect(after.map((line) => line.slice(0, 8))).toEqual(before.map((line) => line.slice(0, 8)))
  // one sentence per line: the edit is a line of its own
  expect(after.body).toContain('Original document.\n| Edited.\n')
  // after the shell's receipt, the next save carries the saved file's ids
  acknowledge(handle, capture)
  append(editor, ' Again.')
  const next = await bodyLines((await handle.save()).bytes)
  expect(next.map((line) => line.slice(0, 8))).toEqual(before.map((line) => line.slice(0, 8)))
})

it('Save As .gladdoc writes a file that opens with the edit', async () => {
  const { handle } = await open()
  const editor = await editorReady()
  append(editor, ' Edited.')
  // a full-fidelity format: not an export format (shell.md, Save as type)
  expect(handle.saveFormats!().find((format) => format.id === 'gladdoc')?.export).toBeUndefined()
  const capture = await handle.save({ format: 'gladdoc' })
  expect(capture.name).toBe('Source.gladdoc')
  expect(capture.mimeType).toBe(GLADDOC_MIME)
  const { gladdocToDocx, isGladdocZip, unpackGladdoc } = await import('@gladoffice/gladdoc')
  expect(isGladdocZip(capture.bytes)).toBe(true)
  const reopened = await open({
    ...capture,
    id: 'reopened',
    bytes: capture.bytes,
  })
  await editorReady('Original document. Edited.')
  expect(await xml({ ...capture, bytes: gladdocToDocx(unpackGladdoc(capture.bytes)) })).toContain(
    'Original document. Edited.',
  )
  // the folder form encodes the same way; the platform writes it as a folder
  expect((await reopened.handle.save({ format: 'gladdoc_folder' })).name).toBe('Source.gladdoc')
})

it('a .gladdoc of a newer minor opens read-only with a notice', async () => {
  // docs/spec/shell.md, A file that must not be saved over
  const onSaveAsFirst = vi.fn()
  const { handle } = await open(await gladdocFile(true), undefined, { onSaveAsFirst })
  const editor = await editorReady()
  expect(onSaveAsFirst).toHaveBeenCalledOnce()
  await settle(() => expect(bridge()!.getStatus()).toBe(translate('en', 'appDocsGladdocNewer')))
  // an edited document's Save As .gladdoc writes it at this reader's minor, with the
  // opened file's ids
  append(editor, ' Edited.')
  const capture = await handle.save({ format: 'gladdoc' })
  const { unpackGladdoc } = await import('@gladoffice/gladdoc')
  const saved = new TextDecoder().decode(unpackGladdoc(capture.bytes).get('document.json'))
  expect(saved).toContain('"minor": 0,')
  expect(saved).not.toContain('colour')
  const ids = async (bytes: Uint8Array) => (await bodyLines(bytes)).map((line) => line.slice(0, 8))
  expect(await ids(capture.bytes)).toEqual(await ids((await gladdocFile(true)).bytes))
})

it('an unedited .gladdoc of a newer minor saves as a copy of this minor', async () => {
  const newer = await gladdocFile(true)
  const { handle } = await open(newer)
  await editorReady()
  const capture = await handle.save({ format: 'gladdoc' })
  const { unpackGladdoc } = await import('@gladoffice/gladdoc')
  const saved = new TextDecoder().decode(unpackGladdoc(capture.bytes).get('document.json'))
  expect(saved).toContain('"minor": 0,')
  const ids = async (bytes: Uint8Array) => (await bodyLines(bytes)).map((line) => line.slice(0, 8))
  expect(await ids(capture.bytes)).toEqual(await ids(newer.bytes))
})

it('a .gladdoc of this minor asks for no Save As', async () => {
  const onSaveAsFirst = vi.fn()
  await open(await gladdocFile(), undefined, { onSaveAsFirst })
  await editorReady()
  expect(onSaveAsFirst).not.toHaveBeenCalled()
  expect(bridge()!.getStatus()).not.toBe(translate('en', 'appDocsGladdocNewer'))
})

it('a .gladdoc keeps the Info Word cannot hold through an edit', async () => {
  // docs/spec/gladdoc.md, Docs editor, Info
  const { docxToGladdoc, packGladdoc, unpackGladdoc } = await import('@gladoffice/gladdoc')
  const files = docxToGladdoc((await docx()).bytes)
  const json = JSON.parse(new TextDecoder().decode(files.get('document.json')))
  const info = {
    title: 'Report',
    authors: [{ name: 'Ann', role: 'editor' }],
    license: 'MIT',
    language: ['fr', 'en'],
  }
  files.set('document.json', new TextEncoder().encode(JSON.stringify({ ...json, info })))
  const { handle } = await open({
    id: 'gladdoc-info',
    name: 'Info.gladdoc',
    mimeType: GLADDOC_MIME,
    lastModified: 1,
    bytes: packGladdoc(files),
  })
  const editor = await editorReady()
  // File › Document properties gets it in full
  expect(openedGitFileInfo()).toMatchObject(info)
  append(editor, ' Edited.')
  const capture = await handle.save({ format: 'gladdoc' })
  const saved = new TextDecoder().decode(unpackGladdoc(capture.bytes).get('document.json'))
  expect(JSON.parse(saved).info).toMatchObject(info)
})

it('Save As .gladdoc from a docx keeps the Info chosen in the session', async () => {
  // docs/spec/gladdoc.md, Docs editor, Info: roles, license and languages Word cannot hold
  const { handle } = await open()
  await editorReady()
  const info = {
    title: 'Report',
    authors: [{ name: 'Ann', role: 'editor' }],
    license: 'MIT',
    licenseText: 'Use it freely.',
    source: 'https://example.org/report',
    language: ['fr', 'en'],
  }
  flushSync(() => hosts.controller!.fileCtxRef.current.setDocInfo!(info))
  await settle(() => expect(hosts.controller!.fileCtxRef.current.docInfo).toEqual(info))
  const capture = await handle.save({ format: 'gladdoc' })
  const { readGladdocInfo, unpackGladdoc } = await import('@gladoffice/gladdoc')
  expect(readGladdocInfo(unpackGladdoc(capture.bytes))).toMatchObject(info)
})
