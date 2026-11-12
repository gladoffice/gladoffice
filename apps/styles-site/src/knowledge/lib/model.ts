// SPDX-License-Identifier: Apache-2.0
// What the templates derive from the content and the app (docs/spec/knowledge-site.md, Page
// templates): the conversions an app or a format lists, the apps a format page shows, the
// formats by category. Pure: the pages bind it to this build's data (lib/site.ts), the tests to
// theirs.
import type { Apps, AppSlug } from './apps'
import { conversionFormats, pagesOf, type Content, type PageEntry } from './content'
import { CATEGORIES, categoryOf } from './format-icon'
import { firstSentence } from './text'

export function makeModel(content: Content, apps: Apps) {
  const conversions = pagesOf(content, 'convert')
  const formats = pagesOf(content, 'formats')
  const appPages = pagesOf(content, 'apps')
  const pair = (p: PageEntry<'convert'>) => conversionFormats(p.key)
  return {
    conversions,
    formats,
    appPages,
    /** a conversion's two formats */
    pair,
    /** every conversion page whose app is this app */
    conversionsBy: (slug: string) => conversions.filter((p) => p.en.app === slug),
    /** the conversions from a format and to it */
    conversionsFrom: (ext: string) => conversions.filter((p) => pair(p).from === ext),
    conversionsTo: (ext: string) => conversions.filter((p) => pair(p).to === ext),
    /**
     * The formats an app page's "Saves" row lists: an editor's Home card formats; a viewer's
     * the targets of its conversion pages.
     */
    savesOf: (slug: AppSlug): string[] =>
      apps.isViewer(slug)
        ? [...new Set(conversions.filter((p) => p.en.app === slug).map((p) => pair(p).to))]
        : apps.saves(slug),
    /** the format pages by category, in the icon module's category order */
    formatsByCategory: () =>
      Object.keys(CATEGORIES)
        .map((category) => ({ category, pages: formats.filter((p) => categoryOf(p.key) === category) }))
        .filter((g) => g.pages.length),
    /** the conversion pages by the source format's category */
    conversionsByCategory: () =>
      Object.keys(CATEGORIES)
        .map((category) => ({
          category,
          pages: conversions.filter((p) => categoryOf(pair(p).from) === category),
        }))
        .filter((g) => g.pages.length),
    /** a card's one line: the page's description cut to its first sentence */
    lineOf: (page: PageEntry) => firstSentence(page.en.description),
  }
}
export type Model = ReturnType<typeof makeModel>
