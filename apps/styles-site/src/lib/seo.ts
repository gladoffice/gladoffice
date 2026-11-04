// SPDX-License-Identifier: Apache-2.0
// What search engines and link previews read (docs/spec/styles-site.md, Search engines): the
// sitemaps, the JSON-LD and the sharing data. Pure: the pages and scripts/sitemaps.ts use it.
import { SITE_LANGS, type SiteLang } from './types'
import { calendarPath, familyPath, listPath, pageCount, pagePath, subPath } from './urls'

/** the `hreflang` of a page language (the pages' and the sitemaps' alike) */
export const hreflangOf = (lang: SiteLang) =>
  lang === 'zh' ? 'zh-Hans' : lang === 'zh-TW' ? 'zh-Hant' : lang

const LOCALES: Record<SiteLang, string> = {
  en: 'en_US',
  fr: 'fr_FR',
  zh: 'zh_CN',
  'zh-TW': 'zh_TW',
  de: 'de_DE',
  es: 'es_ES',
  ja: 'ja_JP',
  ko: 'ko_KR',
  pt: 'pt_BR',
  it: 'it_IT',
  ru: 'ru_RU',
  ar: 'ar_SA',
  hi: 'hi_IN',
  id: 'id_ID',
  vi: 'vi_VN',
  th: 'th_TH',
  nl: 'nl_NL',
  pl: 'pl_PL',
  cs: 'cs_CZ',
  ms: 'ms_MY',
  he: 'he_IL',
}
/** Open Graph's locale of a page language */
export const ogLocale = (lang: SiteLang) => LOCALES[lang]

/** JSON-LD blocks as script elements; `<` is escaped so no text can end the element */
export const jsonLdHtml = (blocks: object[]) =>
  blocks
    .map(
      (block) =>
        `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...block }).replace(/</g, '\\u003c')}</script>`,
    )
    .join('')

/** a page's breadcrumbs, the styles home first */
export const breadcrumbJsonLd = (items: { name: string; url: string }[]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map((item, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: item.name,
    item: item.url,
  })),
})

/** A style page's JSON-LD: the style as a term of the styles set, and its breadcrumbs. */
export function styleJsonLd(o: {
  name: string
  alternateName: string[]
  description: string
  url: string
  lang: SiteLang
  image?: string
  home: { name: string; url: string }
  family: { name: string; url: string }
  sub: { name: string; url: string }
}): object[] {
  return [
    {
      '@type': 'DefinedTerm',
      name: o.name,
      ...(o.alternateName.length ? { alternateName: o.alternateName } : {}),
      description: o.description,
      url: o.url,
      inLanguage: hreflangOf(o.lang),
      ...(o.image ? { image: o.image } : {}),
      inDefinedTermSet: { '@type': 'DefinedTermSet', name: o.home.name, url: o.home.url },
    },
    breadcrumbJsonLd([o.home, o.family, o.sub, { name: o.name, url: o.url }]),
  ]
}

/** Home's or a list page's JSON-LD: a collection of that page's styles, in order. */
export function collectionJsonLd(o: {
  name: string
  description: string
  url: string
  lang: SiteLang
  site: string
  items: { name: string; url: string }[]
}): object[] {
  return [
    {
      '@type': 'CollectionPage',
      name: o.name,
      description: o.description,
      url: o.url,
      inLanguage: hreflangOf(o.lang),
      isPartOf: { '@type': 'WebSite', name: 'GladOffice', url: o.site },
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: o.items.length,
        itemListElement: o.items.map((item, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: item.name,
          url: item.url,
        })),
      },
    },
  ]
}

/** the sitemap protocol's limits per file */
export const SITEMAP_URLS = 50_000
export const SITEMAP_BYTES = 50 * 1024 * 1024

const xml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * The sitemap of one language (`sitemap-styles-<lang>.xml`): its home, its list pages, the
 * calendar, the family pages, the sub-category pages and every style page, each with its
 * alternates in every language and `x-default` (English). `site` is the main site's origin
 * with a trailing slash; `listPages`, Home's pages; `subs`, the sub-categories as
 * `[family, sub]`; `families`, the families as `[family, pages]`.
 */
export function styleSitemap(
  lang: SiteLang,
  site: string,
  styleIds: readonly string[],
  listPages = pageCount(styleIds.length),
  subs: readonly (readonly [string, string])[] = [],
  families: readonly (readonly [string, number])[] = [],
): string {
  const url = (path: string) => new URL(path, site).href
  const entry = (pathIn: (l: SiteLang) => string) =>
    `<url><loc>${xml(url(pathIn(lang)))}</loc>${[
      ...SITE_LANGS.map(
        (l) =>
          `<xhtml:link rel="alternate" hreflang="${hreflangOf(l)}" href="${xml(url(pathIn(l)))}"/>`,
      ),
      `<xhtml:link rel="alternate" hreflang="x-default" href="${xml(url(pathIn('en')))}"/>`,
    ].join('')}</url>\n`
  const pages = Array.from({ length: listPages }, (_, i) => i + 1)
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${[
  ...pages.map((n) => entry((l) => listPath(l, n))),
  entry((l) => calendarPath(l)),
  ...families.flatMap(([family, n]) =>
    Array.from({ length: n }, (_, i) => entry((l) => familyPath(l, family, i + 1))),
  ),
  ...subs.map(([family, sub]) => entry((l) => subPath(l, family, sub))),
  ...styleIds.map((id) => entry((l) => pagePath(l, id))),
].join('')}</urlset>
`
}
