// SPDX-License-Identifier: Apache-2.0
// How many templates each template editor offers (docs/spec/shell.md, Home › Create):
// the counts on Home's Presentation, Design, Website & App and Video cards; the SVG Vector
// card counts its SVG assets instead (svg-editor.md, SVG assets).
import { FEATURE_VIDEO } from '@gladoffice/platform/features'
import { isVideoCategory } from '@gladoffice/artboard/utils/video-categories'

/** the editors templates open in */
type TemplateEditor = 'slides' | 'web' | 'movie' | 'design'
/**
 * the editors with an entry in the gallery's category list, in its order (docs/spec/shell.md,
 * Category groups); the SVG assets are not templates (svg-editor.md, SVG assets)
 */
const GALLERY_EDITORS = ['slides', 'web', 'movie', 'design'] as const
type TemplateCounts = Record<TemplateEditor, number>


/**
 * Whether this build leaves a template category out: with Video off, every category that
 * opens as a video document (docs/spec/video.md, Feature switch).
 */
export const hiddenCategory = (category: string, withVideo = FEATURE_VIDEO) =>
  !withVideo && isVideoCategory(category)

/** A template library as this build shows it: without its hidden categories. */
export function shownLibrary<
  T extends { index: readonly { category: string }[]; categories?: readonly string[] },
>(library: T, withVideo = FEATURE_VIDEO): T {
  if (withVideo) return library
  const shown = ({ category }: { category: string }) => !hiddenCategory(category, withVideo)
  return {
    ...library,
    index: library.index.filter(shown),
    ...(library.categories
      ? { categories: library.categories.filter((category) => shown({ category })) }
      : {}),
  } as T
}

/**
 * A template opens where its category says: decks in Slides, sites and apps in Website & App,
 * videos in Video, every other category in Design (the artboard's docKindFor, then the shell's
 * tileKind). It is the template's editor in the libraries' rule (libraries.md, 3).
 */
export function templateEditor(category: string): TemplateEditor {
  if (category === 'presentation') return 'slides'
  if (category === 'website' || category === 'mobile-app') return 'web'
  if (isVideoCategory(category)) return 'movie'
  return 'design'
}

export function templateCounts(index: readonly { category: string }[]): TemplateCounts {
  const counts: TemplateCounts = { slides: 0, design: 0, web: 0, movie: 0 }
  for (const { category } of index) counts[templateEditor(category)]++
  return counts
}

/**
 * Each editor's entry in the gallery's category list and its address (`category=`): one
 * category itself, or a parent of several (docs/spec/shell.md, Category groups).
 */
export const EDITOR_ENTRY: Record<TemplateEditor, string> = {
  slides: 'presentation',
  web: 'website-app',
  movie: 'videos',
  design: 'designs',
}
/**
 * Home's category chips (`chips`, the strip's categories in their order): with Video on, the
 * Video group right after Mobile App (docs/spec/shell.md, Home strip).
 */
export function homeChips(chips: string[], withVideo = FEATURE_VIDEO): string[] {
  if (!withVideo) return chips
  const at = chips.indexOf('mobile-app') + 1 || chips.length
  return [...chips.slice(0, at), EDITOR_ENTRY.movie, ...chips.slice(at)]
}
/** children listed in this order inside their parent; the rest follow in the list's order */
const CHILD_ORDER = ['website', 'mobile-app', 'video', 'mobile-video', 'social-story']

interface GalleryEntry {
  /** the entry's id: a category's or a parent's */
  id: string
  editor: (typeof GALLERY_EDITORS)[number]
  /** its categories in the catalogue, in the order they are listed */
  categories: string[]
}

/**
 * The gallery's top-level entries for `categories` (the catalogue's, in its list order): one
 * per editor that has any, in GALLERY_EDITORS order.
 */
export function galleryEntries(categories: readonly string[]): GalleryEntry[] {
  const rank = (category: string) => {
    const at = CHILD_ORDER.indexOf(category)
    return at < 0 ? CHILD_ORDER.length : at
  }
  return GALLERY_EDITORS.map((editor) => ({
    id: EDITOR_ENTRY[editor],
    editor,
    categories: categories
      .filter((category) => templateEditor(category) === editor)
      .sort((a, b) => rank(a) - rank(b)),
  })).filter((entry) => entry.categories.length)
}
