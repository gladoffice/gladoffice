// SPDX-License-Identifier: Apache-2.0
/**
 * Search keywords for styles and synonyms for the 16 tag poles (DECISIONS B42), stored apart
 * from `styles.json` in `data/keywords/<lang>.json`. English is the master list; every
 * other authored prompt language translates it item by item (`tr`, same order and count) and
 * may add up to five words of its own (`extra`). Traditional Chinese is converted from `zh`.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { readJson } from './data'
import {
  AUTHORED_PROMPT_LANGS,
  SOURCE_LANG,
  contentLanguage,
  type PromptLang,
} from '../../src/core/i18n'

export const KEYWORD_DIR = 'data/keywords'
export type Translated = { tr: string[]; extra: string[] }
export interface KeywordFile<E = string[] | Translated> {
  tags: Record<string, E>
  styles: Record<string, E>
}

export const words = (e: string[] | Translated | undefined): string[] =>
  !e ? [] : Array.isArray(e) ? e : [...e.tr, ...e.extra]

const path = (root: string, lang: string) => join(root, KEYWORD_DIR, `${lang}.json`)

/** Keywords for one language, or null before the data exists. */
export function loadKeywords(lang: PromptLang, root: string): KeywordFile | null {
  const source = contentLanguage(lang)
  if (!existsSync(path(root, source))) return null
  const file = readJson<KeywordFile>(`${KEYWORD_DIR}/${source}.json`, root)
  return file
}

const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}'
const CJK_SPACE = new RegExp(`[${CJK}] [A-Za-z0-9]|[A-Za-z0-9] [${CJK}]`, 'u')

/** Every style and tag has keywords in every authored prompt language, aligned with English. */
export function checkKeywords(
  root: string,
  styleIds: string[],
  tagIds: string[],
  err: (where: string, message: string) => void,
): void {
  if (!existsSync(path(root, SOURCE_LANG)))
    return err(`${KEYWORD_DIR}/${SOURCE_LANG}.json`, 'missing: the English keyword list')
  const en = readJson<KeywordFile<string[]>>(`${KEYWORD_DIR}/${SOURCE_LANG}.json`, root)
  const list = (where: string, ws: unknown, min: number, max: number, lang: string) => {
    if (!Array.isArray(ws) || ws.length < min || ws.length > max)
      return err(where, `needs ${min}–${max} words`)
    const seen = new Set<string>()
    for (const w of ws) {
      if (typeof w !== 'string' || !w.trim() || w !== w.trim() || w.length > 40)
        err(where, `bad word ${JSON.stringify(w)}`)
      else if (seen.has(w.toLowerCase())) err(where, `duplicate ${w}`)
      else if ((lang === 'zh' || lang === 'ja') && CJK_SPACE.test(w))
        err(where, `space between CJK and Latin in ${w} (B32)`)
      seen.add(String(w).toLowerCase())
    }
  }
  const sections = [
    ['styles', styleIds, 10, 20],
    ['tags', tagIds, 2, 8],
  ] as const
  for (const [key, ids, min, max] of sections) {
    const where = (id: string) => `${KEYWORD_DIR}/en.json ${key}.${id}`
    for (const id of ids) list(where(id), en[key]?.[id], min, max, SOURCE_LANG)
    for (const id of Object.keys(en[key] ?? {})) if (!ids.includes(id)) err(where(id), 'no such id')
  }
  for (const lang of AUTHORED_PROMPT_LANGS.filter((l) => l !== SOURCE_LANG)) {
    const file = `${KEYWORD_DIR}/${lang}.json`
    if (!existsSync(join(root, file))) {
      err(file, 'missing')
      continue
    }
    const t = readJson<KeywordFile<Translated>>(file, root)
    for (const [key, ids] of sections) {
      for (const id of ids) {
        const where = `${file} ${key}.${id}`
        const e = t[key]?.[id]
        const n = en[key]?.[id]?.length ?? 0
        if (!e) {
          err(where, 'missing')
          continue
        }
        if (e.tr?.length !== n) err(where, `tr has ${e.tr?.length} words, en has ${n}`)
        list(where, words(e), n, n + 5, lang)
      }
      for (const id of Object.keys(t[key] ?? {}))
        if (!ids.includes(id)) err(`${file} ${key}.${id}`, 'no such id')
    }
  }
}
