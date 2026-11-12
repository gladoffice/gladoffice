// SPDX-License-Identifier: Apache-2.0
/**
 * The model library for other editors (docs/spec/scene3d-embed.md, From the model library):
 * the 3D editor's library browser over the host page, resolving with the model picked.
 * Works without a mounted 3D editor: it loads its own strings for `lang`. Hosts import
 * `@gladoffice/scene3d/library` on use, so none of it is in their first open.
 */
import { stringsFor, uiLang } from '../i18n'
import { openLibraryBrowser, type LibraryBrowserOptions } from './browser'
import type { LibraryStrings } from './strings.en'

export interface PickModelOptions {
  /**
   * the element the browser goes in (it covers the window); `document.body` by default. Put
   * it inside the host editor's root so the browser takes its theme.
   */
  target?: HTMLElement
  /** the interface language */
  lang: string
  /** the browser's strings; the 3D editor's own for `lang` by default */
  strings?: LibraryStrings
  /** the browser's accent, a CSS colour (the host's kind accent); the host's `--accent` by default */
  accent?: string
  /** tests pass their own catalogue and fetch */
  load?: LibraryBrowserOptions['load']
  fetcher?: LibraryBrowserOptions['fetcher']
}

/** The model the user picked in the library, as `<name>.glb` and its bytes; null when closed. */
export async function pickModel(
  options: PickModelOptions,
): Promise<{ name: string; bytes: Uint8Array } | null> {
  const strings = options.strings ?? (await stringsFor(uiLang(options.lang)))
  const host = document.createElement('div')
  host.setAttribute('data-model-library-host', '')
  host.style.cssText = 'position:fixed;inset:0;z-index:1000'
  if (options.accent) host.style.setProperty('--accent', options.accent)
  ;(options.target ?? document.body).append(host)
  return new Promise((resolve) => {
    openLibraryBrowser({
      target: host,
      strings,
      lang: options.lang,
      ...(options.load ? { load: options.load } : {}),
      ...(options.fetcher ? { fetcher: options.fetcher } : {}),
      onPick: (entry, bytes) => {
        const stem = entry.name.replace(/[/\\?%*:|"<>]/g, '').trim() || entry.id
        resolve({ name: `${stem}.glb`, bytes })
      },
      onClose: () => {
        host.remove()
        resolve(null)
      },
    })
  })
}
