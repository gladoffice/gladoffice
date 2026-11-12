// SPDX-License-Identifier: Apache-2.0
// How many templates each template editor offers (docs/spec/shell.md, Home › Create):
// the counts on Home's Presentation, Design, Website & App and Video cards.

type TemplateCounts = Record<'slides' | 'design' | 'web' | 'movie', number>

/** the categories that open as video documents (the artboard's utils/pages.ts; video.md, 2) */
const VIDEO_CATEGORIES = new Set(['video', 'mobile-video', 'social-story'])

/**
 * A template opens where its category says: decks in Slides, sites and apps in Website & App,
 * videos in Video.
 */
export function templateCounts(index: readonly { category: string }[]): TemplateCounts {
  const counts: TemplateCounts = { slides: 0, design: 0, web: 0, movie: 0 }
  for (const { category } of index) {
    if (category === 'presentation') counts.slides++
    else if (category === 'website' || category === 'mobile-app') counts.web++
    else if (VIDEO_CATEGORIES.has(category)) counts.movie++
    else counts.design++
  }
  return counts
}
