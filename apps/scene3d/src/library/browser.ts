// SPDX-License-Identifier: Apache-2.0
/**
 * The model library browser (docs/spec/scene3d.md, Model library): the editor loads this
 * module on first use (`Model library…`) and mounts the browser over itself. The chosen
 * model is added at the view's centre on the ground as one undo step. CC0 needs no credit:
 * the browser shows each model's source and nothing is written into the user's file.
 */
import { mount, unmount } from 'svelte'
import { isLang, normalizeLang, type Lang } from '@gladoffice/i18n'
import { loadCatalogue, type ModelCatalogue, type ModelEntry } from '@gladoffice/model-library'
import type { Fetcher } from './files'
import LibraryBrowser from './LibraryBrowser.svelte'
import { addLibraryModel, type LibraryDocLike, type Point } from './place'
import type { LibraryStrings } from './strings.en'

export { addLibraryModel, glbFloor, type LibraryDocLike, type Point } from './place'
export { libraryStrings, type LibraryStrings } from './strings.en'

export interface LibraryBrowserOptions {
  /** the element the browser covers (positioned: the browser is `position: absolute`) */
  target: HTMLElement
  strings: LibraryStrings
  /**
   * the interface language (numbers, model names and tags); read again when it changes
   * (a getter over reactive state follows a live switch, with `strings`)
   */
  lang: string
  /** the chosen model and its GLB; the browser closes once this returns or resolves */
  onPick: (entry: ModelEntry, bytes: Uint8Array) => void | Promise<void>
  onClose: () => void
  /** the catalogue in a language (tests pass their own); `loadCatalogue` by default */
  load?: (lang: string) => Promise<ModelCatalogue>
  /** the GLB and probe requests (tests pass their own); `fetch` by default */
  fetcher?: Fetcher
}

export function openLibraryBrowser(options: LibraryBrowserOptions): { close: () => void } {
  let open = true
  const close = () => {
    if (!open) return
    open = false
    void unmount(component)
    options.onClose()
  }
  const component = mount(LibraryBrowser, {
    target: options.target,
    props: {
      // getters, so a live language switch reaches the open browser
      get strings() {
        return options.strings
      },
      get lang(): Lang {
        return isLang(options.lang) ? options.lang : normalizeLang(options.lang)
      },
      load: options.load ?? loadCatalogue,
      ...(options.fetcher ? { fetcher: options.fetcher } : {}),
      onPick: options.onPick,
      onClose: close,
    },
  })
  return { close }
}

export interface OpenLibraryOptions {
  /** the element the browser covers; the editor's own (`.s3-editor`) by default */
  target?: HTMLElement
  /** where on the ground the model lands: the view's centre; the origin by default */
  at?: () => Point
}

/** what Model library… needs of the editor's `SceneController` */
export interface LibraryHost {
  readonly doc: LibraryDocLike
  readonly view: { readonly canvas: HTMLCanvasElement; focus(): void } | null
  /** the editor's dictionary, which holds the browser's keys */
  readonly strings: LibraryStrings
  readonly lang: string
  /** every queued edit has run */
  idle(): Promise<void>
  mintId(): string
  t(key: 'opAdd'): string
  select(ids: string[]): void
}

let opened: { close: () => void } | null = null

/**
 * Model library… in the editor: the browser over the editor; the chosen model is added on
 * the ground at `at()` as one undo step, named after the entry, and selected.
 */
export function openLibrary(controller: LibraryHost, options: OpenLibraryOptions = {}): void {
  const target =
    options.target ??
    (controller.view?.canvas.closest<HTMLElement>('.s3-editor') ||
      document.querySelector<HTMLElement>('.s3-editor'))
  if (!target || opened) return
  opened = openLibraryBrowser({
    target,
    // the editor's state: a live language switch reloads the names
    get strings() {
      return controller.strings
    },
    get lang() {
      return controller.lang
    },
    onPick: async (entry, bytes) => {
      await controller.idle()
      const id = await addLibraryModel(controller.doc, entry, bytes, options.at?.() ?? [0, 0, 0], {
        id: controller.mintId(),
        label: controller.t('opAdd'),
      })
      controller.select([id])
    },
    onClose: () => {
      opened = null
      controller.view?.focus()
    },
  })
}
