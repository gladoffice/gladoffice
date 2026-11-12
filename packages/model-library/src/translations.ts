// SPDX-License-Identifier: Apache-2.0
/**
 * The model library's names and tags in the interface language (docs/spec/scene3d.md, Model
 * library): `translations/<lang>.json`, each a chunk of its own fetched on first use, and the
 * catalogue localised with them. A name or tag without a translation stays English. No DOM.
 */
import type { ModelCatalogue, ModelEntry } from './catalogue'

/** one language's `translations/<lang>.json` */
export interface ModelTranslations {
  license?: string
  /** catalogue id → name */
  names: Record<string, string>
  /** catalogue id → hash of the English name the translation was made from */
  source?: Record<string, string>
  /** English tag → tag */
  tags: Record<string, string>
}

const files = import.meta.glob<ModelTranslations>(
  ['../translations/*.json', '!../translations/pending.json'],
  { import: 'default' },
)

const own = (record: Record<string, string> | undefined, key: string) =>
  record && Object.hasOwn(record, key) && record[key] ? record[key] : undefined

/**
 * The catalogue with each model's `name` and `tags` in the language of `translations`, the
 * English kept in `en`; the catalogue itself without translations.
 */
export function localise(
  catalogue: ModelCatalogue,
  translations: ModelTranslations | null | undefined,
): ModelCatalogue {
  if (!translations) return catalogue
  const models = catalogue.models.map((entry): ModelEntry => ({
    ...entry,
    name: own(translations.names, entry.id) ?? entry.name,
    tags: entry.tags.map((tag) => own(translations.tags, tag) ?? tag),
    en: { name: entry.name, tags: entry.tags },
  }))
  return { ...catalogue, models }
}

/**
 * The translations of `lang` (an interface language code: `fr`, `zh-TW`), or null for English,
 * a language without a file, a failed fetch, and outside Vite (the CLI bundle has no chunks).
 */
export async function loadTranslations(lang: string): Promise<ModelTranslations | null> {
  const load = files[`../translations/${lang}.json`]
  return load ? load().catch(() => null) : null
}
