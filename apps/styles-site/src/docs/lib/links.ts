// SPDX-License-Identifier: Apache-2.0
// The developer docs' addresses (docs/spec/docs-site.md, URLs): every page lives under the
// section `/docs`, the language first as on the Help and style sites (owner, 2026-12-01):
// `cli` is `/docs/cli` in English and `/de/docs/cli` once German is delivered. Pure: the docs
// pages, the Help site's format pages and the tests use it.

/** GladOffice's own formats, each with a specification page (`file-formats/<id>`) */
export const OWN_FORMATS = ['glad', 'gladdoc', 'gladsheet', 'gladmusic', 'gladsound'] as const
export type OwnFormat = (typeof OWN_FORMATS)[number]

/** a language's section root: `/docs`, `/de/docs` */
const docsRoot = (lang: string) => `${lang === 'en' ? '' : `/${lang}`}/docs`

/** a page's path in a language: `''` is the home, `cli` is `/docs/cli` */
export const docsPathOf = (id: string, lang: string) => `${docsRoot(lang)}${id ? `/${id}` : ''}`

/**
 * The specification page of one of GladOffice's own formats, for the Help site's format pages
 * (help-site.md, Page templates › Format): English, until the docs' languages are delivered
 * (docs-site.md, Languages); undefined for any other format.
 */
export const specPathOf = (ext: string): string | undefined =>
  (OWN_FORMATS as readonly string[]).includes(ext)
    ? docsPathOf(`file-formats/${ext}`, 'en')
    : undefined
