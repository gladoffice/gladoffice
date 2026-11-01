// SPDX-License-Identifier: Apache-2.0
/**
 * Style descriptions (docs/spec/stylepick.md 7.2): two or three sentences per style, fetched as
 * static files in the briefs' 64 buckets, only in the languages they are written in.
 */
import { DATA_HASH } from '../engine/data-hash'
import { briefBucket } from './brief'

/** The languages descriptions are written in (English is the source). */
export const DESCRIPTION_LANGS = [
  'en',
  'fr',
  'zh',
  'de',
  'es',
  'ja',
  'ko',
  'pt',
  'it',
  'ru',
  'ar',
  'hi',
  'id',
  'vi',
  'th',
  'nl',
  'pl',
  'cs',
  'ms',
  'he',
] as const
export type DescriptionLang = (typeof DESCRIPTION_LANGS)[number]
/** The languages served: the written ones plus zh-TW, generated from zh. */
export const DESCRIPTION_SERVED = [...DESCRIPTION_LANGS, 'zh-TW'] as const

/**
 * `<hash>/describe/<lang>/<bucket>.json` (`{ [styleId]: text }`), or `undefined` for a language
 * without descriptions: the picker then shows none (never English in another language's UI).
 */
export const descriptionPath = (id: string, lang: string): string | undefined =>
  (DESCRIPTION_SERVED as readonly string[]).includes(lang)
    ? `${DATA_HASH}/describe/${lang}/${String(briefBucket(id)).padStart(2, '0')}.json`
    : undefined
