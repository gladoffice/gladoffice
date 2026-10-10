// SPDX-License-Identifier: Apache-2.0
/** Browser-only adapters shared by the document, Markdown and HTML renderers. */
import { isPlatformCancellation, type EditorContext, type OfficeFile } from '@gladoffice/platform'
import { createLegacyAiBridge } from '@gladoffice/ai-web'
import { htmlDir, htmlLang, isLang } from '@gladoffice/i18n'
type BrowserTheme = 'light' | 'dark' | 'system'
import { DEFAULT_AI_PANEL_PREFS, onShellLanguageChanged } from '@gladoffice/ui'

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
    clear() {
      listeners.clear()
    },
  }
}

export function unsupported(feature: string): never {
  throw new Error(`${feature} is not available in the browser edition.`)
}
export const failure = (feature: string) => ({
  ok: false as const,
  error: `${feature} is not available in the browser edition.`,
})
export const noEvent = () => () => {}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}
export function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
}
export function exactBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer
}

const MAX_IMAGE_BYTES = 50 * 1024 * 1024
function imageMime(type: string) {
  const mime = type.split(';', 1)[0].trim().toLowerCase()
  if (!/^image\/[a-z0-9][a-z0-9.+_-]*$/.test(mime))
    throw new Error('The URL did not return an image')
  return mime
}
function checkImageSize(size: number) {
  if (size > MAX_IMAGE_BYTES) throw new Error('Image exceeds the 50 MB limit')
}

/** Percent escapes represent bytes, including binary values that are not valid UTF-8. */
function percentBytes(value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value)
  let length = 0
  for (let i = 0; i < bytes.length; i++) {
    const hex = String.fromCharCode(bytes[i + 1], bytes[i + 2])
    if (bytes[i] === 37 && /^[\da-f]{2}$/i.test(hex)) {
      bytes[length++] = Number.parseInt(hex, 16)
      i += 2
    } else bytes[length++] = bytes[i]
  }
  return bytes.subarray(0, length)
}

/** Embedded images need no connection; other image reads stay on our own origin. */
export async function readImageBytes(
  src: string,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mime: string }> {
  const url = new URL(src, location.href)
  if (url.protocol === 'data:') {
    const data = url.href.slice(5).split('#', 1)[0]
    const comma = data.indexOf(',')
    if (comma < 0) throw new Error('Invalid image data URL')
    const header = data.slice(0, comma)
    const mime = imageMime(header)
    const payload = data.slice(comma + 1)
    const bytes = /;base64$/i.test(header)
      ? fromBase64(decodeURIComponent(payload))
      : percentBytes(payload)
    checkImageSize(bytes.length)
    return { bytes, mime }
  }
  if (!['https:', 'http:', 'blob:'].includes(url.protocol))
    throw new Error('Unsupported image URL scheme')
  if (url.origin !== location.origin) throw new Error('Only same-origin image URLs are allowed')
  const response = await fetch(url.href, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    mode: 'same-origin',
    redirect: 'error',
    ...(signal ? { signal } : {}),
  })
  if (!response.ok) throw new Error(`Image download failed (${response.status})`)
  const blob = await response.blob()
  const mime = imageMime(blob.type)
  checkImageSize(blob.size)
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime }
}

/** Frame boundaries retain the byte-buffer type without sharing its constructor. */
export function isByteBuffer(value: unknown): value is Uint8Array {
  return (
    ArrayBuffer.isView(value) && Object.prototype.toString.call(value) === '[object Uint8Array]'
  )
}

export function createSession(
  context: EditorContext,
  extension: string,
  mimeType: string,
  options: { listenForSaves?: boolean } = {},
) {
  const initialId = context.file?.id ?? crypto.randomUUID()
  const contentType = context.file?.mimeType || mimeType
  let name = context.file?.name ?? `Untitled.${extension}`
  let current: OfficeFile | undefined = context.file
    ? { ...context.file, bytes: context.file.bytes.slice() }
    : undefined
  const urls = new Set<string>()
  const adoptSaved = (file: OfficeFile) => {
    current = { ...file, bytes: file.bytes.slice() }
    name = file.name
  }
  const saved = (event: Event) => {
    const file = (event as CustomEvent<{ file?: OfficeFile }>).detail?.file
    if (!file || file.id !== (current?.id ?? initialId) || !isByteBuffer(file.bytes)) return
    adoptSaved(file)
  }
  if (options.listenForSaves !== false) window.addEventListener('gladoffice-save-complete', saved)

  const makeFile = (bytes: Uint8Array, nextName = name): OfficeFile => {
    name = nextName
    // Keep metadata and the original exact bytes when serializing a clean input.
    if (
      current &&
      nextName === current.name &&
      bytes.length === current.bytes.length &&
      bytes.every((v, i) => v === current!.bytes[i])
    ) {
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
    objectUrl(bytes: Uint8Array, type = contentType) {
      const url = URL.createObjectURL(new Blob([exactBuffer(bytes)], { type }))
      urls.add(url)
      return url
    },
    async persist(bytes: Uint8Array, saveAs = false, nextName = name) {
      const file = await context.platform.files.save(makeFile(bytes, nextName), { saveAs })
      current = file
      name = file.name
      context.onTitle(file.name)
      return file
    },
    async recover(bytes: Uint8Array) {
      await context.platform.autosave.put(makeFile(bytes))
    },
    dispose() {
      window.removeEventListener('gladoffice-save-complete', saved)
      for (const url of urls) URL.revokeObjectURL(url)
      urls.clear()
    },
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
  const prefs = signal<[typeof DEFAULT_AI_PANEL_PREFS]>()
  const ai = createLegacyAiBridge()
  const themes = signal<[BrowserTheme]>()
  const currentTheme = (): BrowserTheme => {
    const theme = document.documentElement.dataset.theme
    return theme === 'light' || theme === 'dark' ? theme : 'system'
  }
  const themeChanged = (event: Event) => {
    const theme = (event as CustomEvent<{ theme?: unknown }>).detail?.theme
    if (theme !== 'light' && theme !== 'dark' && theme !== 'system') return
    if (theme === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
    themes.emit(theme)
  }
  window.addEventListener('gladoffice-theme-changed', themeChanged)
  return {
    ...ai,
    getLanguage: async () => (isLang(context.lang) ? context.lang : 'en'),
    onLanguageChanged: onShellLanguageChanged,
    getTheme: async () => context.platform.settings.get<BrowserTheme>('theme', 'system'),
    onThemeChanged(handler: (theme: BrowserTheme) => void) {
      let subscribed = true
      const off = themes.subscribe(handler)
      queueMicrotask(() => {
        if (subscribed) handler(currentTheme())
      })
      return () => {
        subscribed = false
        off()
      }
    },
    getDocumentTheme: async () => context.platform.settings.get('documentTheme', 'follow' as const),
    onDocumentThemeChanged: noEvent,
    // The outer shell owns recovery autosaves, including tabs in the background.
    getAutoSaveDefault: async () => ({ on: false, updatedAt: 1 }),
    onAutoSaveDefaultChanged: noEvent,
    getAiPanelPrefs: async () =>
      context.platform.settings.get('aiPanelPrefs', {
        ...DEFAULT_AI_PANEL_PREFS,
        openInNewDocs: false,
      }),
    async setAiPanelPrefs(patch: Partial<typeof DEFAULT_AI_PANEL_PREFS>) {
      const next = { ...(await this.getAiPanelPrefs()), ...patch }
      await context.platform.settings.set('aiPanelPrefs', next)
      prefs.emit(next)
      return next
    },
    onAiPanelPrefsChanged: prefs.subscribe,
    onChromePressed: noEvent,
    consumeHeadlessExport: async () => null,
    headlessExportDone: () => unsupported('Command-line headless export'),
    aiGskStatus: async () => ({ loggedIn: false }),
    aiGskLogin: async () =>
      unsupported('Cloud-account login; use your own provider key in Settings'),
    aiGenerateImage: async () => ({
      error: 'Cloud image generation is unavailable. Insert an image file instead.',
    }),
    analyzeMedia: async () => ({ error: 'Native media analysis is unavailable in this editor.' }),
    webSearch: async () => ({
      results: [],
      method: 'error',
      error: 'Web search requires a browser-compatible search provider.',
    }),
    imageSearch: async () => ({
      images: [],
      method: 'error',
      error: 'Image search requires a browser-compatible search provider.',
    }),
    async fetchImage(url: string) {
      const { bytes, mime } = await readImageBytes(url)
      return { base64: toBase64(bytes), mime }
    },
    async pickImageData() {
      const [file] = await context.platform.files.open({
        accept: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'],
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
        if (context.exportFile) {
          if (!(await context.exportFile(file))) return { ok: false }
        } else await context.platform.files.export(file)
        return isCurrent() ? { ok: true, path: file.name } : { ok: false }
      } catch (error) {
        if (!isCurrent() || isPlatformCancellation(error)) return { ok: false }
        throw error
      }
    },
    onViewImage: noEvent,
    // Files dropped from the browser have no OS path. Insertion uses File bytes.
    getPathForFile: () => '',
    addAttachmentPaths: async () => ({
      accepted: [],
      rejected: ['Local file paths are unavailable. Select browser files instead.'],
    }),
    pickAttachments: async () => unsupported('Legacy filesystem chat attachments'),
    addPastedImage: async () => unsupported('Legacy filesystem chat attachments'),
    readAttachment: async () => failure('Legacy filesystem chat attachments'),
    readAttachmentImage: async () => failure('Legacy filesystem chat attachments'),
    setAiSettings: async () =>
      unsupported('Legacy AI settings; configure BYOK in the suite Settings'),
    dispose() {
      if (lifetime.signal.aborted) return
      lifetime.abort()
      window.removeEventListener('gladoffice-theme-changed', themeChanged)
      themes.clear()
      prefs.clear()
      ai.dispose()
    },
  }
}

export async function applyBrowserPreferences(api: ReturnType<typeof commonApi>) {
  const [lang, theme, docTheme] = await Promise.all([
    api.getLanguage(),
    api.getTheme(),
    api.getDocumentTheme(),
  ])
  document.documentElement.lang = htmlLang(lang)
  document.documentElement.dir = htmlDir(lang)
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
  if (docTheme === 'follow') delete document.documentElement.dataset.docTheme
  else document.documentElement.dataset.docTheme = docTheme
  return lang
}
