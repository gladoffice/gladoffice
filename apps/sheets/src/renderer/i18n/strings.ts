// SPDX-License-Identifier: Apache-2.0
import { format, platformShortcuts, type Lang, type Params } from '@gladoffice/i18n'
import { en as aiEn } from './ai/en'
import { en as appEn } from './app/en'
import { en as dialogsEn } from './dialogs/en'
import type { zh as aiZh } from './ai/zh'
import type { zh as dialogsZh } from './dialogs/zh'

/**
 * The Sheets dictionaries. Existing shards declare
 * `satisfies Record<keyof typeof zh, string>`, so a missing translated key is a type error.
 * New app keys can remain English pending translation, using the lookup fallback.
 * English is bundled; every other language is its own chunk, loaded on demand
 * (editors.md, Sheets chrome, First open).
 */
export type StringKey = keyof typeof appEn | keyof typeof dialogsZh | keyof typeof aiZh
export type SheetsStrings = Record<StringKey, string>

type Shard = Record<string, SheetsStrings>
const SHARDS = {
  app: import.meta.glob<Shard>(['./app/*.ts', '!./app/en.ts']),
  dialogs: import.meta.glob<Shard>(['./dialogs/*.ts', '!./dialogs/en.ts']),
  ai: import.meta.glob<Shard>(['./ai/*.ts', '!./ai/en.ts']),
}

export const englishStrings: SheetsStrings = { ...appEn, ...dialogsEn, ...aiEn }
const loaded: Partial<Record<Lang, SheetsStrings>> = { en: englishStrings }
const loading = new Map<Lang, Promise<void>>()

async function shard(part: keyof typeof SHARDS, lang: Lang): Promise<SheetsStrings> {
  const load = SHARDS[part][`./${part}/${lang}.ts`]
  if (!load) throw new Error(`No Sheets ${part} dictionary for ${lang}`)
  // each shard exports one dictionary named after its language (zh-TW as zhTW)
  return (await load())[lang === 'zh-TW' ? 'zhTW' : lang]!
}

/** Loads a language's dictionaries once; a failed load can be retried. */
export function loadSheetsStrings(lang: Lang): Promise<void> {
  if (loaded[lang]) return Promise.resolve()
  let pending = loading.get(lang)
  if (!pending) {
    pending = Promise.all([shard('app', lang), shard('dialogs', lang), shard('ai', lang)])
      .then(([app, dialogs, ai]) => {
        loaded[lang] = { ...app, ...dialogs, ...ai }
      })
      .finally(() => loading.delete(lang))
    loading.set(lang, pending)
  }
  return pending
}

export const isSheetsKey = (key: string): key is StringKey => key in englishStrings

/** A label in a loaded language; English while a language has not loaded. */
export function translateSheets(lang: Lang, key: StringKey, params?: Params): string {
  const text = loaded[lang]?.[key] ?? englishStrings[key] ?? String(key)
  return format(platformShortcuts(text, lang), params)
}
