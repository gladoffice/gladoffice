// SPDX-License-Identifier: Apache-2.0
// Where the static site pages live (docs/spec/site-pages.md): English at the
// root, every other page language under its code. The app links the page in its
// interface language, or the English page when that language has none.
import type { Lang } from '@gladoffice/i18n'

export type SitePage = 'about' | 'privacy' | 'licenses' | 'connector'

/** the page's path relative to the site root, without `.html` (clean URL) */
export function sitePagePath(
  page: SitePage,
  lang: Lang,
  langs: readonly string[] = import.meta.env.GLADOFFICE_SITE_LANGS ?? ['en'],
): string {
  return lang !== 'en' && langs.includes(lang) ? `${lang}/${page}` : page
}

/** the style site's languages, in its order (docs/spec/styles-site.md, Languages) */
export const STYLE_SITE_LANGS = [
  'en',
  'fr',
  'zh',
  'zh-TW',
  'de',
  'es',
  'ja',
  'ko',
  'pt',
  'it',
  'ru',
  'ar',
  'hi',
  'id',
  'vi',
  'th',
  'nl',
  'pl',
  'cs',
  'ms',
  'he',
]

/** the style site's home in `lang`, or in English when it has none, from the site root */
export function stylesSitePath(lang: Lang): string {
  return lang !== 'en' && STYLE_SITE_LANGS.includes(lang) ? `styles/${lang}/` : 'styles/'
}

/** the Knowledge site's hub in `lang` (docs/spec/knowledge-site.md, URLs), from the site root */
export const knowledgeSitePath = (lang: Lang): string =>
  `${lang === 'en' ? '' : `${lang}/`}knowledge`

/** a style's page on the style site in `lang`, or in English, from the site root */
export const styleSitePagePath = (style: string, lang: Lang): string =>
  `${stylesSitePath(lang)}${encodeURIComponent(style)}`

/**
 * A page of the site as the app links it (Home's footer, the Information menu): the style
 * site, the Knowledge site or a static page, in `lang` or else in English, from the site root.
 */
export const appSitePath = (target: SitePage | 'styles' | 'knowledge', lang: Lang): string =>
  target === 'styles'
    ? stylesSitePath(lang)
    : target === 'knowledge'
      ? knowledgeSitePath(lang)
      : sitePagePath(target, lang)
