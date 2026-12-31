// SPDX-License-Identifier: Apache-2.0
/** Browser-only adapters shared by the document, Markdown and HTML renderers. */
import { isPlatformCancellation, type EditorContext, type OfficeFile } from '@gladoffice/platform'
import { clipboardPng, readImageBytes } from './image-bytes'
type BrowserTheme = 'light' | 'dark' | 'system'
import { DEFAULT_AI_PANEL_PREFS } from '@gladoffice/ui/ai-panel-prefs'
import { onShellLanguageChanged } from '@gladoffice/ui/shell-language'
import { toBase64 } from '@gladoffice/platform/base64'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import { contentDigest } from '@gladoffice/platform/content-digest'

export function signal<T extends unknown[] = []>() {
  const listeners = new Set<(...args: T) => void>()
  return {
    subscribe(fn: (...args: T) => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    emit(...args: T) {
      for (const listener of listeners) listener(...args)
    },
  }
}

/** A file an editor made, for the shell: a file of its own, of now. */
export const asOfficeFile = <T extends object>(file: T) => ({
  ...file,
  id: crypto.randomUUID(),
  lastModified: Date.now(),
})

export function exactBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer
}

/** Frame boundaries retain the byte-buffer type without sharing its constructor. */
export function isByteBuffer(value: unknown): value is Uint8Array {
  return (
    ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === '[object Uint8Array]'
  )
}

/**
 * A byte array's SHA-256, taken once (off the page for a large file): a capture's digest stays
 * with its bytes, which the shell's `saved` hands back as the same array (quality.md, Saves and
 * opens off the page). A failed digest is not kept.
 */
export function digestOnce() {
  const digests = new WeakMap<Uint8Array, Promise<string>>()
  return (bytes: Uint8Array): Promise<string> => {
    let hash = digests.get(bytes)
    if (!hash) {
      hash = contentDigest(bytes)
      digests.set(bytes, hash)
      hash.catch(() => digests.delete(bytes))
    }
    return hash
  }
}

export function createSession(context: EditorContext, extension: string, mimeType: string) {
  const initialId = context.file?.id ?? crypto.randomUUID()
  const contentType = context.file?.mimeType || mimeType
  let name = context.file?.name ?? `Untitled.${extension}`
  let current: OfficeFile | undefined = context.file
    ? { ...context.file, bytes: context.file.bytes.slice() }
    : undefined
  const adoptSaved = (file: OfficeFile) => {
    current = { ...file, bytes: file.bytes.slice() }
    name = file.name
  }

  const makeFile = (bytes: Uint8Array, nextName = name): OfficeFile => {
    name = nextName
    // Keep metadata and the original exact bytes when serializing a clean input.
    if (current && nextName === current.name && sameBytes(bytes, current.bytes)) {
      return { ...current, bytes: current.bytes.slice() }
    }
    return {
      id: current?.id ?? initialId,
      name,
      bytes: bytes.slice(),
      mimeType: current?.mimeType ?? contentType,
      lastModified: Date.now(),
    }
  }
  return {
    get id() {
      return current?.id ?? initialId
    },
    adoptSaved,
    get name() {
      return name
    },
    get file() {
      return current
    },
    get path() {
      return `${current?.id ?? initialId}/${name}`
    },
    makeFile,
  }
}

export function requestShellSave(saveAs = false) {
  window.dispatchEvent(new CustomEvent('gladoffice-save-request', { detail: { saveAs } }))
}

/** Explicit browser capabilities. Unsupported native functions never report success. */
export function commonApi(
  context: EditorContext,
  exportSource: () => unknown = () => context.file,
) {
  const lifetime = new AbortController()
  const themeChanged = (event: Event) =>
    applyTheme((event as CustomEvent<{ theme?: unknown }>).detail?.theme)
  window.addEventListener('gladoffice-theme-changed', themeChanged)
  return {
    onLanguageChanged: onShellLanguageChanged,
    getTheme: async () => context.platform.settings.get<BrowserTheme>('theme', 'system'),
    getDocumentTheme: async () => context.platform.settings.get('documentTheme', 'follow' as const),
    getAiPanelPrefs: async () =>
      context.platform.settings.get('aiPanelPrefs', {
        ...DEFAULT_AI_PANEL_PREFS,
        openInNewDocs: false,
      }),
    async fetchImage(url: string) {
      const { bytes, mime } = await readImageBytes(url)
      return { base64: toBase64(bytes), mime }
    },
    async pickImageData() {
      const [file] = await context.platform.files.open({
        accept: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'],
        record: false,
      })
      return file ? { base64: toBase64(file.bytes), mime: file.mimeType, name: file.name } : null
    },
    async saveImageAs(src: string) {
      const source = exportSource()
      const isCurrent = () => !lifetime.signal.aborted && exportSource() === source
      if (!isCurrent()) return { ok: false }
      try {
        const { bytes, mime } = await readImageBytes(src, lifetime.signal)
        if (!isCurrent()) return { ok: false }
        const extension = mime
          .split('/')[1]
          .split('+', 1)[0]
          .replace(/^jpeg$/, 'jpg')
        const file: OfficeFile = {
          id: crypto.randomUUID(),
          name: `Image.${extension}`,
          mimeType: mime,
          bytes,
          lastModified: Date.now(),
        }
        if (!(await context.exportFile(file))) return { ok: false }
        return isCurrent() ? { ok: true, path: file.name } : { ok: false }
      } catch (error) {
        if (!isCurrent() || isPlatformCancellation(error)) return { ok: false }
        throw error
      }
    },
    dispose() {
      if (lifetime.signal.aborted) return
      lifetime.abort()
      window.removeEventListener('gladoffice-theme-changed', themeChanged)
    },
  }
}

function applyTheme(theme: unknown) {
  if (theme !== 'light' && theme !== 'dark' && theme !== 'system') return
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
}

/** The UI and page themes; the shell's language reaches the editor through `onLanguageChanged`. */
export async function applyBrowserPreferences(api: ReturnType<typeof commonApi>) {
  const [theme, docTheme] = await Promise.all([api.getTheme(), api.getDocumentTheme()])
  applyTheme(theme)
  if (docTheme === 'follow') delete document.documentElement.dataset.docTheme
  else document.documentElement.dataset.docTheme = docTheme
}

/** The picture as a bitmap for other programs, and as HTML for a paste in Docs; false: refused. */
export async function copyImageToClipboard(src: string, html: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
      throw new Error('Image clipboard unavailable')
    const { bytes, mime } = await readImageBytes(src)
    const blob = await clipboardPng(new Blob([exactBuffer(bytes)], { type: mime }))
    const markup = new Blob([html], { type: 'text/html' })
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob, 'text/html': markup })])
    return true
  } catch {
    return false
  }
}
