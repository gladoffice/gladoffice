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

/**
 * The style site's home in `lang`, or in English when it has none, from the site root: the
 * language first, `de/styles/` (docs/spec/styles-site.md, URLs; owner, 2026-12-01)
 */
export function stylesSitePath(lang: Lang): string {
  return lang !== 'en' && STYLE_SITE_LANGS.includes(lang) ? `${lang}/styles/` : 'styles/'
}

/**
 * The Help site's hub in `lang` (docs/spec/help-site.md, URLs), from the site root: the
 * language first, `de/help` (owner, 2026-12-01)
 */
export const helpSitePath = (lang: Lang): string => `${lang === 'en' ? '' : `${lang}/`}help`

/** the developer docs' home (docs/spec/docs-site.md, URLs), English until a language is delivered */
export const DOCS_SITE_PATH = 'docs'

/** a style's page on the style site in `lang`, or in English, from the site root */
export const styleSitePagePath = (style: string, lang: Lang): string =>
  `${stylesSitePath(lang)}${encodeURIComponent(style)}`

/**
 * A page of the site as the app links it (Home's footer, the Information menu): the style
 * site, the Help site or a static page, in `lang` or else in English, from the site root.
 */
export const appSitePath = (target: SitePage | 'styles' | 'help', lang: Lang): string =>
  target === 'styles'
    ? stylesSitePath(lang)
    : target === 'help'
      ? helpSitePath(lang)
      : sitePagePath(target, lang)
