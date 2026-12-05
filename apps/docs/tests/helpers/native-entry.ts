// SPDX-License-Identifier: Apache-2.0
// The Docs browser entry's test harness: the production entry with its real document and
// editor tree. Only unavailable browser layout and font APIs and local source URLs are shimmed.
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { flushSync } from 'svelte'
import type { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import JSZip from 'jszip'
import { buildBlankDocx } from '@gladoffice/docx-engine'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { mountEditor } from '../../src/web/mount'

export const cleanups: (() => void | Promise<void>)[] = []
export const sourceUrls = new Map<string, Blob>()
export const observers: { disconnect: ReturnType<typeof vi.fn> }[] = []
let urlId = 0
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const bridge = () =>
  (
    window as unknown as {
      __gladofficeDocs?: {
        editor: Editor
        getStatus(): string
        exportHtml(): Promise<boolean>
      }
    }
  ).__gladofficeDocs

/** the shims for every test of the calling file; `reset` runs after each test's cleanups */
export function useNativeEntry(reset?: () => void) {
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
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value: () => [],
    })
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(),
    })
    Element.prototype.scrollTo ??= () => {}
    Element.prototype.scrollIntoView ??= () => {}
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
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
    reset?.()
    const requestedUrls = vi
      .mocked(fetch)
      .mock.calls.map(([input]) =>
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      )
    // only local blobs, and the converter's same-origin deployment manifest
    const manifest = new URL('convert/manifest.json', document.baseURI).href
    expect(
      requestedUrls.every((url) => url.startsWith('blob:docs-entry-') || url === manifest),
    ).toBe(true)
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.replaceChildren()
    delete (window as unknown as Record<string, unknown>).__gladofficeDocs
  })
}

export function context(file: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(async () => false),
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
export async function docx(): Promise<OfficeFile> {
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
export async function open(
  file?: OfficeFile,
  sessionId?: string,
  extra: Partial<EditorContext> = {},
) {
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
export async function editorReady(text = 'Original document.') {
  await vi.waitFor(() => {
    flushSync()
    expect(bridge()?.editor?.isDestroyed, bridge()?.getStatus()).toBe(false)
    expect(bridge()?.editor.state.doc.textContent, bridge()?.getStatus()).toContain(text)
  })
  return bridge()!.editor
}
export function append(editor: Editor, text: string) {
  flushSync(() => {
    editor.view.dispatch(
      closeHistory(editor.state.tr).insertText(text, editor.state.doc.content.size - 1),
    )
  })
}
export async function xml(file: OfficeFile) {
  return (await JSZip.loadAsync(file.bytes)).file('word/document.xml')!.async('string')
}
export function acknowledge(handle: EditorHandle, file: OfficeFile & { revision?: number }) {
  expect(handle.saved, 'The native entry must accept the shell persistence receipt').toBeTypeOf(
    'function',
  )
  flushSync(() => handle.saved!(file, file.revision))
}
