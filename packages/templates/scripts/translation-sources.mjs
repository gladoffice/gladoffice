// SPDX-License-Identifier: MIT
/**
 * The source a template translation was made from (docs/spec/template-semantics.md,
 * Translations, Source hashes and stale translations). A translation file's `source`
 * maps each item it covers (text keys, and `name`, `description`, `tags`) to a short hash
 * of the source text; an item whose source changed since, or a text with language the
 * map does not name, is stale. zh-TW is generated from zh and is stale where zh is.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { TEMPLATES_ROOT, readTemplate, readTranslation } from './build-translations.mjs'
import { TRANSLATED_LANGS, hasLanguage, textElements } from './translations-core.mjs'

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

/**
 * `source` for a translation made from the template as it is now: every text with
 * language and every text the translation holds, then the metadata it holds.
 */
export function currentSource(template, translation) {
  const source = {}
  for (const { key, el } of textElements(template))
    if (hasLanguage(el.text) || typeof translation.texts?.[key] === 'string')
      source[key] = sourceHash(el.text)
  for (const key of META_KEYS)
    if (translation[key] !== undefined) source[key] = sourceHash(metaSource(template, key))
  return source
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
    if (typeof source[key] === 'string') {
      if (source[key] !== sourceHash(text)) out.push({ key, reason: 'changed' })
    } else if (needed) out.push({ key, reason: 'new' })
  }
  for (const { key, el } of textElements(template)) check(key, el.text, hasLanguage(el.text))
  for (const key of META_KEYS) check(key, metaSource(template, key), translation[key] !== undefined)
  return out
}

/**
 * Every stale item of the stored translations: `ids` (default every template with a
 * translation) in `langs` (default every translated language). `templates` may hand
 * over templates already read, by id.
 * @returns {{ id: string, lang: string, key: string, reason: 'changed' | 'new' }[]}
 */
export function staleTranslations({
  root = TEMPLATES_ROOT,
  ids = null,
  langs = TRANSLATED_LANGS,
  templates = new Map(),
} = {}) {
  const out = []
  const read = (id) => {
    if (!templates.has(id)) templates.set(id, readTemplate(id, root))
    return templates.get(id)
  }
  for (const lang of langs) {
    const dir = join(root, 'translations', lang)
    if (!existsSync(dir)) continue
    const stored = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -'.json'.length))
    const wanted = ids ? new Set(ids) : null
    for (const id of stored.sort()) {
      if (wanted && !wanted.has(id)) continue
      if (!existsSync(join(root, 'templates', `${id}.json`))) continue
      for (const item of staleItems(read(id), readTranslation(lang, id, root)))
        out.push({ id, lang, ...item })
    }
  }
  return out
}

/** Stale items counted by language, every language listed. */
export function staleCounts(items, langs = TRANSLATED_LANGS) {
  const counts = Object.fromEntries(langs.map((lang) => [lang, 0]))
  for (const { lang } of items) counts[lang] = (counts[lang] ?? 0) + 1
  return counts
}
