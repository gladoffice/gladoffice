// SPDX-License-Identifier: MIT
// Types for translations-core.mjs (plain JavaScript, run by Node and bundled by the loader).

/** A template's text in one language (docs/spec/template-semantics.md, Translations). */
export interface TemplateTranslation {
  /** `<page id>/<element id>` → text, `…#alt` → image alternative, `…#<hash>` → table or chart word */
  texts: Record<string, string>
  /** a video template's caption cue id → the cue's text in this language */
  captions?: Record<string, string>
  /** a family where the element's own cannot draw the translation */
  fonts?: Record<string, string>
  /** a smaller font size where the translation does not fit at the original one */
  sizes?: Record<string, number>
  /** stacked vertical boxes whose Latin translation runs along the column, turned a quarter */
  turns?: string[]
  /** the template's name: generated (zh-TW), or translated where `i18n` has none (es, ja, ko) */
  name?: string
  /** the template's description and tags in this language: generated (zh-TW), or translated */
  description?: string
  tags?: string[]
  /** a post's words by page id: its author, category, tags and excerpt in this language */
  post?: Record<string, { author?: string; category?: string; tags?: string[]; excerpt?: string }>
  /** item key → hash of the source it was made from (never shipped in a shard) */
  source?: Record<string, string>
}

interface TemplateLike {
  name: string
  lang?: string
  i18n?: Record<string, { name?: string; description?: string; tags?: string[] }>
  pages: { id: string; elements: unknown[] }[]
}

export interface FontFamilies {
  [family: string]: { category: string; subsets: string[] }
}

export const TRANSLATED_LANGS: string[]
export const READER_LANGS: string[]
export const CATALOGUE_NAME_LANGS: string[]
export const SHARDS: number
export function shardOf(id: string): string
export function textElements(template: TemplateLike): {
  key: string
  field: 'text'
  el: { id: string; text: string; fontFamily: string; fontSize: number; [k: string]: unknown }
  page: { id: string }
}[]
export function translationElements(
  template: TemplateLike,
): (
  | ReturnType<typeof textElements>[number]
  | { key: string; field: 'alt'; el: { id: string; alt: string }; page: { id: string } }
)[]
/** The key prefix of a caption cue in jobs and source hashes. */
export const CUE_PREFIX: string
/** A video template's caption cues, each with its key `cue:<cue id>`. */
export function captionCues(template: object): {
  key: string
  cue: { id: string; start: number; end: number; text: string }
}[]
/** A translation's `captions` that name no cue of the template. */
export function captionProblems(template: object, translation: TemplateTranslation): string[]
/** Texts whose font cannot draw them, and sizes that are too small or of no text. */
export function drawProblems(
  template: object,
  translation: TemplateTranslation,
  lang: string,
  families: FontFamilies,
): string[]
/** One character per line, one at least CJK, in a box taller than wide. */
export function isStackedVertical(el: object): boolean
/** Whether a translation into `lang` may turn the box: Latin text in a stacked vertical box. */
export function canTurn(el: object, text: string, lang?: string): boolean
/** Turns the box a quarter about its centre: width and height swapped, rotation + 90°. */
export function turnQuarter(el: object): void
/** The nearest weight a family with `weights` has; one it can draw is kept. */
export function drawnWeight(weight: number, weights: readonly number[]): number
export function applyTranslation<T extends TemplateLike>(
  template: T,
  translation: TemplateTranslation,
  lang?: string,
  families?: Record<string, { weights: number[] }>,
): T
export function placeholders(text: string): string[]
export function hasLanguage(text: string): boolean
export const SHRINK_STEPS: number[]
export const MIN_SCALE: number
export function scaledSize(size: number, scale: number): number
export {
  FONT_MAP,
  LATIN_LANGS,
  mapFont,
  needsFont,
} from '../../artboard/src/template-rules/translation-fonts.mjs'
export function fontsFor(
  template: TemplateLike,
  texts: Record<string, string>,
  lang: string,
  families: FontFamilies,
  base?: Record<string, string>,
): Record<string, string>
/** The languages a template can be shown in: its own first, then its translations. */
export function templateLanguages(meta: { lang?: string; tr?: string[] }): string[]
export function isTraditionalChinese(
  text: string,
  toTraditional: (s: string) => string,
  toSimplified: (s: string) => string,
): boolean
export function isSimplifiedChinese(
  text: string,
  toTraditional: (s: string) => string,
  toSimplified: (s: string) => string,
): boolean
export function zhTwFromZh(
  template: TemplateLike,
  zh: TemplateTranslation,
  toTw: (s: string) => string,
  families: FontFamilies,
): TemplateTranslation
export function zhTwFromTemplate(
  template: TemplateLike,
  toTw: (s: string) => string,
  families: FontFamilies,
): TemplateTranslation | null
