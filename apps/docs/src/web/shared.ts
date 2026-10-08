// SPDX-License-Identifier: Apache-2.0
/** Browser-only adapters shared by the document, Markdown and HTML renderers. */
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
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

export function createSession(context: EditorContext, extension: string, mimeType: string) {
  const id = context.file?.id ?? crypto.randomUUID()
  const contentType = context.file?.mimeType || mimeType
  let name = context.file?.name ?? `Untitled.${extension}`
  let current: OfficeFile | undefined = context.file
    ? { ...context.file, bytes: context.file.bytes.slice() }
    : undefined
  const urls = new Set<string>()
  const saved = (event: Event) => {
    const file = (event as CustomEvent<{ file?: OfficeFile }>).detail?.file
    if (!file || file.id !== id || !(file.bytes instanceof Uint8Array)) return
    current = { ...file, bytes: file.bytes.slice() }
    name = file.name
  }
  window.addEventListener('gladoffice-save-complete', saved)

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
    return { id, name, bytes: bytes.slice(), mimeType: contentType, lastModified: Date.now() }
  }
  return {
    id,
    get name() {
      return name
    },
    get file() {
      return current
    },
    get path() {
      return `${id}/${name}`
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
export function commonApi(context: EditorContext) {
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
      const parsed = new URL(url, location.href)
      if (!['https:', 'http:', 'data:', 'blob:'].includes(parsed.protocol))
        throw new Error('Unsupported image URL scheme')
      const response = await fetch(parsed.href, {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (!response.ok)
        throw new Error(
          `Image download failed (${response.status}); the image host must allow CORS.`,
        )
      const blob = await response.blob()
      if (!blob.type.startsWith('image/')) throw new Error('The URL did not return an image')
      if (blob.size > 50 * 1024 * 1024) throw new Error('Image exceeds the 50 MB limit')
      return { base64: toBase64(new Uint8Array(await blob.arrayBuffer())), mime: blob.type }
    },
    async pickImageData() {
      const [file] = await context.platform.files.open({
        accept: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'],
      })
      return file ? { base64: toBase64(file.bytes), mime: file.mimeType, name: file.name } : null
    },
    async saveImageAs(src: string) {
      const result = await this.fetchImage(src)
      const extension = result.mime.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'
      const file = await context.platform.files.save(
        {
          id: crypto.randomUUID(),
          name: `Image.${extension}`,
          mimeType: result.mime,
          bytes: fromBase64(result.base64),
          lastModified: Date.now(),
        },
        { saveAs: true },
      )
      return { ok: true, path: file.name }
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
