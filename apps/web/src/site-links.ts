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
