// SPDX-License-Identifier: Apache-2.0
import { isLang, type Lang } from '@gladoffice/i18n'

/** The island runtime announces the shell's live language switches as a window event. */
export function onShellLanguageChanged(handler: (lang: Lang) => void): () => void {
  const listener = (event: Event) => {
    const lang = (event as CustomEvent<{ lang?: unknown }>).detail?.lang
    if (isLang(lang)) handler(lang)
  }
  window.addEventListener('gladoffice-lang-changed', listener)
  return () => window.removeEventListener('gladoffice-lang-changed', listener)
}
