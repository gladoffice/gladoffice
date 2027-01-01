// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
// What the host's template catalog and image library look like to this package
// (docs/spec/architecture.md, Artboard layers): plain types, no Svelte, so the model
// (`@gladoffice/artboard/model`) and the template library can name them.
import type { Page, Template, TemplateMeta, UseNames } from '../types'
import type { SearchResources } from '../search/templateSearch'

/**
 * Where templates come from. `@gladoffice/templates` exports a ready-made one
 * (`templateLibrary`); the editor and the gallery components only see this interface,
 * so this package never imports the (large) template library itself.
 */
export type TemplateSummary = Pick<
  TemplateMeta,
  'id' | 'category' | 'tr' | 'occasions' | 'importance'
>

export interface TemplateLibrary {
  /** Small global summary; full metadata is loaded by category. */
  index: TemplateSummary[]
  loadCategory: (category: string) => Promise<TemplateMeta[]>
  /**
   * full template content (images resolved to loadable URLs), its text in `lang` when
   * the template has a translation for that UI language (`TemplateMeta.tr`)
   */
  load: (id: string, lang?: string) => Promise<Template>
  /** Category ids in tie-breaking order; counts sort them, largest first. Defaults to first appearance in `index`. */
  categories?: string[]
  /** English display name of a category id; the UI translates it with t() */
  categoryLabel?: (id: string) => string
  /**
   * the gallery's category list in groups, listed first in this order; categories no group
   * names follow (docs/spec/shell.md, Category groups)
   */
  categoryGroups?: readonly CategoryGroup[]
  /** Each category's prebuilt word index, and its CJK file on demand. */
  loadSearchIndex?: (category: string) => Promise<SearchResources['staged']>
  /** heavy multilingual search data, loaded on first search */
  loadSearchResources?: (category: string) => Promise<SearchResources>
  /** template id → its translated tags, for the tag filter; else read from the search data */
  loadTranslatedTags?: (category: string) => Promise<Record<string, string[] | undefined>>
  /**
   * look id → its name in `lang` (English where it has none), for the gallery's Looks
   * filter; the filter is hidden without it
   */
  loadLookNames?: (lang: string) => Promise<Record<string, string>>
  /**
   * the use vocabulary's group and use-case names in `lang` (English where it has none), for
   * the gallery's Use filter; the filter is hidden without it
   */
  loadUseNames?: (lang: string) => Promise<UseNames>
  /**
   * template id → name in `lang` for one category, for languages whose names are not
   * in the metadata's `i18n`; cards show them once loaded
   */
  loadNames?: (category: string, lang: string) => Promise<Record<string, string>>
  /** language → number of search lexicon hash buckets */
  lexiconShards?: Record<string, number>
  /**
   * one numbered bucket of a language's search lexicon, loaded as queries need it
   * (`searchCatalog`); without it, `loadSearchResources` carries the whole lexicon
   */
  loadLexicon?: (lang: string, shard: number) => Promise<Record<string, string[]>>
  /**
   * the image library: pictures ranked for a style (docs/spec/editors.md, Pictures for a
   * style), loaded on first use; templates keep their pictures without it
   */
  pictures?: PictureLibrary
  /**
   * a video template's poster and hover clip (docs/spec/shell.md, Video cards); undefined
   * for the other categories. Without it every card is a live render.
   */
  motion?: (meta: Pick<TemplateMeta, 'id' | 'category'>) => MotionPreview | undefined
  /**
   * page 1 with pictures as small as Home's cards need (docs/spec/architecture.md, Card
   * pictures), except those whose small address is in `failed`; without it a card shows the
   * template's own
   */
  cardPage?: (page: Page, failed: readonly string[]) => Page
}

/** A video template's motion preview: the URLs of its poster frame and its looping clip. */
export interface MotionPreview {
  poster: string
  clip: string
}

/** Where the text on a picture slot sits. */
export type PictureSlotText = 'left' | 'right' | 'top' | 'bottom' | 'center'

/** A picture slot of a template or document, for the image library. */
export interface PictureSlot {
  width: number
  height: number
  /** the template picture the slot was made with (`ImageElement.pictureOrigin`) */
  picture?: string
  /** where the page's text sits on it */
  text?: PictureSlotText
  /** it covers at least 80 % of its page */
  fullBleed?: boolean
  /** the template's or document's own styles: where its picture's record is found */
  styles?: string[]
}

export interface PictureOptions {
  /** the same seed ranks the same way: the template id */
  seed: string
  /** styles like a style, most similar first (the picker's `similar`) */
  similar?: (id: string) => string[]
  /** subjects like a subject; by default the picture index's (the subject's group) */
  similarSubjects?: (id: string) => string[]
  /** pictures the document shows that are not being chosen again */
  exclude?: string[]
}

/** A library picture chosen for a slot. */
export interface PictureChoice {
  name: string
  /** width / height */
  aspect: number
  /** where text can sit on it (IMAGES.md, Image library records) */
  textSide: string
  /** it has a thumbnail */
  thumb: boolean
  /**
   * a pixel picture: drawn nearest-neighbour (`image-rendering: pixelated`) at any size
   * (packages/templates/IMAGES.md §11c); absent for every other picture
   */
  pixelated?: boolean
  /** every candidate was taken: shown a second time, cropped differently */
  reused?: boolean
}

/** The image library (docs/spec/editors.md, Library pictures). */
export interface PictureLibrary {
  /** one choice per slot (null keeps the slot's own picture); no picture twice */
  choose(
    slots: PictureSlot[],
    style: string,
    options: PictureOptions,
  ): Promise<(PictureChoice | null)[]>
  /** the best `n` pictures for one slot, best first */
  candidates(
    slot: PictureSlot,
    style: string,
    options: PictureOptions & { n: number },
  ): Promise<PictureChoice[]>
  /** a library picture's URL; with `thumb`, its thumbnail (only for a choice with `thumb`) */
  url(name: string, options?: { thumb?: boolean }): string
  /** what a library picture shows, as `alt` in `lang` (document-accessibility.md, Part G) */
  describe?(name: string, lang: string): Promise<string | undefined>
  /**
   * pictures whose name, subject, sentence, keywords, colours, kind or styles match the words
   * of `query` in any language (docs/spec/agent-editors.md, Library pictures; IMAGES.md §12,
   * Searching), best first; with `slot`, those that fit its shape first
   */
  search?(
    query: string,
    options: {
      n: number
      /** the interface language, whose lexicon and names the search reads first (default `en`) */
      lang?: string
      slot?: Pick<PictureSlot, 'width' | 'height'>
      exclude?: string[]
      /** by default the suggested pictures of a subject; with kinds, every picture of them */
      kinds?: PictureKind[]
      /** a choice of the Type filter (packages/templates/IMAGES.md §12): only pictures of it */
      type?: string
    },
  ): Promise<PictureHit[]>
  /**
   * every picture of the library, filtered and searched, a page at a time (the picture
   * editor's library browser; docs/spec/editors.md, Library pictures)
   */
  browse?(options: PictureBrowseOptions): Promise<PictureBrowsePage>
}

/** An image library search hit. */
export interface PictureHit extends PictureChoice {
  subject?: string
  /** its first styles */
  styles: string[]
  /** what it is (a search with `kinds`) */
  kind?: PictureKind
  /** its text in `lang` (a search for its file name) */
  alt?: string
}

/** What a library picture is (packages/templates/IMAGES.md §12). */
export type PictureKind = 'picture' | 'texture' | 'pattern' | 'graphic' | 'decoration' | 'logo'

export interface PictureBrowseOptions {
  /** words in any interface language: subject, style names, keywords, colour names, kind */
  query?: string
  /** the interface language: the lexicon the query's words go through */
  lang?: string
  /** all kinds by default */
  kinds?: PictureKind[]
  orientation?: 'landscape' | 'portrait' | 'square'
  /** a colour name: red, orange, yellow, green, teal, blue, purple, pink, brown, black, white, grey */
  colour?: string
  /** true: only pictures on a transparent ground */
  cutout?: boolean
  /** a choice of the Type filter (packages/templates/IMAGES.md §12): only pictures of it */
  type?: string
  /** a subject group id (the part of a `group/subject` id before the slash) */
  group?: string
  offset: number
  n: number
}

interface PictureBrowseHit extends PictureChoice {
  kind: PictureKind
  subject?: string
  styles: string[]
  colours: string[]
  cutout: boolean
}

export interface PictureBrowsePage {
  /** how many pictures match in all */
  total: number
  /** each subject group's count for the same filters and query, without `group` */
  groups: Record<string, number>
  pictures: PictureBrowseHit[]
}

/** A top-level entry of the gallery's category list (docs/spec/shell.md, Category groups) */
export interface CategoryGroup {
  /**
   * its id in the gallery's address (`category=`); a group whose only category has its id is
   * that category itself, without children
   */
  id: string
  /** its categories in the order they are listed */
  categories: readonly string[]
  /** its name in the interface language; a single category keeps its own without it */
  name?: () => string
  /** decorative markup shown after its name (the host's icon) */
  icon?: string
}

/** One entry of the gallery's category list: a category, or a parent with its children */
export interface CategoryEntry {
  id: string
  name?: () => string
  icon?: string
  /** a parent's categories; none for a category */
  children?: string[]
}

export type TemplateCatalog = Pick<
  TemplateLibrary,
  | 'index'
  | 'categories'
  | 'loadCategory'
  | 'loadSearchResources'
  | 'loadSearchIndex'
  | 'loadNames'
  | 'lexiconShards'
  | 'loadLexicon'
>

/** Small key-value store the host provides (the uploads library lives here). */
export interface EditorStorage {
  get<T>(key: string, fallback: T): Promise<T>
  set<T>(key: string, value: T): Promise<void>
}
