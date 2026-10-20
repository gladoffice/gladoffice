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
import { fetchData } from './stylepick-data'
import { loadBrief, loadEngine, loadPicker } from './stylepick-entries'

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

/** The picker module: a locale's browse data and its search data (stylepick.md §7.1). */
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
  extras: Pick<StylePickerService, 'pictureUrl' | 'previews' | 'styles' | 'brief'>,
): StylePickerService {
  const module = once(() => load())
  return {
    browse: once(async (locale) => (await module('')).browse(locale)),
    searchDocs: once(async (locale) => (await module('')).searchDocs(locale)),
    ...extras,
  }
}

/**
 * Where stylepick's style data is (stylepick.md 5.8.11): the template files' `stylepick/`
 * folder (the template site, or the build's own `templates/`); dev servers serve it at
 * `templates/stylepick/` (config/stylepick-data.ts).
 */
async function stylepickDataUrl(): Promise<string> {
  if (!import.meta.env.GLADOFFICE_TEMPLATES_URL)
    return new URL('templates/stylepick/', document.baseURI).href
  const { filesBase } = await import('@gladoffice/templates/pictures')
  return new URL('stylepick/', filesBase()).href
}

/** The service for a Design or Slides editor: stylepick's engine, loaded on the first restyle. */
export function styleService(): StyleService {
  return lazyStyleService(async () => {
    const [{ createEngine, fetchData }, data] = await Promise.all([
      loadEngine(),
      stylepickDataUrl(),
    ])
    return createEngine(fetchData(data))
  })
}

/**
 * Live previews: a worker running the engine (style-preview.worker.ts), made on first use.
 * The page loads the engine first (the Style panel needs it anyway) and tells the worker
 * its chunk's URL, so both run the same file and the worker's load is a cache hit.
 */
async function previewWorker(): Promise<StylePreviewService> {
  const [{ createStylePreviews }, { engineUrl }, data] = await Promise.all([
    import('@gladoffice/artboard/style-previews'),
    loadEngine(),
    stylepickDataUrl(),
  ])
  const worker = new Worker(new URL('./style-preview.worker.ts', import.meta.url), {
    type: 'module',
    name: 'style-previews',
  })
  worker.postMessage({ type: 'engine', url: engineUrl, data } satisfies EngineMessage)
  return createStylePreviews(worker, () => worker.terminate())
}

/** the first message the preview worker gets: where the engine and its data are */
export interface EngineMessage {
  type: 'engine'
  url: string
  data: string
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
 * The picker service for the Style panel and the gallery's style bar: the picker adapter
 * and its data, loaded on first use. Pictures are the template library's
 * (`<style>--still|scene|person.webp`, IMAGES.md, Style pictures).
 */
export async function stylePickerService(
  styles: StyleService = styleService(),
): Promise<StylePickerService> {
  const { pictureUrl } = await import('@gladoffice/templates/pictures')
  const load = async () => {
    const [{ createPicker }, data] = await Promise.all([loadPicker(), stylepickDataUrl()])
    return createPicker(fetchData(data))
  }
  // the AI's style brief (agent-editors.md, Visual styles and the AI), loaded on first use
  const briefs = once(async () => {
    const [{ createBriefs }, data] = await Promise.all([loadBrief(), stylepickDataUrl()])
    return createBriefs(fetchData(data))
  })
  return lazyPickerService(load, {
    pictureUrl: (name, options) => pictureUrl(`${name}.webp`, options),
    previews: lazyPreviews,
    styles,
    brief: async (style, lang) => (await briefs(''))(style, lang),
  })
}
