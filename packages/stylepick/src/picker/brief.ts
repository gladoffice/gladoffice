// SPDX-License-Identifier: Apache-2.0
/**
 * Style briefs for the AI (docs/spec/stylepick.md 8), fetched as static files in 32 buckets;
 * the descriptions and the prompt data share the bucket of a style.
 */
import { DATA_HASH } from '../engine/data-hash'
import { fnv1a } from '../hash'

/** The languages briefs are written in; others get English and a note. */
export const BRIEF_LANGS = ['en', 'zh', 'fr', 'es', 'ja', 'ko'] as const
const NOTE = "Answer in the user's language."
export const BRIEF_BUCKETS = 32

const briefLang = (lang: string) => BRIEF_LANGS.find((data) => data === lang) ?? 'en'
export const briefBucket = (id: string) => fnv1a(id) % BRIEF_BUCKETS

/** `<hash>/brief/<lang>/<bucket>.json`: `{ [styleId]: text }` for the styles in that bucket. */
export const briefPath = (id: string, lang: string) =>
  `${DATA_HASH}/brief/${briefLang(lang)}/${String(briefBucket(id)).padStart(2, '0')}.json`

/** The brief from a fetched bucket file; other languages get English plus the note. */
export function styleBrief(file: Record<string, string>, id: string, lang: string): string {
  const text = file[id] ?? ''
  return briefLang(lang) === lang || !text ? text : `${text}\n\n${NOTE}`
}

/** Reads a file of stylepick's static data folder by its path there (JSON, parsed). */
export type ReadData = (path: string) => Promise<unknown>

/** one brief bucket: style id → brief text */
type BriefFile = Record<string, string>

/** a style's brief for a user of `lang` (any language) */
type StyleBriefs = (style: string, lang: string) => Promise<string>

/**
 * The briefs over `read` (stylepick's static data folder), each bucket read once (a failed
 * read is tried again next time); rejects when a brief is missing.
 */
export function createBriefs(read: ReadData): StyleBriefs {
  const files = new Map<string, Promise<BriefFile>>()
  const get = (path: string) => {
    let pending = files.get(path)
    if (!pending) {
      pending = read(path) as Promise<BriefFile>
      files.set(path, pending)
      pending.catch(() => files.delete(path))
    }
    return pending
  }
  return async (style, lang) => {
    const path = briefPath(style, lang)
    const text = styleBrief(await get(path), style, lang)
    if (!text) throw new Error(`${path}: no brief for ${style}`)
    return text
  }
}
