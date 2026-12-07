// SPDX-License-Identifier: Apache-2.0
// The design services of the Design and Slides editors and the template gallery
// (docs/spec/editors.md, Changing design items; Design panel; Style picker): stylepick's
// engine and its picker data load on first use, never with the editor or the gallery, as
// the template library loads with the editor and not the shell.
import type { DesignEngine, DesignService } from '@gladoffice/artboard/style-service'
import type {
  StyleBrowse,
  StylePickerService,
  StylePreviewService,
  StyleSearchDoc,
} from '@gladoffice/artboard/style-picker'
import { isLang } from '@gladoffice/i18n'
import { styleSitePagePath } from './site-links'
import { fetchData } from './stylepick-data'
import { loadEngine, loadPicker, loadPrompts } from './stylepick-entries'

/** `load` once; a failed load is tried again on the next call */
function retrying<T>(load: () => Promise<T>): () => Promise<T> {
  let loaded: Promise<T> | undefined
  return () =>
    (loaded ??= load().catch((error: unknown) => {
      loaded = undefined
      throw error
    }))
}

/** A design service around an engine module loaded on first use; a failed load is tried again. */
export function lazyDesignService(load: () => Promise<DesignEngine>): DesignService {
  const get = retrying(load)
  return {
    apply: async (doc, items, options) => (await get()).applyItems(doc, items, options),
    scheme: async (doc) => {
      const engine = await get()
      if (!engine.scheme) throw new Error('the design engine has no colour schemes')
      return engine.scheme(doc)
    },
    importDesignMd: async (doc, markdown, options) => {
      const engine = await get()
      if (!engine.importDesignMd) throw new Error('the design engine cannot import a DESIGN.md')
      return engine.importDesignMd(doc, markdown, options)
    },
    startBlank: async (doc, style) => {
      const engine = await get()
      if (!engine.styleBlank) throw new Error('the design engine has no whole styles')
      return engine.styleBlank(doc, style)
    },
    // a style's never list (stylepick.md 4.5): none when the engine has no lists
    styleRules: async (style) => (await get()).styleRules?.(style),
  }
}

/** The picker module: a locale's browse data and its search data (stylepick.md §7.1). */
export interface PickerModule {
  browse(locale: string): Promise<StyleBrowse>
  /** style id → name, the small names file (shell.md, Preview facts) */
  styleNames(locale: string): Promise<Record<string, string>>
  searchDocs(locale: string): Promise<StyleSearchDoc[]>
}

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
 * once, its style names once, its search chunk once and only when a search starts.
 */
export function lazyPickerService(
  load: () => Promise<PickerModule>,
  extras: Pick<StylePickerService, 'pictureUrl' | 'previews' | 'prompt' | 'stylePage'>,
): StylePickerService {
  const module = once(() => load())
  return {
    browse: once(async (locale) => (await module('')).browse(locale)),
    styleNames: once(async (locale) => (await module('')).styleNames(locale)),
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

/** stylepick's engine over its data, loaded on first use */
async function engine() {
  const [{ createEngine, fetchData }, data] = await Promise.all([loadEngine(), stylepickDataUrl()])
  return createEngine(fetchData(data))
}

/** The service for a Design or Slides editor: stylepick's engine, loaded on the first change. */
export function designService(): DesignService {
  return lazyDesignService(engine)
}

/**
 * Live previews: a worker running the engine (style-preview.worker.ts), made on first use.
 * The page loads the engine first (the Design panel needs it anyway) and tells the worker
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
 * The picker service for the Design panel and the gallery's Style filter: the picker adapter
 * and its data, loaded on first use. Pictures are the template library's
 * (`[img<N>-]<style>--still|scene|person.webp`, IMAGES.md, Style pictures).
 */
export async function stylePickerService(): Promise<StylePickerService> {
  const { pictureUrl } = await import('@gladoffice/templates/pictures')
  const load = async () => {
    const [{ createPicker }, data] = await Promise.all([loadPicker(), stylepickDataUrl()])
    return createPicker(fetchData(data))
  }
  const prompts = retrying(async () => {
    const [{ createPrompts }, data] = await Promise.all([loadPrompts(), stylepickDataUrl()])
    return createPrompts(fetchData(data))
  })
  return lazyPickerService(load, {
    prompt: async (style, options) => (await prompts())(style, options),
    pictureUrl: (name, options) => pictureUrl(`${name}.webp`, options),
    previews: lazyPreviews,
    // the style site is on the app's own origin (styles-site.md; editors/design-styles.md, Style card)
    stylePage: (style, locale) =>
      new URL(styleSitePagePath(style, isLang(locale) ? locale : 'en'), document.baseURI).href,
  })
}
