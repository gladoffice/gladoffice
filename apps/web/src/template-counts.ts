// SPDX-License-Identifier: Apache-2.0
// How many templates each template editor offers (docs/spec/shell.md, Home › Create):
// the counts on Home's Presentation, Design and Website & App cards.

export type TemplateCounts = Record<'slides' | 'design' | 'web', number>

/** A template opens where its category says: decks in Slides, sites and apps in Website & App. */
export function templateCounts(index: readonly { category: string }[]): TemplateCounts {
  const counts: TemplateCounts = { slides: 0, design: 0, web: 0 }
  for (const { category } of index) {
    if (category === 'presentation') counts.slides++
    else if (category === 'website' || category === 'mobile-app') counts.web++
    else counts.design++
  }
  return counts
}
