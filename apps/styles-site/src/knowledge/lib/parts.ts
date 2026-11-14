// SPDX-License-Identifier: Apache-2.0
// Small pieces of markup the templates share (docs/spec/knowledge-site.md, Page templates):
// format chips, icon pairs, cards and the questions. They return HTML text; every text
// in them is escaped or rendered by lib/text.ts.
import type { AppSlug } from './apps'
import { conversionFormats, type KnowledgeLang, type PageEntry } from './content'
import { appTileUse, formatIconUse, glyphUse } from './format-icon'
import type { Faq } from './schema'
import { APPS, CONTENT, appHref, hrefOf, html, lineOf } from './site'
import { escapeHtml } from './text'
import { fill, knowledgeStrings } from '../i18n/strings'

/** a format id in capitals, as the pages name formats: `EPUB` */
export const upper = (ext: string) => ext.toUpperCase()

/** a format page's address when it exists; chips never fail on a missing page */
const formatHref = (ext: string, lang: KnowledgeLang) =>
  CONTENT.byId.has(`formats/${ext}`)
    ? `${lang === 'en' ? '' : `/${lang}`}/formats/${ext}`
    : undefined

/** extensions as chips: a blank page in the format's colour and `.ext`, linked to its page */
export function chips(exts: readonly string[], lang: KnowledgeLang): string {
  return `<ul class="chips">${exts
    .map((ext) => {
      const inner = `${formatIconUse({ ext, size: 18, label: false })}.${escapeHtml(ext)}`
      const href = formatHref(ext, lang)
      return `<li>${href ? `<a href="${href}">${inner}</a>` : `<span>${inner}</span>`}</li>`
    })
    .join('')}</ul>`
}

/** chips shown before "+N more" in an app's Opens and Saves rows (owner, 2026-11-13) */
export const CHIPS_SHOWN = 6

/**
 * An app's Opens or Saves row: the most common formats first (the page's fan, then the formats
 * that have a page, each group in file-kind's order), at most CHIPS_SHOWN of them, and the rest
 * behind "+N more", which opens in place without script.
 */
export function shortChips(
  exts: readonly string[],
  common: readonly string[],
  lang: KnowledgeLang,
): string {
  const rank = (ext: string) => {
    const i = common.indexOf(ext)
    return i >= 0 ? i : CONTENT.byId.has(`formats/${ext}`) ? common.length : common.length + 1
  }
  const sorted = exts
    .map((ext, i) => ({ ext, i }))
    .sort((a, b) => rank(a.ext) - rank(b.ext) || a.i - b.i)
  const order = sorted.map((x) => x.ext)
  // "+1 more" saves no room: show the last one instead
  if (order.length <= CHIPS_SHOWN + 1) return chips(order, lang)
  const rest = order.slice(CHIPS_SHOWN)
  const more = fill(knowledgeStrings(lang).moreFormats, { count: rest.length }, lang)
  // the disclosure is the row's last chip; opened, its chips take a line of their own
  const shown = chips(order.slice(0, CHIPS_SHOWN), lang)
  return `${shown.slice(0, -'</ul>'.length)}<li class="more-chips"><details><summary>${escapeHtml(more)}</summary>${chips(rest, lang)}</details></li></ul>`
}

/** a glance row's text: a list of `ext` codes becomes chips, any other text is rendered */
export function glanceValue(text: string, lang: KnowledgeLang, from: string): string {
  const m = /^`[a-z0-9]+`(?:,\s*`[a-z0-9]+`)*$/.exec(text.trim())
  return m
    ? chips(
        [...text.matchAll(/`([a-z0-9]+)`/g)].map((x) => x[1]!),
        lang,
      )
    : html(text, lang, from)
}

/** the two formats of a conversion with the arrow between them, as icon references */
export const pair = (from: string, to: string, size: number) =>
  `<span class="pair">${formatIconUse({ ext: from, size })}${glyphUse('arrow-right', Math.round(size / 2))}${formatIconUse({ ext: to, size })}</span>`

/** a conversion's name: "HEIC to JPG" */
export const conversionName = (key: string, lang: KnowledgeLang) => {
  const { from, to } = conversionFormats(key)
  return fill(knowledgeStrings(lang).conversionLine, { from: upper(from), to: upper(to) })
}

/**
 * An app's name with the Preview label Home shows after it, for an app that is released but
 * not finished (docs/spec/architecture.md, Feature switches › Preview label), as HTML.
 */
export const appNameHtml = (slug: AppSlug, lang: KnowledgeLang) =>
  escapeHtml(APPS.nameOf(slug)) +
  (APPS.isPreview(slug)
    ? ` <span class="preview-tag">${escapeHtml(knowledgeStrings(lang).preview)}</span>`
    : '')

/** an app's name with its page link when it has one */
export function appLink(slug: AppSlug, lang: KnowledgeLang, from: string): string {
  // a generated link: plain text while the app has no page
  const href = CONTENT.byId.has(`apps/${slug}`) ? appHref(slug, lang, from) : undefined
  const name = appNameHtml(slug, lang)
  return href ? `<a href="${href}">${name}</a>` : name
}

/** A conversion row: the pair, the conversion's name linked, and its line. */
export function conversionRow(
  page: PageEntry<'convert'>,
  lang: KnowledgeLang,
  current?: string,
  /** false on a format page, whose diagram draws the icons already (Conversion diagrams) */
  icons = true,
): string {
  const { from, to } = conversionFormats(page.key)
  const name = escapeHtml(conversionName(page.key, lang))
  const href = `${lang === 'en' ? '' : `/${lang}`}/${page.id}`
  const link = page.id === current ? `<b>${name}</b>` : `<a href="${href}">${name}</a>`
  return `<li>${icons ? pair(from, to, 40) : ''}<span class="what">${link}<span class="how">${escapeHtml(lineOf(page, lang))}</span></span></li>`
}

/**
 * Conversion pages as format icons that link to them (Conversion diagrams): each shows the
 * format on the given side of the pair, and its name is the conversion's ("PNG to JPG").
 */
export function iconLinks(
  pages: readonly PageEntry<'convert'>[],
  side: 'from' | 'to',
  lang: KnowledgeLang,
): string {
  return `<ul class="ilinks">${pages
    .map((page) => {
      const ext = conversionFormats(page.key)[side]
      const href = `${lang === 'en' ? '' : `/${lang}`}/${page.id}`
      const name = escapeHtml(conversionName(page.key, lang))
      // the lists' own icon symbol (ki-fs-…), so a page draws each format once
      return `<li><a href="${href}" aria-label="${name}">${formatIconUse({ ext, size: 32 })}.${escapeHtml(ext)}</a></li>`
    })
    .join('')}</ul>`
}

/**
 * A related card: the page's icon, its name and one line. A page id that names no page is
 * left out (with GLADOFFICE_KNOWLEDGE_ALLOW_MISSING) or fails the build (lib/links.ts).
 */
export function relatedCard(id: string, lang: KnowledgeLang, from: string): string {
  const href = hrefOf(id, lang, from)
  if (!href) return ''
  const s = knowledgeStrings(lang)
  const page = CONTENT.byId.get(id)
  const [kind, key = ''] = id.split('/')
  let icon = ''
  let title: string
  let titleHtml: string | undefined
  if (!key)
    title =
      kind === 'apps'
        ? s.allApps
        : kind === 'formats'
          ? s.allFormats
          : kind === 'convert'
            ? s.allConversions
            : s.crumbKnowledge
  else if (kind === 'apps') {
    icon = appTileUse({ kind: key, size: 44 })
    title = APPS.nameOf(key as AppSlug)
    titleHtml = appNameHtml(key as AppSlug, lang)
  } else if (kind === 'formats') {
    icon = formatIconUse({ ext: key, size: 44 })
    title = upper(key)
  } else {
    const { from: a, to: b } = conversionFormats(key)
    icon = pair(a, b, 32)
    title = conversionName(key, lang)
  }
  const line = page ? lineOf(page, lang) : ''
  return `<li><a href="${href}">${icon}<b>${titleHtml ?? escapeHtml(title)}</b><span>${escapeHtml(line)}</span></a></li>`
}

/** a related list's ids: a format page may name bare format ids */
export const relatedIds = (ids: readonly string[]) =>
  ids.map((id) =>
    id.includes('/') || ['knowledge', 'apps', 'formats', 'convert'].includes(id)
      ? id
      : `formats/${id}`,
  )

/** the kinds a related list is grouped by, in their order, with their headings (Page templates › Related) */
const RELATED_KINDS = [
  ['formats', 'relatedFormats'],
  ['convert', 'relatedConversions'],
  ['apps', 'relatedApps'],
] as const

/**
 * A related list grouped by kind: formats, conversions, apps (an index page goes with its
 * kind), each with its heading; kinds with no page are left out.
 */
export function relatedGroups(ids: readonly string[], lang: KnowledgeLang) {
  const s = knowledgeStrings(lang)
  const kindOf = (id: string) => id.split('/')[0]
  const known: readonly string[] = RELATED_KINDS.map(([kind]) => kind)
  return [
    ...RELATED_KINDS.map(([kind, key]) => ({
      kind,
      heading: s[key],
      ids: ids.filter((id) => kindOf(id) === kind),
    })),
    // the hub
    { kind: 'other', heading: s.related, ids: ids.filter((id) => !known.includes(kindOf(id)!)) },
  ].filter((g) => g.ids.length)
}

/** the questions of a page, as HTML; none when it has no `faq` (Questions) */
export const faqItems = (items: readonly Faq[] | undefined, lang: KnowledgeLang, from: string) =>
  (items ?? []).map((item) => ({ q: item.q, a: html(item.a, lang, from), plain: item.a }))
