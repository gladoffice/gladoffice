// SPDX-License-Identifier: MIT
/**
 * The source a template translation was made from (docs/spec/template-semantics.md,
 * Translations, Source hashes and stale translations). A translation file's `source`
 * maps each item it covers (text keys, caption cues as `cue:<cue id>`, and `name`,
 * `description`, `tags`) to a short hash
 * of the source text; an item whose source changed since, or a text with language the
 * map does not name, is stale. zh-TW is generated from zh and is stale where zh is. The
 * metadata a template carries in its own `i18n` records its source in the entry
 * (`i18n.<lang>.source`) and is reported as `i18n.name`, `i18n.description`, `i18n.tags`.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT, readTemplate, readTranslation } from './build-translations.mjs'
import {
  TRANSLATED_LANGS,
  captionCues,
  hasLanguage,
  translationElements,
} from './translations-core.mjs'
import { isFooterCredit } from './footer-credit-core.mjs'

/** Catalogue metadata a translation file may hold, after its text keys. */
export const META_KEYS = ['name', 'description', 'tags']

/** A short hash of a source text: the first 8 hex digits of its SHA-256. */
export function sourceHash(text) {
  return createHash('sha256').update(String(text)).digest('hex').slice(0, 8)
}

/** The template's English `name`, `description` or `tags` (one per line) as a source text. */
export function metaSource(template, key) {
  if (key === 'tags') return (template.tags ?? []).join('\n')
  return template[key] ?? ''
}

/** The key prefix of the metadata items of a template's own `i18n` in stale lists and jobs. */
export const I18N_PREFIX = 'i18n.'

/** A value still pending translation (template-semantics.md, Pending catalogue metadata). */
export const pending = (value) =>
  (Array.isArray(value) ? value : [value]).some(
    (v) => typeof v === 'string' && v.startsWith('EN: '),
  )

/** The metadata keys an `i18n` entry holds as translations: placeholders left out. */
export function i18nKeys(entry) {
  return META_KEYS.filter((key) => entry?.[key] !== undefined && !pending(entry[key]))
}

/** The languages of a template's `i18n` that translate its English: all but `en`. */
export function i18nLangs(template) {
  return Object.keys(template.i18n ?? {}).filter((lang) => lang !== 'en')
}

/** `source` for the template's `i18n.<lang>` made from the template as it is now. */
export function currentI18nSource(template, lang) {
  const entry = template.i18n?.[lang]
  return Object.fromEntries(
    i18nKeys(entry).map((key) => [key, sourceHash(metaSource(template, key))]),
  )
}

/**
 * The stale metadata items of the template's `i18n.<lang>` (keys `i18n.name` …):
 * `changed` where the entry's hash is not the English's now, `new` where it has none.
 * @returns {{ key: string, reason: 'changed' | 'new' }[]}
 */
export function staleI18nItems(template, lang) {
  if (lang === 'en') return []
  const entry = template.i18n?.[lang]
  const source = entry?.source ?? {}
  /** @type {{ key: string, reason: 'changed' | 'new' }[]} */
  const out = []
  for (const key of i18nKeys(entry)) {
    if (typeof source[key] !== 'string') out.push({ key: I18N_PREFIX + key, reason: 'new' })
    else if (source[key] !== sourceHash(metaSource(template, key)))
      out.push({ key: I18N_PREFIX + key, reason: 'changed' })
  }
  return out
}

/**
 * `source` for a translation made from the template as it is now: every text with
 * language and every text the translation holds, then the metadata it holds.
 * An image alternative without a stored translation still needs a job.
 */
export function currentSource(template, translation) {
  /** @type {Record<string, string>} */
  const source = {}
  for (const { key, el, field } of translationElements(template))
    if ((field === 'text' && hasLanguage(el.text)) || typeof translation.texts?.[key] === 'string')
      source[key] = sourceHash(el[field])
  for (const { key, cue } of captionCues(template))
    if (hasLanguage(cue.text) || typeof translation.captions?.[cue.id] === 'string')
      source[key] = sourceHash(cue.text)
  for (const key of META_KEYS)
    if (translation[key] !== undefined) source[key] = sourceHash(metaSource(template, key))
  return source
}

function staleReason(text, hash, needed) {
  if (typeof hash === 'string') return hash === sourceHash(text) ? undefined : 'changed'
  if (needed) return 'new'
}

/**
 * The stale items of one translation, in the template's order: `changed` where the
 * recorded hash is not the source's now, `new` where a text with language (or the
 * metadata the file holds) has none. A recorded key whose element is gone is not stale.
 * @returns {{ key: string, reason: 'changed' | 'new' }[]}
 */
export function staleItems(template, translation) {
  const source = translation.source ?? {}
  const out = []
  const check = (key, text, needed) => {
    const reason = staleReason(text, source[key], needed)
    if (reason) out.push({ key, reason })
  }
  for (const { key, el, field } of translationElements(template))
    if (!isFooterCredit(el)) check(key, el[field], field === 'alt' || hasLanguage(el.text))
  for (const { key, cue } of captionCues(template)) check(key, cue.text, hasLanguage(cue.text))
  for (const key of META_KEYS) check(key, metaSource(template, key), translation[key] !== undefined)
  return out
}

/** Counts missing template translations and image alternatives still to translate. */
export function translationCoverage(needed, translated, lang, root) {
  let missing = 0
  let pendingAlt = 0
  for (const template of needed) {
    const alts = translationElements(template).filter(({ field }) => field === 'alt')
    if (!translated.has(template.id)) {
      missing++
      pendingAlt += alts.length
    } else if (alts.length) {
      const source = readTranslation(lang, template.id, root)?.source ?? {}
      for (const { key, el } of alts) if (staleReason(el.alt, source[key], true)) pendingAlt++
    }
  }
  return { missing, pendingAlt }
}

/**
 * Every stale item of the stored translations and of the templates' `i18n`: `ids` (default
 * every template) in `langs` (default every translated language, and every language an
 * `i18n` holds), ordered by language (the translated ones first), then template.
 * `templates` may hand over templates already read, by id.
 * @param {{ root?: string, ids?: string[] | null, langs?: string[] | null, templates?: Map<string, any> }} [options]
 * @returns {{ id: string, lang: string, key: string, reason: 'changed' | 'new' }[]}
 */
export function staleTranslations({
  root = TEMPLATES_ROOT,
  ids = null,
  langs = null,
  templates = new Map(),
} = {}) {
  const out = []
  const read = (id) => {
    if (!templates.has(id)) templates.set(id, readTemplate(id, root))
    return templates.get(id)
  }
  const wanted = ids ? new Set(ids) : null
  for (const lang of langs ?? TRANSLATED_LANGS) {
    const dir = join(root, 'translations', lang)
    if (!existsSync(dir)) continue
    const stored = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -'.json'.length))
    for (const id of stored.sort()) {
      if (wanted && !wanted.has(id)) continue
      if (!existsSync(join(root, 'templates', `${id}.json`))) continue
      for (const item of staleItems(read(id), readTranslation(lang, id, root)))
        out.push({ id, lang, ...item })
    }
  }
  const all =
    ids ??
    readdirSync(join(root, 'templates'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -'.json'.length))
  for (const id of [...all].sort()) {
    if (!existsSync(join(root, 'templates', `${id}.json`))) continue
    const template = read(id)
    for (const lang of i18nLangs(template))
      if (!langs || langs.includes(lang))
        for (const item of staleI18nItems(template, lang)) out.push({ id, lang, ...item })
  }
  const rank = (lang) => {
    const i = TRANSLATED_LANGS.indexOf(lang)
    return i < 0 ? TRANSLATED_LANGS.length : i
  }
  // stable: a template's own items keep their order, the translation file's first
  return out.sort(
    (a, b) =>
      rank(a.lang) - rank(b.lang) ||
      (a.lang < b.lang ? -1 : a.lang > b.lang ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
}

/** Stale items counted by language, every language listed. */
export function staleCounts(items, langs = TRANSLATED_LANGS) {
  const counts = Object.fromEntries(langs.map((lang) => [lang, 0]))
  for (const { lang } of items) counts[lang] = (counts[lang] ?? 0) + 1
  return counts
}
