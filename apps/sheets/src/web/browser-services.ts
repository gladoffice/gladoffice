// SPDX-License-Identifier: Apache-2.0
import type { EditorContext } from '@gladoffice/platform'
import { onLanguageReady } from '../chrome/i18n'
import { toBase64 } from '@gladoffice/platform/base64'

export function createBrowserServices(context: EditorContext) {
  const events = new EventTarget()
  const subscribe = <T>(name: string, callback: (detail: T) => void) => {
    const handler = (event: Event) => callback((event as CustomEvent<T>).detail)
    events.addEventListener(name, handler)
    return () => events.removeEventListener(name, handler)
  }
  const emit = (name: string, detail?: unknown) =>
    events.dispatchEvent(new CustomEvent(name, { detail }))
  const themeChanged = (event: Event) => {
    const theme = (event as CustomEvent<{ theme: 'light' | 'dark' | 'system' }>).detail.theme
    if (theme === 'system') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', theme)
    emit('theme', theme)
  }
  window.addEventListener('gladoffice-theme-changed', themeChanged)
  const defaults = {
    side: 'left',
    fontSize: 'default',
    customFontSize: 14,
    spellcheck: true,
    openInNewDocs: false,
  }
  const api = {
    // a switch reaches the controller once its dictionaries have loaded
    onLanguageChanged: onLanguageReady,
    onThemeChanged: (handler: (theme: 'light' | 'dark' | 'system') => void) => {
      queueMicrotask(() =>
        handler(
          (document.documentElement.dataset.theme as 'light' | 'dark' | undefined) ?? 'system',
        ),
      )
      return subscribe('theme', handler)
    },
    getAiPanelPrefs: () => context.platform.settings.get('aiPanelPrefs', defaults),
    openExternal: async (url: string) => {
      const parsed = new URL(url)
      if (!['https:', 'http:', 'mailto:'].includes(parsed.protocol))
        throw new Error('Unsafe link protocol')
      window.open(parsed.href, '_blank', 'noopener,noreferrer')
    },
  }
  /** A picture the AI names by file id, as base64 for the add_image path. */
  const readImage = async (id: string) => {
    const file = await context.platform.files.get(id)
    if (!file || !/^image\/(png|jpeg|gif)$/.test(file.mimeType)) return null
    const { stripPictureMetadata } = await import('@gladoffice/ooxml-repair/picture')
    return {
      mediaType: file.mimeType as 'image/png' | 'image/jpeg' | 'image/gif',
      base64: toBase64(stripPictureMetadata(file.bytes)),
    }
  }
  return {
    api,
    emit,
    subscribe,
    readImage,
    dispose: () => {
      window.removeEventListener('gladoffice-theme-changed', themeChanged)
    },
  }
}
