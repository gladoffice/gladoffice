// SPDX-License-Identifier: Apache-2.0
// The template library an editor opens (docs/spec/editors/design.md, Template library in the
// editor): the host's library scoped to the editor's kinds, the user's own templates first in
// Slides, and where its filters start.
import type { TemplateLibrary } from '../../host/catalog-types'
import type { DocKind, Template, TemplateMeta } from '../../types'
import { docKindFor } from '../../utils/pages'
import { catalogCategories } from '../../gallery/catalogSearch'
import { isVideoCategory } from '@gladoffice/platform/video-categories'
import { GALLERY_DEFAULTS, type GalleryFilters } from '../../gallery/galleryUrl'
import { introductionFirst } from '../../gallery/introduction'
import { thisSize } from '../../gallery/sizes'

/** the category of the user's own templates (Save as template), first in Slides' library */
export const MY_TEMPLATES = 'my-templates'

/**
 * Slides offers presentations; Website & App websites and app screens; Video the video
 * categories and presentations; Design the rest (docs/spec/video.md, 1).
 */
export function editorTemplates<T extends Pick<TemplateMeta, 'category'>>(
  all: readonly T[],
  kind: DocKind,
): T[] {
  const web = (k: DocKind) => k === 'site' || k === 'app'
  return all.filter((meta) => {
    const of = docKindFor(meta.category)
    if (web(kind)) return web(of)
    return of === kind || (kind === 'video' && of === 'deck')
  })
}

/**
 * Video's "All" view: its own templates, the introduction film before them, then the
 * presentations it takes as scenes
 */
export const videosFirst = <T extends Pick<TemplateMeta, 'id' | 'category'>>(list: T[]): T[] =>
  introductionFirst([
    ...list.filter((meta) => isVideoCategory(meta.category)),
    ...list.filter((meta) => !isVideoCategory(meta.category)),
  ])

/**
 * Design's "All" view: the categories in turn, in `order` (then any other, as first met),
 * each giving its next template in the list's own (ranked) order (docs/spec/editors/design.md,
 * Template library in the editor).
 */
export function interleaveCategories<T extends Pick<TemplateMeta, 'category'>>(
  list: T[],
  order: string[],
): T[] {
  const groups = new Map<string, T[]>(order.map((category) => [category, []]))
  for (const meta of list) {
    const group = groups.get(meta.category)
    if (group) group.push(meta)
    else groups.set(meta.category, [meta])
  }
  const queues = [...groups.values()]
  const out: T[] = []
  for (let round = 0; out.length < list.length; round++)
    for (const queue of queues) if (round < queue.length) out.push(queue[round])
  return out
}

/** a saved template as a card of the My templates category (its own category kept in `load`) */
const mine = (template: Template): TemplateMeta => ({ ...template, category: MY_TEMPLATES })

/**
 * The library as the editor offers it: the editor's kinds only, and in a deck the user's own
 * templates (`own`) as a category listed first when there are any. Their cards and preview
 * load them from memory; they have no search data of their own (names and tags still match).
 */
type LoadNames = NonNullable<TemplateLibrary['loadNames']>
const ownNames = new WeakMap<LoadNames, LoadNames>()

/**
 * the host's names loader with no names file for My templates: one per host loader, so
 * every new My templates list keeps the same one and the name registry, keyed by it, does
 * not grow (i18n/template-names.ts)
 */
function withoutOwnNames(load: LoadNames): LoadNames {
  let wrapped = ownNames.get(load)
  if (!wrapped) {
    wrapped = (category, lang) =>
      category === MY_TEMPLATES ? Promise.resolve({}) : load(category, lang)
    ownNames.set(load, wrapped)
  }
  return wrapped
}

/** no hosted catalogue (the editor mounted without one): only the user's own templates */
export const NO_CATALOGUE: TemplateLibrary = {
  index: [],
  loadCategory: async () => [],
  load: async (id) => {
    throw new Error(`no template "${id}"`)
  },
}

export function editorLibrary(
  library: TemplateLibrary,
  kind: DocKind,
  own: readonly Template[],
): TemplateLibrary {
  const index = editorTemplates(library.index, kind)
  const categories = catalogCategories({ index, categories: library.categories })
  const scoped = {
    ...library,
    index,
    categories,
    // the host's groups name categories of other editors: one list of this editor's, a
    // video's own kinds first
    categoryGroups:
      kind === 'video'
        ? categories.filter(isVideoCategory).map((id) => ({ id, categories: [id] }))
        : undefined,
  }
  if (kind !== 'deck' || !own.length) return scoped
  const byId = new Map(own.map((template) => [template.id, template]))
  const ownOnly =
    <R>(other: (category: string) => Promise<R>, empty: R) =>
    (category: string) =>
      category === MY_TEMPLATES ? Promise.resolve(empty) : other(category)
  return {
    ...scoped,
    index: [...own.map((template) => ({ id: template.id, category: MY_TEMPLATES })), ...index],
    categories: [MY_TEMPLATES, ...scoped.categories],
    categoryGroups: [{ id: MY_TEMPLATES, categories: [MY_TEMPLATES] }],
    categoryLabel: (id) =>
      id === MY_TEMPLATES ? 'My templates' : (library.categoryLabel?.(id) ?? id),
    loadCategory: (category) =>
      category === MY_TEMPLATES ? Promise.resolve(own.map(mine)) : library.loadCategory(category),
    load: (id, lang) => {
      const template = byId.get(id)
      return template ? Promise.resolve(template) : library.load(id, lang)
    },
    ...(library.loadSearchIndex
      ? { loadSearchIndex: ownOnly(library.loadSearchIndex, undefined) }
      : {}),
    ...(library.loadSearchResources
      ? { loadSearchResources: ownOnly(library.loadSearchResources, {}) }
      : {}),
    ...(library.loadTranslatedTags
      ? { loadTranslatedTags: ownOnly(library.loadTranslatedTags, {}) }
      : {}),
    ...(library.loadNames ? { loadNames: withoutOwnNames(library.loadNames) } : {}),
  }
}

/**
 * Where the editor's library starts (the Templates panel's defaults before it): Website &
 * App on the open document's kind; Design on the open design's shape ("This size"); every
 * other filter at the gallery's default.
 */
export function startFilters(
  kind: DocKind,
  size: { width: number; height: number },
): GalleryFilters {
  if (kind === 'site' || kind === 'app')
    return { ...GALLERY_DEFAULTS, category: kind === 'app' ? 'mobile-app' : 'website' }
  if (kind === 'design') return { ...GALLERY_DEFAULTS, size: thisSize(size) }
  return GALLERY_DEFAULTS
}
