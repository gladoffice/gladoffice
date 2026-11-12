// SPDX-License-Identifier: Apache-2.0
// Small pieces of markup the templates share (docs/spec/knowledge-site.md, Page templates):
// format chips, icon pairs, cards and the shared answers. They return HTML text; every text
// in them is escaped or rendered by lib/text.ts.
import type { AppSlug } from './apps'
import { conversionFormats, type KnowledgeLang, type PageEntry } from './content'
import { appTileUse, formatIconUse, glyphUse } from './format-icon'
import type { FaqItem } from './schema'
import { APPS, CONTENT, appHref, hrefOf, html, lineOf } from './site'
import { escapeHtml } from './text'
import { fill, knowledgeStrings } from '../i18n/strings'

/** a format id in capitals, as the pages name formats: `EPUB` */
export const upper = (ext: string) => ext.toUpperCase()

/** a format page's address when it exists; chips never fail on a missing page */
const formatHref = (ext: string, lang: KnowledgeLang) =>
  CONTENT.byId.has(`formats/${ext}`) ? `${lang === 'en' ? '' : `/${lang}`}/formats/${ext}` : undefined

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

/** a glance row's text: a list of `ext` codes becomes chips, any other text is rendered */
export function glanceValue(text: string, lang: KnowledgeLang, from: string): string {
  const m = /^`[a-z0-9]+`(?:,\s*`[a-z0-9]+`)*$/.exec(text.trim())
  return m ? chips([...text.matchAll(/`([a-z0-9]+)`/g)].map((x) => x[1]!), lang) : html(text, lang, from)
}

/** the two formats of a conversion with the arrow between them, as icon references */
export const pair = (from: string, to: string, size: number) =>
  `<span class="pair">${formatIconUse({ ext: from, size })}${glyphUse('arrow-right', Math.round(size / 2))}${formatIconUse({ ext: to, size })}</span>`

/** a conversion's name: "HEIC to JPG" */
export const conversionName = (key: string, lang: KnowledgeLang) => {
  const { from, to } = conversionFormats(key)
  return fill(knowledgeStrings(lang).conversionLine, { from: upper(from), to: upper(to) })
}

/** an app's name with its page link when it has one */
export function appLink(slug: AppSlug, lang: KnowledgeLang, from: string): string {
  // a generated link: plain text while the app has no page
  const href = CONTENT.byId.has(`apps/${slug}`) ? appHref(slug, lang, from) : undefined
  const name = escapeHtml(APPS.nameOf(slug))
  return href ? `<a href="${href}">${name}</a>` : name
}

/** A conversion row: the pair, the conversion's name linked, and its line. */
export function conversionRow(page: PageEntry<'convert'>, lang: KnowledgeLang, current?: string): string {
  const { from, to } = conversionFormats(page.key)
  const name = escapeHtml(conversionName(page.key, lang))
  const href = `${lang === 'en' ? '' : `/${lang}`}/${page.id}`
  const link = page.id === current ? `<b>${name}</b>` : `<a href="${href}">${name}</a>`
  return `<li>${pair(from, to, 40)}<span class="what">${link}<span class="how">${escapeHtml(lineOf(page, lang))}</span></span></li>`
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
  if (!key) title = kind === 'apps' ? s.allApps : kind === 'formats' ? s.allFormats : kind === 'convert' ? s.allConversions : s.crumbKnowledge
  else if (kind === 'apps') {
    icon = appTileUse({ kind: key, size: 44 })
    title = APPS.nameOf(key as AppSlug)
  } else if (kind === 'formats') {
    icon = formatIconUse({ ext: key, size: 44 })
    title = upper(key)
  } else {
    const { from: a, to: b } = conversionFormats(key)
    icon = pair(a, b, 32)
    title = conversionName(key, lang)
  }
  const line = page ? lineOf(page, lang) : ''
  return `<li><a href="${href}">${icon}<b>${escapeHtml(title)}</b><span>${escapeHtml(line)}</span></a></li>`
}

/** a related list's ids: a format page may name bare format ids */
export const relatedIds = (ids: readonly string[]) =>
  ids.map((id) => (id.includes('/') || ['knowledge', 'apps', 'formats', 'convert'].includes(id) ? id : `formats/${id}`))

/** the questions of a page, shared answers resolved, as HTML */
export function faqItems(items: readonly FaqItem[], lang: KnowledgeLang, from: string) {
  const s = knowledgeStrings(lang)
  return items.map((item) => {
    if ('shared' in item) {
      const q = s[`shared_${item.shared}_q`]
      const a = s[`shared_${item.shared}_a`]
      return { q, a: html(a, lang, from), plain: a }
    }
    return { q: item.q, a: html(item.a, lang, from), plain: item.a }
  })
}

