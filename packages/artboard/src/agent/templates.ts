// SPDX-License-Identifier: Apache-2.0
// The template tools (docs/spec/ai.md, Content first and template tools): what a catalogue
// search answers and the decision that picks a template. Pure: the CLI and the in-app
// agent share it.
import type { ChoiceQuestion } from '@gladoffice/ai-web/decide'
import { isLang, type Lang } from '@gladoffice/i18n'
import { templateEntries, type EntryCounts } from '../keep/entries'
import type { DocKind, Template, TemplateMeta } from '../types'
import { categoryOfKind } from '../utils/pages'

const DEFAULT_HITS = 8
const MAX_HITS = 20
/** hits whose templates are loaded for their page roles */
export const ROLE_HITS = 5
/** hits a template decision chooses among */
export const CHOICE_HITS = 5

export interface TemplateQuery {
  query: string
  category?: string
  kind?: DocKind
  limit?: number
  /** the language the query is written in: its names count first (default English) */
  lang?: Lang
}

export interface TemplateHit {
  id: string
  name: string
  category: string
  width: number
  height: number
  pages: number
  description?: string
  tags: string[]
  /** each page's role (null where it has none), for the first hits */
  pageRoles?: (string | null)[]
  /** how many entries each page is made for (null where it holds no list), with `pageRoles` */
  pageEntries?: (EntryCounts | null)[]
}

const KINDS: readonly DocKind[] = ['deck', 'design', 'site', 'app', 'video']

/** A tool input as a query; null with a message when it is not one. */
export function templateQuery(input: Record<string, unknown>): TemplateQuery | string {
  const query = typeof input.query === 'string' ? input.query.trim() : ''
  if (!query && typeof input.category !== 'string')
    return 'give a query (a topic, a style or a kind of document) or a category'
  if (input.kind !== undefined && !KINDS.includes(input.kind as DocKind))
    return `kind must be one of ${KINDS.join(', ')}`
  if (input.lang !== undefined && !isLang(input.lang))
    return `lang must be an interface language code (en, fr, zh, zh-TW, ja…)`
  const limit = Number(input.limit ?? DEFAULT_HITS)
  return {
    query,
    ...(typeof input.category === 'string' ? { category: input.category } : {}),
    ...(input.kind ? { kind: input.kind as DocKind } : {}),
    ...(isLang(input.lang) ? { lang: input.lang } : {}),
    limit: Number.isInteger(limit) ? Math.min(MAX_HITS, Math.max(1, limit)) : DEFAULT_HITS,
  }
}

/**
 * The catalogue entries a search found (`ranked` ids, best first; null without a
 * query: the catalogue's order), narrowed to the category and kind.
 */
export function templateHits(
  index: TemplateMeta[],
  ranked: string[] | null,
  q: TemplateQuery,
): TemplateMeta[] {
  const byId = new Map(index.map((m) => [m.id, m]))
  const metas = ranked ? ranked.flatMap((id) => byId.get(id) ?? []) : index
  return metas
    .filter(
      (m) =>
        (!q.category || m.category === q.category) &&
        (!q.kind || categoryOfKind(m.category, q.kind)),
    )
    .slice(0, q.limit ?? DEFAULT_HITS)
}

/** A hit as the tool answers it. */
export function hitOf(
  meta: TemplateMeta,
  template?: Pick<Template, 'pages' | 'width' | 'height'>,
): TemplateHit {
  return {
    id: meta.id,
    name: meta.name,
    category: meta.category,
    width: meta.width,
    height: meta.height,
    pages: meta.pageCount ?? template?.pages.length ?? 1,
    ...(meta.description ? { description: meta.description } : {}),
    tags: meta.tags.slice(0, 12),
    ...(template
      ? {
          pageRoles: template.pages.map((p) => p.role ?? null),
          pageEntries: templateEntries(template),
        }
      : {}),
  }
}

/**
 * A query for a one-page website (a landing page), in English and the UI languages'
 * common words: the website templates are multi-page sites (showcase 06, 2026-11-05).
 */
const ONE_PAGE =
  /\b(landing[- ]?pages?|one[- ]?pager?|single[- ]page)\b|落地页|着陆页|單頁|单页|ランディングページ|랜딩\s?페이지|원페이지|página de aterrizaje|página única|page unique|einseitig|одностранич|лендинг/i

export const ONE_PAGE_HINT =
  'A landing page is one page with sections, and these website templates are multi-page sites (see pages): write it with write_design as one page, not with a template.'

/** The same outside the app (the CLI and MCP have no write_design). */
export const ONE_PAGE_HINT_CLI =
  'A landing page is one page with sections, and these website templates are multi-page sites (see pages): build it as one page (design create --blank 1440x900 --kind site, then design apply), not with a template.'

/** The query asks for a one-page site. */
export const onePageQuery = (query: string) => ONE_PAGE.test(query)

const pageCount = (n: number | undefined) => (n ? `${n} ${n === 1 ? 'page' : 'pages'}` : '')

/** Which of the hits fits the request best (docs/spec/ai.md, Decisions). */
export function templateQuestion(request: string, hits: TemplateMeta[]): ChoiceQuestion {
  return {
    type: 'choice',
    instructions: {
      task: 'Which template fits this request best?',
      request,
    },
    criteria: Object.fromEntries(
      hits.map((m) => [
        m.id,
        [m.name, m.category, pageCount(m.pageCount), m.description, m.tags.slice(0, 12).join(', ')]
          .filter(Boolean)
          .join('; '),
      ]),
    ),
  }
}

/** The decided template among the hits, else the first (the rules). */
export function pickTemplate(
  answers: Record<string, unknown> | null | undefined,
  hits: readonly Pick<TemplateMeta, 'id'>[],
): string | undefined {
  const answer = answers?.template as { choice?: unknown } | undefined
  return hits.find((h) => h.id === answer?.choice)?.id ?? hits[0]?.id
}

export const TEMPLATE_SEARCH_INPUT = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'a topic, style or kind of document',
    },
    category: {
      type: 'string',
      description: 'a catalogue category such as presentation, website, mobile-app, poster',
    },
    kind: { enum: [...KINDS] },
    limit: { type: 'integer', description: `hits (default ${DEFAULT_HITS}, at most ${MAX_HITS})` },
  },
} as const
