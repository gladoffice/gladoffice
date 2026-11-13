// SPDX-License-Identifier: Apache-2.0
/**
 * The sample scene list (docs/spec/scene3d.md, New from template): a new 3D tab opened with
 * the template `scenes` loads this module and shows the list over its container before the
 * editor mounts. The chosen scene's GLB is fetched from our own host, as a library model's
 * is; closing the list leaves an empty scene.
 */
import { mount, unmount } from 'svelte'
import { isLang, normalizeLang } from '@gladoffice/i18n'
import type { SceneEntry } from '@gladoffice/model-library/scenes'
import type { Strings } from '../i18n'
import type { Fetcher } from './files'
import ScenesBrowser from './ScenesBrowser.svelte'

export interface PickSceneOptions {
  /** the element the list covers */
  target: HTMLElement
  strings: Strings
  lang: string
  /** the GLB and probe requests (tests pass their own); `fetch` by default */
  fetcher?: Fetcher
}

/** The chosen scene and its GLB, or null when the list was closed. */
export function pickScene(
  options: PickSceneOptions,
): Promise<{ entry: SceneEntry; bytes: Uint8Array } | null> {
  // the list's own positioned box, so its backdrop covers just the editor's place
  const host = options.target.appendChild(document.createElement('div'))
  host.style.position = 'relative'
  host.style.height = '100%'
  return new Promise((resolve) => {
    let picked: { entry: SceneEntry; bytes: Uint8Array } | null = null
    const component = mount(ScenesBrowser, {
      target: host,
      props: {
        strings: options.strings,
        lang: isLang(options.lang) ? options.lang : normalizeLang(options.lang),
        ...(options.fetcher ? { fetcher: options.fetcher } : {}),
        onPick: (entry: SceneEntry, bytes: Uint8Array) => {
          picked = { entry, bytes }
        },
        onClose: () => {
          void unmount(component)
          host.remove()
          resolve(picked)
        },
      },
    })
  })
}
