// SPDX-License-Identifier: Apache-2.0
/**
 * Style prompt translations (docs/spec/stylepick.md 8.1, Style data translations): which
 * fields each language translates, the hash of the English each translation was made from,
 * what is missing or stale, and the checks a translation passes before it is merged. Pure
 * functions; `translate.ts` reads and writes the files.
 */
import { createHash } from 'node:crypto'
import { cjkSpacing } from '../../../../tools/cjk-typography.mjs'
import { DATA_ONLY_LANGS, type DataLang } from '../../src/core/i18n'
import type { Fragment } from '../../src/core/fragments'
import { fieldOf, type FragmentField } from '../lib/fragments'

/** A short hash of a source text: the first 8 hex digits of its SHA-256 (as template translations). */
export const sourceHash = (text: string) =>
  createHash('sha256').update(text).digest('hex').slice(0, 8)

/** the fields of each fragment dimension a style prompt uses, translated in a data-only language */
export const DATA_FIELDS: Record<string, FragmentField[]> = {
  style: ['summary', 'how', 'accent', 'avoid', 'prompt'],
  temperament: ['copyVoice'],
  layout: ['name', 'howToUse'],
  density: ['name', 'summary'],
}

const isDataOnly = (lang: DataLang) => (DATA_ONLY_LANGS as readonly string[]).includes(lang)

/** the fields a language translates in a dimension: the authored ones only the image pattern */
export const fieldsFor = (lang: DataLang, dim: string): FragmentField[] =>
  isDataOnly(lang) ? (DATA_FIELDS[dim] ?? []) : dim === 'style' ? ['prompt'] : []

/** the image pattern as a translator sees it: without the backticks it is stored in */
export const plain = (field: FragmentField, text: string) =>
  field === 'prompt' ? text.replace(/^`|`$/g, '').trim() : text

/** One fragment to translate: its English fields and their hashes. */
export interface Unit {
  /** `<dimension>/<id>` */
  id: string
  en: Record<string, string>
  source: Record<string, string>
}

/** a translated field's state: `stale` when its English changed since it was translated */
export type FieldState = 'done' | 'missing' | 'stale'

export function fieldState(
  own: Fragment | undefined,
  field: FragmentField,
  english: string,
): FieldState {
  const hash = own?.source?.[field]
  if (!hash) return 'missing'
  return hash === sourceHash(english) && fieldOf(own, field) ? 'done' : 'stale'
}

/**
 * The fragments a language still needs (missing or stale fields only), keyed as the
 * fragments are (`<lang>/<dim>/<id>`), in dimension order, small dimensions first.
 */
export function pendingUnits(map: Map<string, Fragment>, lang: DataLang): Unit[] {
  const out: Unit[] = []
  for (const dim of ['density', 'layout', 'temperament', 'style']) {
    const fields = fieldsFor(lang, dim)
    if (!fields.length) continue
    const ids = [...map.keys()]
      .filter((k) => k.startsWith(`en/${dim}/`))
      .map((k) => k.slice(`en/${dim}/`.length))
      .sort()
    for (const id of ids) {
      const en = map.get(`en/${dim}/${id}`)!
      const own = map.get(`${lang}/${dim}/${id}`)
      const unit: Unit = { id: `${dim}/${id}`, en: {}, source: {} }
      for (const field of fields) {
        const english = plain(field, fieldOf(en, field))
        if (!english || fieldState(own, field, english) === 'done') continue
        unit.en[field] = english
        unit.source[field] = sourceHash(english)
      }
      if (Object.keys(unit.en).length) out.push(unit)
    }
  }
  return out
}

/** Every stale field of a language: its English changed after it was translated. */
export function staleFields(map: Map<string, Fragment>, lang: DataLang): string[] {
  const out: string[] = []
  for (const [key, own] of map) {
    if (!key.startsWith(`${lang}/`) || !own.source) continue
    const [, dim, id] = key.split('/')
    const en = map.get(`en/${dim}/${id}`)
    for (const field of Object.keys(own.source) as FragmentField[])
      if (!en || fieldState(own, field, plain(field, fieldOf(en, field))) === 'stale')
        out.push(`${dim}/${id}#${field}`)
  }
  return out.sort()
}

/** Languages written in a script of their own: a translation must use it. */
const SCRIPTS: Partial<Record<string, RegExp>> = {
  zh: /\p{Script=Han}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
  ko: /\p{Script=Hangul}/u,
  ru: /\p{Script=Cyrillic}/u,
  ar: /\p{Script=Arabic}/u,
  hi: /\p{Script=Devanagari}/u,
  th: /\p{Script=Thai}/u,
  he: /\p{Script=Hebrew}/u,
}
// Words common in English and absent from the other languages' running text.
const ENGLISH =
  /^(?:the|and|with|that|this|from|your|without|into|each|when|which|should|their|its)$/i

/** a text a translator left (largely) in English */
function readsAsEnglish(text: string): boolean {
  const words = text
    .replace(/`[^`]*`/g, ' ')
    .split(/[^\p{L}']+/u)
    .filter(Boolean)
  if (words.length < 10) return false
  return words.filter((w) => ENGLISH.test(w)).length / words.length > 0.05
}

/** one pattern for font family names (longest first), for `checkTranslation` */
export const familyPattern = (families: readonly string[]) =>
  new RegExp(
    `\\b(?:${[...families]
      .sort((a, b) => b.length - a.length)
      .map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|')})\\b`,
    'g',
  )

const count = (text: string, re: RegExp) => (text.match(re) ?? []).length
const tokens = (text: string, re: RegExp) => [...(text.match(re) ?? [])].sort()

/**
 * A translation as it is stored: trimmed, and for Chinese and Japanese without spaces between
 * CJK and Latin text (docs/spec/i18n.md, Chinese and Japanese typography).
 */
export function normalise(lang: string, text: string): string {
  const t = text.trim()
  return lang === 'zh' || lang === 'ja' ? (cjkSpacing(t) as string) : t
}

/**
 * What is wrong with a translated field, or [] when it may be merged: not empty; the same
 * `{placeholders}`, `{subject}` exactly once in an image pattern; not left in English; the
 * English's hex colours, font family names, code spans and addresses unchanged; the same line
 * count for a multi-line text; nothing that would break a fragment file.
 */
export function checkTranslation(
  lang: string,
  field: string,
  english: string,
  text: unknown,
  families: RegExp | null = null,
): string[] {
  if (typeof text !== 'string' || !text.trim()) return ['empty']
  const errs: string[] = []
  const placeholders = /\{[A-Za-z]+\}/g
  if (tokens(text, placeholders).join() !== tokens(english, placeholders).join())
    errs.push(`placeholders differ from the English (${tokens(english, placeholders).join(' ')})`)
  if (field === 'prompt' && count(text, /\{subject\}/g) !== 1)
    errs.push('{subject} must appear exactly once')
  if (english.length >= 20 && text.trim() === english.trim()) errs.push('left in English')
  else if (readsAsEnglish(text)) errs.push('reads as English')
  const script = SCRIPTS[lang]
  if (script && /\p{L}{3}/u.test(english) && !script.test(text))
    errs.push(`not written in ${lang}'s script`)
  const lower = text.toLowerCase()
  for (const hex of english.match(/#[0-9A-Fa-f]{6}\b/g) ?? [])
    if (!lower.includes(hex.toLowerCase())) errs.push(`colour ${hex} missing`)
  for (const family of new Set(families ? english.match(families) : []))
    if (!text.includes(family)) errs.push(`font family ${family} changed or missing`)
  for (const code of english.match(/`[^`\n]+`/g) ?? [])
    if (!text.includes(code)) errs.push(`code span ${code} changed or missing`)
  for (const url of english.match(/https?:\/\/[^\s)>"'`]+/g) ?? [])
    if (!text.includes(url)) errs.push(`address ${url} changed or missing`)
  // compared without a trailing newline, which the merge trims from the translation
  const lines = (t: string) => count(t.trimEnd(), /\n/g) + 1
  if (english.includes('\n') && lines(text) !== lines(english))
    errs.push(`${lines(english)} lines expected, got ${lines(text)}`)
  if (!english.includes('\n') && text.includes('\n')) errs.push('line break in a one-line text')
  if (/^(?:## |---)/m.test(text) && !/^(?:## |---)/m.test(english))
    errs.push('a line starts with "## " or "---"')
  return errs
}
