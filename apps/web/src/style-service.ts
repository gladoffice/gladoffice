// SPDX-License-Identifier: Apache-2.0
// The visual-style services of the Design and Slides editors and the template gallery
// (docs/spec/editors.md, Applying a style; Style panel and picker): stylepick's engine and
// its picker data load on first use, never with the editor or the gallery, as the
// template library loads with the editor and not the shell.
import type { StyleEngine, StyleRecord, StyleService } from '@gladoffice/artboard/style-service'
import type {
  StyleBrowse,
  StylePickerService,
  StylePreviewService,
  StyleSearchDoc,
} from '@gladoffice/artboard/style-picker'
import { loadEngine, loadPicker } from './stylepick-entries'

/** A style service around an engine module loaded on first use; a failed load is tried again. */
export function lazyStyleService<S extends StyleRecord>(
  load: () => Promise<StyleEngine<S>>,
): StyleService {
  let engine: Promise<StyleEngine<S>> | undefined
  const get = () =>
    (engine ??= load().catch((error: unknown) => {
      engine = undefined
      throw error
    }))
  return {
    resolve: async (id, items) => (await get()).resolveStyle(id, items),
    // the style came from `resolve`: it is the engine's own
    apply: async (doc, style, options) => (await get()).applyStyle(doc, style as S, options),
  }
}

/** The picker module: a locale's browse chunk and its search chunk (stylepick.md §7.1). */
export interface PickerModule {
  browse(locale: string): Promise<StyleBrowse>
  searchDocs(locale: string): Promise<StyleSearchDoc[]>
}
export { loadEngine }

/** a value per key, loaded once; a failed load is tried again */
function once<T>(load: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const loaded = new Map<string, Promise<T>>()
  return (key) => {
    let pending = loaded.get(key)
    if (!pending) {
      pending = load(key)
      loaded.set(key, pending)
      pending.catch(() => loaded.delete(key))
    }
    return pending
  }
}

/**
 * The picker service around a module loaded on first use: each locale's browse chunk
 * once, its search chunk once and only when a search starts.
 */
export function lazyPickerService(
  load: () => Promise<PickerModule>,
  extras: Pick<StylePickerService, 'pictureUrl' | 'previews' | 'styles'>,
): StylePickerService {
  const module = once(() => load())
  return {
    browse: once(async (locale) => (await module('')).browse(locale)),
    searchDocs: once(async (locale) => (await module('')).searchDocs(locale)),
    ...extras,
  }
}

/** The service for a Design or Slides editor; none until the engine exists. */
export function styleService(): StyleService | undefined {
  return loadEngine ? lazyStyleService(loadEngine) : undefined
}

/** Live previews: a worker with the engine (style-preview.worker.ts), made on first use. */
async function previewWorker(): Promise<StylePreviewService> {
  const { createStylePreviews } = await import('@gladoffice/artboard/style-previews')
  const worker = new Worker(new URL('./style-preview.worker.ts', import.meta.url), {
    type: 'module',
    name: 'style-previews',
  })
  return createStylePreviews(worker, () => worker.terminate())
}

/** a preview service whose worker starts on its first request */
function lazyPreviews(): StylePreviewService {
  let service: Promise<StylePreviewService> | undefined
  let disposed = false
  const get = () => (service ??= previewWorker())
  return {
    async apply(doc, style, pages, signal) {
      return (await get()).apply(doc, style, pages, signal)
    },
    dispose() {
      if (disposed) return
      disposed = true
      void service?.then((s) => s.dispose())
    },
  }
}

/**
 * The picker service for the Style panel and the gallery's style bar; none until the
 * picker data and the engine exist. Pictures are the template library's
 * (`<style>--still|scene|person.webp`, IMAGES.md, Style pictures).
 */
export async function stylePickerService(
  styles: StyleService | undefined = styleService(),
): Promise<StylePickerService | undefined> {
  if (!loadPicker || !styles) return undefined
  const { pictureUrl } = await import('@gladoffice/templates/pictures')
  return lazyPickerService(loadPicker, {
    pictureUrl: (name, options) => pictureUrl(`${name}.webp`, options),
    previews: lazyPreviews,
    styles,
  })
}
