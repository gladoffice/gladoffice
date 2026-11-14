// SPDX-License-Identifier: Apache-2.0
// How many templates each template editor offers (docs/spec/shell.md, Home › Create):
// the counts on Home's Presentation, Design, Website & App, Video and SVG cards.
import { FEATURE_VIDEO } from '@gladoffice/platform/features'

type TemplateCounts = Record<'slides' | 'design' | 'web' | 'movie' | 'svg', number>

/** the categories that open as video documents (the artboard's utils/pages.ts; video.md, 2) */
const VIDEO_CATEGORIES = new Set(['video', 'mobile-video', 'social-story'])

/**
 * Whether this build leaves a template category out: with Video off, every category that
 * opens as a video document (docs/spec/video.md, Feature switch).
 */
export const hiddenCategory = (category: string, withVideo = FEATURE_VIDEO) =>
  !withVideo && VIDEO_CATEGORIES.has(category)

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
 * videos in Video, the SVG editor's samples in the SVG editor (svg-editor.md, Samples).
 */
export function templateCounts(index: readonly { category: string }[]): TemplateCounts {
  const counts: TemplateCounts = { slides: 0, design: 0, web: 0, movie: 0, svg: 0 }
  for (const { category } of index) {
    if (category === 'presentation') counts.slides++
    else if (category === 'website' || category === 'mobile-app') counts.web++
    else if (VIDEO_CATEGORIES.has(category)) counts.movie++
    else if (category === 'svg') counts.svg++
    else counts.design++
  }
  return counts
}
