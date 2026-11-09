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
