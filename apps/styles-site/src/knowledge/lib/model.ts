// SPDX-License-Identifier: Apache-2.0
// What the templates derive from the content and the app (docs/spec/knowledge-site.md, Page
// templates): the conversions an app or a format lists, the apps a format page shows, the
// formats by category. Pure: the pages bind it to this build's data (lib/site.ts), the tests to
// theirs.
import { appDoes, APP_SLUGS, type Apps, type AppSlug } from './apps'
import { conversionFormats, pagesOf, type Content, type PageEntry } from './content'
import { CATEGORIES, canonical, categoryOf } from './format-icon'
import { firstSentence } from './text'

/**
 * A conversion on a map: its formats, the app that does it and, when it has one, its page
 * (without one the map opens the app).
 */
export interface MapPair {
  from: string
  to: string
  app: AppSlug
  page?: string
  /** every app that does it (the capability table); `app` is the one a link opens */
  apps: AppSlug[]
}

/** the map's boxes: the formats of `pairs` by category, each with the pairs that start at it */
function mapOf(pairs: readonly MapPair[]) {
  const exts = [...new Set(pairs.flatMap((p) => [p.from, p.to]))].sort()
  return Object.keys(CATEGORIES)
    .map((category) => ({
      category,
      formats: exts
        .filter((ext) => categoryOf(ext) === category)
        .map((ext) => ({ ext, targets: pairs.filter((p) => p.from === ext) })),
    }))
    .filter((g) => g.formats.length)
}

export function makeModel(content: Content, apps: Apps) {
  const conversions = pagesOf(content, 'convert')
  const formats = pagesOf(content, 'formats')
  const appPages = pagesOf(content, 'apps')
  const pair = (p: PageEntry<'convert'>) => conversionFormats(p.key)
  // what the app really does (Never disagrees with the app): the capability table in format ids
  const caps = apps.data.conversions
    .map((c) => ({ ...c, from: canonical(c.from), to: canonical(c.to) }))
    .filter((c) => c.from !== c.to)
  const pageOf = new Map(conversions.map((p) => [p.key, p]))
  const hasFormat = (ext: string) => content.byId.has(`formats/${ext}`)
  /**
   * The map's conversions: each pair the app does once, with its page when it has one, else
   * the app that does it by default; a pair whose formats both have a page, or that has a page
   * of its own. A conversion page whose pair the table lacks is still drawn (its test fails).
   */
  const byPair = new Map<string, typeof caps>()
  for (const c of caps) {
    const key = `${c.from}-to-${c.to}`
    byPair.set(key, [...(byPair.get(key) ?? []), c])
  }
  const pairs: MapPair[] = []
  const seen = new Set<string>()
  for (const c of caps) {
    const key = `${c.from}-to-${c.to}`
    if (seen.has(key)) continue
    const page = pageOf.get(key)
    if (!page && !(hasFormat(c.from) && hasFormat(c.to))) continue
    const app = (page?.en.app as AppSlug | undefined) ?? apps.appFor(c)
    if (!app) continue
    seen.add(key)
    const doers = APP_SLUGS.filter((slug) => byPair.get(key)!.some((d) => appDoes(slug, d)))
    pairs.push({ from: c.from, to: c.to, app, apps: doers, ...(page ? { page: page.id } : {}) })
  }
  for (const p of conversions)
    if (!seen.has(p.key)) pairs.push({ ...pair(p), app: p.en.app as AppSlug, apps: [p.en.app as AppSlug], page: p.id })
  /** opened by some app, written by none: never a target (Conversion diagrams) */
  const written = new Set(apps.data.writes.map(canonical))
  const isOpenOnly = (ext: string) => !written.has(ext) && caps.some((c) => c.from === ext)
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
     * The formats an app page's "Saves" row lists: an editor's Home card formats, then every
     * format the capability table says it writes; a viewer's from the table alone.
     */
    savesOf: (slug: AppSlug): string[] => [
      ...new Set([
        ...(apps.isViewer(slug) ? [] : apps.saves(slug)),
        ...caps.filter((c) => appDoes(slug, c)).map((c) => c.to),
      ]),
    ],
    /** every conversion an app does, from the capability table */
    capabilitiesOf: (slug: AppSlug) => caps.filter((c) => appDoes(slug, c)),
    isOpenOnly,
    /** the format pages by category, in the icon module's category order */
    formatsByCategory: () =>
      Object.keys(CATEGORIES)
        .map((category) => ({
          category,
          pages: formats.filter((p) => categoryOf(p.key) === category),
        }))
        .filter((g) => g.pages.length),
    /** the conversion pages by the source format's category */
    conversionsByCategory: () =>
      Object.keys(CATEGORIES)
        .map((category) => ({
          category,
          pages: conversions.filter((p) => categoryOf(pair(p).from) === category),
        }))
        .filter((g) => g.pages.length),
    /** every conversion the map draws (Conversion diagrams) */
    pairs,
    /**
     * The conversion map (Conversion diagrams): every format a conversion starts or ends at,
     * once, in its category's group (the icon module's order), each with the conversions that
     * start at it. `scope` keeps a format's own (to it and from it) or an app's.
     */
    conversionMap: (scope: { format?: string; app?: AppSlug } = {}) =>
      mapOf(
        pairs
          .filter(
            (p) =>
              (!scope.format || p.from === scope.format || p.to === scope.format) &&
              (!scope.app || p.apps.includes(scope.app)),
          )
          // on an app's page, a conversion without a page opens that app
          .map((p) => (scope.app && !p.page ? { ...p, app: scope.app } : p)),
      ),
    /** a card's one line: the page's description cut to its first sentence */
    lineOf: (page: PageEntry) => firstSentence(page.en.description),
  }
}
