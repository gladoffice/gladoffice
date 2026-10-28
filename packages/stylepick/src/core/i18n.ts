// SPDX-License-Identifier: Apache-2.0
/**
 * Languages of the style briefs (fragments) and of the profile compiler. The interface
 * languages of GladOffice live in @gladoffice/i18n; these are the languages the style
 * data is written in. zh-TW is generated elsewhere and never stored here.
 */

/** Languages the compiler writes STYLE.md in with its own strings. */
export const LANGS = ['en', 'zh', 'fr'] as const
export type Lang = (typeof LANGS)[number]

/** The language fragments are authored in; its files carry the front matter. */
export const SOURCE_LANG: Lang = 'en'

/** Further fragment languages. */
export const PROMPT_ONLY_LANGS = ['es', 'ja', 'ko'] as const
export type PromptOnlyLang = (typeof PROMPT_ONLY_LANGS)[number]
export const PROMPT_LANGS = [...LANGS, ...PROMPT_ONLY_LANGS] as const
export type PromptLang = (typeof PROMPT_LANGS)[number]

/** @alias widened to Lang[] */
export const AUTHORED_LANGS: readonly Lang[] = LANGS
/** @alias widened to PromptLang[] */
export const AUTHORED_PROMPT_LANGS: readonly PromptLang[] = PROMPT_LANGS

/** Every stored language is authored; kept so moved code reads the same. */
export function contentLanguage(lang: PromptLang): PromptLang {
  return lang
}

export function isLang(v: unknown): v is Lang {
  return typeof v === 'string' && (LANGS as readonly string[]).includes(v)
}

export function isPromptLang(v: unknown): v is PromptLang {
  return typeof v === 'string' && (PROMPT_LANGS as readonly string[]).includes(v)
}
