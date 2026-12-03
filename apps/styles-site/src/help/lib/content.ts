// SPDX-License-Identifier: Apache-2.0
// The Help site's content (docs/spec/help-site.md, Content files, Languages): every
// page by its id, from `content/<lang>/…`, English the source and the fallback. Pure: the files
// come in as a record (lib/content-files.ts reads them with import.meta.glob).
import {
  lengthNotes,
  validateIndexPages,
  validatePage,
  type AppPage,
  type ConvertPage,
  type FormatPage,
  type GuidePage,
  type IndexPages,
  type Issue,
  type PageData,
  type PageKind,
} from './schema'
import { NOT_GUIDE_IDS } from './links'
import { questionIssues } from './questions'
import { SITE_LANGS, type SiteLang } from '../../lib/types'

export type HelpLang = SiteLang
export const LANGS = SITE_LANGS

export interface PageEntry<K extends PageKind = PageKind> {
  /** `apps/pdf`, `formats/epub`, `convert/heic-to-jpg`, `guides/ai` */
  id: `${K}/${string}`
  kind: K
  /** the last part of the id: an app slug, a format id, `<from>-to-<to>` or a guide id */
  key: string
  en: K extends 'apps'
    ? AppPage
    : K extends 'formats'
      ? FormatPage
      : K extends 'convert'
        ? ConvertPage
        : GuidePage
  /** the languages but English that have their own file */
  translated: HelpLang[]
  /** a translation's data, by language */
  byLang: Partial<Record<HelpLang, PageData>>
}

export interface Content {
  /** every page that exists (its English file exists), sorted by id */
  pages: PageEntry[]
  byId: Map<string, PageEntry>
  /** the hub and the index pages, English and translations */
  index: { en: IndexPages; byLang: Partial<Record<HelpLang, IndexPages>> }
  /** schema findings; an empty list means every file matches */
  issues: Issue[]
  /** length guides that are not met (reported, not refused) */
  notes: Issue[]
}

const KINDS: readonly PageKind[] = ['apps', 'formats', 'convert', 'guides']

/**
 * The content from its files: keys `<lang>/<kind>/<key>.json` and `<lang>/pages.json`
 * (relative to `content/`), values the parsed JSON.
 */
export function makeContent(files: Record<string, unknown>): Content {
  const issues: Issue[] = []
  const notes: Issue[] = []
  const pages = new Map<string, PageEntry>()
  const translations: [HelpLang, string, PageKind, unknown, string][] = []
  let index: IndexPages | undefined
  const indexBy: Partial<Record<HelpLang, IndexPages>> = {}

  for (const [rel, data] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const file = `content/${rel}`
    const parts = rel.split('/')
    const lang = parts[0] as HelpLang
    if (!(LANGS as readonly string[]).includes(lang)) {
      issues.push({ file, field: '', reason: `"${parts[0]}" is not a site language` })
      continue
    }
    const english = lang === 'en'
    if (parts.length === 2 && parts[1] === 'pages.json') {
      const found = validateIndexPages(data, { file, english })
      issues.push(...found)
      if (found.length) continue
      if (english) index = data as IndexPages
      else indexBy[lang] = data as IndexPages
      continue
    }
    const kind = parts[1] as PageKind
    const m = /^([a-z0-9-]+)\.json$/.exec(parts[2] ?? '')
    if (parts.length !== 3 || !KINDS.includes(kind) || !m) {
      issues.push({
        file,
        field: '',
        reason: 'is not content/<lang>/{apps,formats,convert,guides}/<id>.json or pages.json',
      })
      continue
    }
    const key = m[1]!
    if (kind === 'guides' && (NOT_GUIDE_IDS as readonly string[]).includes(key)) {
      issues.push({ file, field: '', reason: `"${key}" is an index or kind name, not a guide id` })
      continue
    }
    if (kind === 'convert' && !/^[a-z0-9]+-to-[a-z0-9]+$/.test(key)) {
      issues.push({ file, field: '', reason: 'a conversion id is <from>-to-<to>' })
      continue
    }
    if (!english) {
      translations.push([lang, `${kind}/${key}`, kind, data, file])
      continue
    }
    const found = validatePage(kind, data, { file, english })
    issues.push(...found)
    if (found.length) continue
    notes.push(...lengthNotes(data as PageData, file))
    pages.set(`${kind}/${key}`, {
      id: `${kind}/${key}`,
      kind,
      key,
      en: data as never,
      translated: [],
      byLang: {},
    } as PageEntry)
  }
  for (const [lang, id, kind, data, file] of translations) {
    const page = pages.get(id)
    if (!page) {
      issues.push({ file, field: '', reason: `translates ${id}, which has no English file` })
      continue
    }
    const found = validatePage(kind, data, { file, english: false })
    issues.push(...found)
    if (found.length) continue
    page.translated.push(lang)
    page.byLang[lang] = data as PageData
  }
  if (!index) {
    issues.push({ file: 'content/en/pages.json', field: '', reason: 'is missing or invalid' })
    index = EMPTY_INDEX
  }
  const sorted = [...pages.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
  issues.push(...questionIssues(sorted))
  for (const p of sorted) p.translated.sort((a, b) => LANGS.indexOf(a) - LANGS.indexOf(b))
  return {
    pages: sorted,
    byId: new Map(sorted.map((p) => [p.id, p])),
    index: { en: index, byLang: indexBy },
    issues,
    notes,
  }
}

const EMPTY_META = { title: ' | GladOffice', description: '', h1: '', lead: '' }
const EMPTY_INDEX: IndexPages = {
  hub: { ...EMPTY_META, sections: [] },
  apps: EMPTY_META,
  formats: EMPTY_META,
  convert: EMPTY_META,
}

/** A page in a language: its own file (translated) or the English one (a fallback). */
export function pageIn<K extends PageKind>(
  page: PageEntry<K>,
  lang: HelpLang,
): { data: PageEntry<K>['en']; translated: boolean } {
  const own = lang === 'en' ? page.en : page.byLang[lang]
  return own
    ? { data: own as PageEntry<K>['en'], translated: true }
    : { data: page.en, translated: false }
}

/** The index pages in a language, with whether that language has its own `pages.json`. */
export function indexIn(content: Content, lang: HelpLang) {
  const own = lang === 'en' ? content.index.en : content.index.byLang[lang]
  return own ? { data: own, translated: true } : { data: content.index.en, translated: false }
}

/** The languages a page is translated into, English first (hreflang, sitemaps). */
export const languagesOf = (page: PageEntry): HelpLang[] => ['en', ...page.translated]

/** The languages the index pages are translated into, English first. */
export const indexLanguages = (content: Content): HelpLang[] => [
  'en',
  ...LANGS.filter((l) => l !== 'en' && content.index.byLang[l]),
]

export const pagesOf = <K extends PageKind>(content: Content, kind: K) =>
  content.pages.filter((p): p is PageEntry<K> => p.kind === kind)

/** A conversion id's two formats. */
export function conversionFormats(key: string): { from: string; to: string } {
  const [from, to] = key.split('-to-') as [string, string]
  return { from, to }
}
