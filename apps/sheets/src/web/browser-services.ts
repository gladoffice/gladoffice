// SPDX-License-Identifier: Apache-2.0
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { createLegacyAiBridge } from '@gladoffice/ai-web'
import { isLang } from '@gladoffice/i18n'
import { onShellLanguageChanged } from '@gladoffice/ui'
import { Buffer } from 'buffer'

export function createBrowserServices(context: EditorContext) {
  const events = new EventTarget()
  const attachments = new Map<string, OfficeFile>()
  const ai = createLegacyAiBridge()
  const subscribe = (name: string, callback: (detail: any) => void) => {
    const handler = (event: Event) => callback((event as CustomEvent).detail)
    events.addEventListener(name, handler)
    return () => events.removeEventListener(name, handler)
  }
  const emit = (name: string, detail?: unknown) =>
    events.dispatchEvent(new CustomEvent(name, { detail }))
  const unsupported = (capability: string) => async () => {
    const message = `${capability} is not available in the browser editor.`
    await context.platform.dialogs.alert(message)
    throw new Error(message)
  }
  const themeChanged = (event: Event) => {
    const theme = (event as CustomEvent<{ theme: 'light' | 'dark' | 'system' }>).detail.theme
    if (theme === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', theme)
    emit('theme', theme)
  }
  window.addEventListener('gladoffice-theme-changed', themeChanged)
  const addFiles = (files: OfficeFile[]) => {
    files.forEach((file) => attachments.set(file.id, file))
    return {
      accepted: files.map((file) => ({
        path: file.id,
        name: file.name,
        ext: file.name.split('.').pop() ?? '',
        sizeBytes: file.bytes.length,
      })),
      rejected: [],
    }
  }
  const defaults = {
    side: 'left',
    fontSize: 'default',
    customFontSize: 14,
    spellcheck: true,
    openInNewDocs: false,
  }
  const api = {
    ...ai,
    getLanguage: async () => (isLang(context.lang) ? context.lang : 'en'),
    onLanguageChanged: onShellLanguageChanged,
    getTheme: () => context.platform.settings.get('theme', 'system'),
    onThemeChanged: (handler: (theme: any) => void) => {
      queueMicrotask(() => handler(document.documentElement.dataset.theme ?? 'system'))
      return subscribe('theme', handler)
    },
    getDocumentTheme: () => context.platform.settings.get('documentTheme', 'follow'),
    onDocumentThemeChanged: (handler: (theme: any) => void) => subscribe('documentTheme', handler),
    getAutoSaveDefault: async () => ({ on: false, updatedAt: 0 }),
    onAutoSaveDefaultChanged: (handler: (value: any) => void) => subscribe('autosave', handler),
    getAiPanelPrefs: () => context.platform.settings.get('aiPanelPrefs', defaults),
    setAiPanelPrefs: async (patch: object) => {
      const value = { ...(await context.platform.settings.get('aiPanelPrefs', defaults)), ...patch }
      await context.platform.settings.set('aiPanelPrefs', value)
      emit('aiPanelPrefs', value)
      return value
    },
    onAiPanelPrefsChanged: (handler: (prefs: any) => void) => subscribe('aiPanelPrefs', handler),
    onChromePressed: (handler: () => void) => subscribe('chrome', handler),
    setAiSettings: unsupported('Editing AI keys here; use the suite AI settings'),
    aiGskStatus: async () => ({ available: false, loggedIn: false }),
    aiGskLogin: unsupported('Hosted account sign-in; configure your own AI provider in Settings'),
    gskStatus: async () => ({ available: false }),
    aiLogRunFailure: async () => {}, // Private local editor: no telemetry upload.
    webSearch: unsupported('Hosted web search'),
    imageSearch: unsupported('Hosted image search'),
    generateImage: unsupported('Hosted image generation'),
    analyzeMedia: unsupported('Hosted media analysis'),
    openExternal: async (url: string) => {
      const parsed = new URL(url)
      if (!['https:', 'http:', 'mailto:'].includes(parsed.protocol))
        throw new Error('Unsafe link protocol')
      window.open(parsed.href, '_blank', 'noopener,noreferrer')
    },
    pickAttachments: async () => addFiles(await context.platform.files.open({ multiple: true })),
    addAttachmentPaths: async (ids: string[]) =>
      addFiles(
        (await Promise.all(ids.map((id) => context.platform.files.get(id)))).filter(
          (file): file is OfficeFile => !!file,
        ),
      ),
    addPastedImage: async (bytes: ArrayBuffer, ext: string) =>
      addFiles([
        await context.platform.files.fromFile(
          new File([bytes], `Pasted image.${ext}`, { type: `image/${ext}` }),
        ),
      ]),
    readAttachment: async (id: string, offset = 0, maxChars = 12000) => {
      const file = attachments.get(id) ?? (await context.platform.files.get(id))
      if (!file) return { ok: false, error: 'Attachment is no longer available.' }
      if (!/\.(txt|md|csv|html?|json|xml|log)$/i.test(file.name))
        return { ok: false, error: 'Only text attachments can be read by this editor.' }
      const text = new TextDecoder().decode(file.bytes)
      return {
        ok: true,
        name: file.name,
        text: text.slice(offset, offset + maxChars),
        totalChars: text.length,
        offset,
      }
    },
    readAttachmentImage: async (id: string) => {
      const file = attachments.get(id) ?? (await context.platform.files.get(id))
      return file && file.mimeType.startsWith('image/')
        ? { ok: true, base64: Buffer.from(file.bytes).toString('base64'), mime: file.mimeType }
        : { ok: false, error: 'Image attachment is unavailable.' }
    },
    getPathForFile: (_file: File): string => {
      throw new Error('Desktop file paths do not exist in the browser. Use Open file.')
    },
  }
  return {
    api,
    emit,
    subscribe,
    unsupported,
    dispose: () => {
      ai.dispose()
      window.removeEventListener('gladoffice-theme-changed', themeChanged)
    },
  }
}
