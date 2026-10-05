import MiniSearch from 'minisearch'
import type { TemplateMeta } from '../types'

/**
 * One search engine for everywhere templates are searched (web gallery and the
 * editor's Templates panel).
 *
 * - Indexes name + tags + category + description across EVERY locale at once,
 *   so a French user typing "anniversaire", a Chinese user typing "海报" and an
 *   English user typing "poster" all hit the same template.
 * - Deterministic, fully client-side, no AI: prefix + fuzzy term matching with
 *   field boosts.
 * - CJK-aware tokenization: Chinese/Japanese/Korean text carries no spaces, so
 *   we index unigrams + bigrams for CJK runs ("音乐海报" → 音 乐 海 报 音乐
 *   乐海 海报) and plain words for everything else. Queries tokenize the same
 *   way, which makes substring-style CJK search behave naturally.
 */

const CJK_RE = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/

function cjkTokens(run: string): string[] {
  const tokens: string[] = []
  for (let i = 0; i < run.length; i++) {
    tokens.push(run[i])
    if (i + 1 < run.length) tokens.push(run.slice(i, i + 2))
  }
  return tokens
}

// Thai, Lao, Myanmar and Khmer write without spaces between words
const SEA_RE = /[฀-໿က-႟ក-៿]/
const SEA_RUN_RE = /([฀-໿က-႟ក-៿]+)/

/** Strip combining diacritics (U+0300–036F only, so Indic/Thai vowel signs survive) */
export function foldDiacritics(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
}

const segmenters = new Map<string, Intl.Segmenter | null>()
function seaWords(run: string): string[] {
  const lang = /[฀-๿]/.test(run) ? 'th' : /[຀-໿]/.test(run) ? 'lo' : /[က-႟]/.test(run) ? 'my' : 'km'
  if (!segmenters.has(lang))
    segmenters.set(
      lang,
      typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter(lang, { granularity: 'word' })
        : null,
    )
  const seg = segmenters.get(lang)
  if (!seg) return cjkTokens(run) // no segmenter: unigrams + bigrams still match substrings
  return [...seg.segment(run)].filter((s) => s.isWordLike).map((s) => s.segment)
}

export function tokenize(text: string): string[] {
  const tokens: string[] = []
  // split into CJK runs and non-CJK runs
  for (const part of text.split(/([぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+)/)) {
    if (!part) continue
    if (CJK_RE.test(part)) {
      tokens.push(...cjkTokens(part))
      continue
    }
    for (const sub of part.split(SEA_RUN_RE)) {
      if (!sub) continue
      if (SEA_RE.test(sub)) tokens.push(...seaWords(sub))
      else
        tokens.push(
          ...foldDiacritics(sub.toLowerCase())
            .split(/[\s\-–—_,.;:!?'"()[\]{}/\\|@#$%^&*+=<>~`]+/)
            .filter(Boolean),
        )
    }
  }
  return tokens
}

export interface SearchExtra {
  /** descriptions in every locale (stored as word bags) */
  d?: string[]
  /** i18n tags (all locales) */
  t?: string[]
  /** on-canvas text excerpt (≤200 chars) */
  x?: string
  /** derived English facet keywords */
  f?: string[]
}

export interface SearchResources {
  extras?: Record<string, SearchExtra>
  /** category id → synonyms in many languages */
  categoryTerms?: Record<string, string[]>
  /** concept (English) → terms in many languages */
  lexicon?: Record<string, string[]>
}

interface IndexedTemplate {
  id: string
  names: string
  tagsText: string
  category: string
  facets: string
  descriptions: string
  text: string
  author: string
}

function toIndexed(
  meta: TemplateMeta,
  extra?: SearchExtra,
  categoryTerms?: string[],
): IndexedTemplate {
  const names = [meta.name]
  const tags = [...meta.tags]
  const descriptions = [meta.description ?? '']
  for (const loc of Object.values(meta.i18n ?? {})) {
    if (loc.name) names.push(loc.name)
    if (loc.tags) tags.push(...loc.tags)
    if (loc.description) descriptions.push(loc.description)
  }
  if (extra?.t) tags.push(...extra.t)
  if (extra?.d) descriptions.push(...extra.d)
  return {
    id: meta.id,
    names: names.join(' '),
    tagsText: tags.join(' '),
    category: [meta.category.replace(/-/g, ' '), ...(categoryTerms ?? [])].join(' '),
    facets: (extra?.f ?? []).join(' '),
    descriptions: descriptions.join(' '),
    text: extra?.x ?? '',
    author: meta.author ?? '',
  }
}

export interface TemplateSearch {
  /** ranked ids for a free-text query (all locales, fuzzy, prefix, CJK-aware) */
  search: (query: string) => string[]
}

export function buildTemplateSearch(
  metas: TemplateMeta[],
  resources?: SearchResources,
): TemplateSearch {
  const mini = new MiniSearch<IndexedTemplate>({
    fields: ['names', 'tagsText', 'category', 'facets', 'descriptions', 'text', 'author'],
    storeFields: ['id'],
    tokenize,
    searchOptions: {
      boost: { names: 3, tagsText: 2.2, category: 2, facets: 1.2, descriptions: 1, text: 0.6 },
      prefix: true,
      // fuzzy typo-tolerance only helps alphabetic terms; single CJK chars
      // must match exactly or everything matches everything
      fuzzy: (term) => (CJK_RE.test(term) ? false : 0.2),
      combineWith: 'AND',
    },
  })
  mini.addAll(
    metas.map((m) =>
      toIndexed(m, resources?.extras?.[m.id], resources?.categoryTerms?.[m.category]),
    ),
  )

  return {
    search: (query: string) => {
      const q = query.trim()
      if (!q) return []
      return mini.search(q).map((r) => r.id as string)
    },
  }
}
