// SPDX-License-Identifier: Apache-2.0
// Applying a visual style (docs/spec/editors.md, Applying a style): the engine rewrites
// the document, then the editor loads the fonts, fits the changed text again from its
// nominal sizes and makes the changed icons again, all before anything is committed, so
// the store installs the result as one undo step.
import { produce } from 'immer'
import type { IconGeometry } from '../icons/library'
import { refitText, type LineMeasurer } from '../keep/fit'
import type {
  ArtboardDocument,
  CanvasElement,
  IconLibrary,
  IconWeight,
  MasterPage,
  Page,
  TextElement,
} from '../types'
import { refreshGenerated } from '../utils/generated'
import type { StyleApplied, StyleApplyOptions, StyleItems, StyleService } from './service'
import type { PictureFollow } from './pictures'

/** What a restyle needs from the browser; tests replace it. */
export interface RestyleDeps {
  /** load the faces these texts draw with (default: keep/measure.ts `loadTextFonts`) */
  loadFonts?: (texts: TextElement[]) => Promise<void>
  /** a line measurer, or undefined where there is no canvas (default: Pretext) */
  measurer?: () => Promise<LineMeasurer | undefined>
  /** an icon's geometry (default: icons/library.ts `iconMarkup`) */
  loadIcon?: (
    library: IconLibrary,
    name: string,
    weight?: IconWeight,
  ) => Promise<IconGeometry | null>
  /** a library picture copied into the document: its data URL (default: fetched) */
  inlinePicture?: (url: string) => Promise<string>
}

export interface RestyleRequest extends StyleApplyOptions {
  id: string
  items?: StyleItems
  /**
   * the template's pictures follow the style (docs/spec/editors.md, Pictures for a style);
   * only for the whole document
   */
  pictures?: PictureFollow
}

/** every element of the document, pages then masters, groups depth-first */
function eachElement(doc: ArtboardDocument, fn: (el: CanvasElement) => void) {
  const walk = (els: CanvasElement[]) => {
    for (const el of els) {
      fn(el)
      if (el.type === 'group') walk(el.children)
    }
  }
  for (const page of doc.pages) walk(page.elements)
  for (const master of doc.masters ?? []) walk(master.page.elements)
}

const defaultFonts = async (texts: TextElement[]) =>
  (await import('../keep/measure')).loadTextFonts([{ elements: texts }])
const defaultMeasurer = async () =>
  (await import('../keep/measure')).pretextMeasurer().catch(() => undefined)

/**
 * The browser's part of a restyle: the `refit` texts' fonts load, then those texts are
 * fitted again from their nominal sizes (without a measurer only their cached scale is
 * cleared, and the canvas fits them); the `reicon` icons get their geometry and picture
 * again. The input is never changed.
 */
export async function finishRestyle(
  applied: StyleApplied,
  deps: RestyleDeps = {},
): Promise<StyleApplied> {
  const { refit, reicon } = applied
  let doc = applied.doc
  if (refit.length) {
    const ids = new Set(refit)
    const texts: TextElement[] = []
    eachElement(doc, (el) => {
      if (el.type === 'text' && ids.has(el.id)) texts.push(el)
    })
    await (deps.loadFonts ?? defaultFonts)(texts)
    const measurer = await (deps.measurer ?? defaultMeasurer)()
    doc = produce(doc, (d) => {
      eachElement(d as ArtboardDocument, (el) => {
        if (el.type !== 'text' || !ids.has(el.id)) return
        if (measurer) refitText(el, measurer)
        else {
          delete el.fontScale
          delete el.lnSpcReduction
        }
      })
    })
  }
  if (reicon.length) {
    const { iconMarkup, regenerateIcons } = await import('../icons/library')
    doc = await regenerateIcons(doc, reicon, deps.loadIcon ?? iconMarkup)
    // the picture embeds the colour: an icon whose geometry was not found still takes it
    const ids = new Set(reicon)
    doc = produce(doc, (d) => {
      eachElement(d as ArtboardDocument, (el) => {
        if (el.type === 'image' && el.generated && ids.has(el.id)) refreshGenerated(el)
      })
    })
  }
  return { doc, refit, reicon }
}

/**
 * The document in a style, ready to commit: resolved and applied by the engine, then
 * finished. With `pages` the document keeps its own record and deck theme (the engine
 * writes them for previews).
 */
export async function restyleDocument(
  doc: ArtboardDocument,
  service: StyleService,
  request: RestyleRequest,
  deps: RestyleDeps = {},
): Promise<StyleApplied> {
  const { id, items, pictures, ...options } = request
  const style = await service.resolve(id, items)
  const applied = await service.apply(doc, style, options)
  const result = await finishRestyle(applied, deps)
  if (options.pages) return { ...result, doc: keepRecord(result.doc, doc) }
  if (!pictures) return result
  // the pictures stay when the library cannot load; the style still applies
  const pictured = await (
    await import('./pictures')
  )
    .followStylePictures(result.doc, id, pictures)
    .catch(() => result.doc)
  return { ...result, doc: pictured }
}

/** `doc` with the style record and deck theme of `from` */
function keepRecord(doc: ArtboardDocument, from: ArtboardDocument): ArtboardDocument {
  const { style: _style, theme: _theme, ...rest } = doc
  return {
    ...rest,
    ...(from.style ? { style: from.style } : {}),
    ...(from.theme ? { theme: from.theme } : {}),
  } as ArtboardDocument
}

/** the ids of an element and everything inside it */
function subtreeIds(el: CanvasElement, out: Set<string>) {
  out.add(el.id)
  if (el.type === 'group') for (const c of el.children) subtreeIds(c, out)
}

/** the element with this id in a list, with the list and its index (groups included) */
function locate(
  list: CanvasElement[],
  id: string,
): { list: CanvasElement[]; index: number } | undefined {
  for (let i = 0; i < list.length; i++) {
    const el = list[i]!
    if (el.id === id) return { list, index: i }
    if (el.type === 'group') {
      const hit = locate(el.children, id)
      if (hit) return hit
    }
  }
  return undefined
}

/**
 * Reset to style (docs/spec/editors.md, Applying a style): the elements with these ids
 * on page `pageIndex` lose `custom` (theirs and their children's) and take the
 * document's current style; nothing else changes. Null when the document has no style
 * or none of the ids is on the page. Locked elements are skipped.
 */
export async function resetToStyleDocument(
  doc: ArtboardDocument,
  pageIndex: number,
  ids: readonly string[],
  service: StyleService,
  deps: RestyleDeps = {},
): Promise<StyleApplied | null> {
  const record = doc.style
  const page = doc.pages[pageIndex]
  if (!record || !page) return null
  const roots = ids.filter((id) => {
    const at = locate(page.elements, id)
    return at && !at.list[at.index]!.locked
  })
  if (!roots.length) return null
  const touched = new Set<string>()
  const cleared = produce(doc, (d) => {
    const elements = (d as ArtboardDocument).pages[pageIndex]!.elements
    // a picture chosen by hand stays so (pictures never change on Reset to style)
    const clear = (el: CanvasElement) => {
      if (el.custom?.includes('picture')) el.custom = ['picture']
      else delete el.custom
      if (el.type === 'group') el.children.forEach(clear)
    }
    for (const id of roots) {
      const at = locate(elements, id)!
      clear(at.list[at.index]!)
      subtreeIds(at.list[at.index]!, touched)
    }
  })
  const style = await service.resolve(record.id, record.items)
  const applied = await service.apply(cleared, style, { pages: [pageIndex] })
  const styled = applied.doc.pages[pageIndex]!
  const merged = produce(cleared, (d) => {
    const elements = (d as ArtboardDocument).pages[pageIndex]!.elements
    for (const id of roots) {
      const at = locate(elements, id)
      const from = locate(styled.elements, id)
      if (at && from) at.list[at.index] = from.list[from.index]!
    }
  })
  return finishRestyle(
    {
      doc: merged,
      refit: applied.refit.filter((id) => touched.has(id)),
      reicon: applied.reicon.filter((id) => touched.has(id)),
    },
    deps,
  )
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** `next` page, keeping `prev`'s page and element objects where they did not change */
function sharePage<P extends Page>(prev: P | undefined, next: P): P {
  if (!prev || prev.id !== next.id) return next
  if (same(prev, next)) return prev
  const old = new Map(prev.elements.map((el) => [el.id, el]))
  return {
    ...next,
    elements: next.elements.map((el) => {
      const was = old.get(el.id)
      return was && same(was, el) ? was : el
    }),
  }
}

/** `next` list, or `prev` itself when every item is `prev`'s own */
function sameItems<T>(prev: T[] | undefined, next: T[]): T[] {
  return prev && prev.length === next.length && next.every((x, i) => x === prev[i]) ? prev : next
}

/**
 * `next` with every part that equals `prev` replaced by `prev`'s own object, so only what
 * a restyle changed redraws, and a restyle that changed nothing is `prev` itself.
 */
export function shareUnchanged(prev: ArtboardDocument, next: ArtboardDocument): ArtboardDocument {
  const out: Record<string, unknown> = {}
  const before = prev as unknown as Record<string, unknown>
  let changed = Object.keys(prev).some((k) => !(k in next))
  for (const [key, value] of Object.entries(next)) {
    let shared: unknown = same(before[key], value) ? before[key] : value
    if (shared !== before[key] && key === 'pages')
      shared = sameItems(
        prev.pages,
        next.pages.map((p, i) => sharePage(prev.pages[i], p)),
      )
    if (shared !== before[key] && key === 'masters' && next.masters)
      shared = sameItems(
        prev.masters,
        next.masters.map((m, i): MasterPage => {
          const was = prev.masters?.[i]
          if (!was || same(was, m)) return was ?? m
          const page = sharePage(was.page, m.page)
          return page === was.page && same({ ...was, page }, { ...m, page }) ? was : { ...m, page }
        }),
      )
    if (shared !== before[key]) changed = true
    out[key] = shared
  }
  return changed ? (out as unknown as ArtboardDocument) : prev
}
