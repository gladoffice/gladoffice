// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/stylepick/prompt`: a style's prompt for an AI that makes something in the style
 * (docs/spec/stylepick.md 8.1). The app fetches `promptPath(id, lang)` and awaits `stylePrompt`.
 * English is part of this module; each other language's strings load on demand, in a chunk
 * of their own (quality.md, Budgets: stylepick prompt).
 */
import { DATA_LANGS } from '../core/i18n'
import { DATA_HASH } from '../engine/data-hash'
import { briefBucket, type ReadData } from '../picker/brief'
import { composeDesignMd } from './design-md'
import { PROMPT_EN } from './strings'
import type { CheckStrings, StyleFields } from './style-fields'
import {
  composePrompt,
  examplesSection,
  guideSection,
  type PromptExample,
  type PromptGuide,
  type PromptFamily,
  type PromptFontOptions,
  type PromptKind,
  type PromptScript,
  type PromptPurpose,
  type PromptStrings,
  type StylePromptData,
  type VideoStrings,
} from './style-prompt'

export type {
  FontSource,
  PageKind,
  PromptExample,
  PromptGuide,
  PromptKind,
  PromptPurpose,
  StylePromptData,
} from './style-prompt'

/** each prompt language's own strings, English at once and the others on demand */
const STRINGS: Partial<Record<string, () => Promise<PromptStrings>>> = {
  en: async () => PROMPT_EN,
  fr: () => import('./strings-fr').then((m) => m.PROMPT_FR),
  zh: () => import('./strings-zh').then((m) => m.PROMPT_ZH),
  // Generated from strings-zh.ts; the converter keeps the PROMPT_ZH export name.
  'zh-TW': () => import('./strings-zh-TW').then((m) => m.PROMPT_ZH),
  de: () => import('./strings-de').then((m) => m.PROMPT_DE),
  es: () => import('./strings-es').then((m) => m.PROMPT_ES),
  ja: () => import('./strings-ja').then((m) => m.PROMPT_JA),
  ko: () => import('./strings-ko').then((m) => m.PROMPT_KO),
  pt: () => import('./strings-pt').then((m) => m.PROMPT_PT),
  it: () => import('./strings-it').then((m) => m.PROMPT_IT),
  ru: () => import('./strings-ru').then((m) => m.PROMPT_RU),
  ar: () => import('./strings-ar').then((m) => m.PROMPT_AR),
  hi: () => import('./strings-hi').then((m) => m.PROMPT_HI),
  id: () => import('./strings-id').then((m) => m.PROMPT_ID),
  vi: () => import('./strings-vi').then((m) => m.PROMPT_VI),
  th: () => import('./strings-th').then((m) => m.PROMPT_TH),
  nl: () => import('./strings-nl').then((m) => m.PROMPT_NL),
  pl: () => import('./strings-pl').then((m) => m.PROMPT_PL),
  cs: () => import('./strings-cs').then((m) => m.PROMPT_CS),
  ms: () => import('./strings-ms').then((m) => m.PROMPT_MS),
  he: () => import('./strings-he').then((m) => m.PROMPT_HE),
}
// Prompt text covers every site language, and so does style data (8.1, Style data translations).
export const PROMPT_LANGS = Object.keys(STRINGS)

/** The languages with prompt data buckets: every site language, zh-TW converted from zh. */
export const PROMPT_DATA_LANGS: readonly string[] = [...DATA_LANGS, 'zh-TW']
/** The data bucket language of a prompt language: its own, English for an unknown code. */
export const promptDataLang = (lang: string) => (PROMPT_DATA_LANGS.includes(lang) ? lang : 'en')

/** A prompt language's own strings, as written; undefined for a language without them. */
export const ownPromptStrings = (lang: string): Promise<PromptStrings | undefined> =>
  STRINGS[lang]?.() ?? Promise.resolve(undefined)

/** `<hash>/prompt/<lang>/<bucket>.json`: `{ [styleId]: StylePromptData }` for that bucket. */
export const promptPath = (id: string, lang: string) =>
  `${DATA_HASH}/prompt/${promptDataLang(lang)}/${String(briefBucket(id)).padStart(2, '0')}.json`

/**
 * `<hash>/fields/<bucket>.json`: `{ [styleId]: StyleFields }`, the numeric prompt fields of the
 * bucket's styles, the same in every language, so the language buckets never carry them
 * (8.1, Prompt fields). A style without fields is absent.
 */
export const fieldsPath = (id: string) =>
  `${DATA_HASH}/fields/${String(briefBucket(id)).padStart(2, '0')}.json`

/**
 * `<hash>/never/<lang>/<bucket>.json`: `{ [styleId]: string[] }`, the bucket's never lists as
 * the final check's sentences in that data language (4.5; 8.1, Final check), outside the
 * language buckets so those keep their size. A style without a list is absent.
 */
export const neverSentencesPath = (id: string, lang: string) =>
  `${DATA_HASH}/never/${promptDataLang(lang)}/${String(briefBucket(id)).padStart(2, '0')}.json`

/** The prompt from a fetched bucket file; '' for a style the file does not hold. */
export async function stylePrompt(
  file: Record<string, StylePromptData>,
  id: string,
  o: {
    lang: string
    purpose: PromptPurpose
    kind?: PromptKind
    plan?: boolean
    length?: 'short' | 'full'
    examples?: PromptExample[]
    /** a Fonts section; a user prompt names the CJK faces of its own language only */
    fonts?: PromptFontOptions
    /** the design text a full user prompt ends with, in English (DESIGN_GUIDE or DESIGN_RULES) */
    guide?: PromptGuide
    /** the video motion guide a video prompt ends with (VIDEO_MOTION_NEUTRAL; 8.1, Video) */
    motion?: PromptGuide
  },
): Promise<string> {
  const data = file[id]
  if (!data) return ''
  const strings = await promptStrings(o.lang)
  if (o.kind === 'designmd') {
    // a user prompt whatever the purpose; its Typography always links the fonts (8.1, DESIGN.md)
    const fonts = { scripts: fontScripts(o.lang, 'user'), ...(o.fonts ?? { source: 'gladoffice' }) }
    return composeDesignMd(data, strings, { ...o, fonts })
  }
  const fonts = o.fonts && { scripts: fontScripts(o.lang, o.purpose), ...o.fonts }
  // a video names the style's subject by its family, from one shared table (8.1, Video)
  const styled =
    o.kind === 'video'
      ? { ...data, family: familyIn((await import('./families')).FAMILY_STYLES, id) }
      : data
  return composePrompt(styled, strings, { ...o, kind: o.kind, ...(fonts ? { fonts } : {}) })
}

/** a style's family in the shared table (`families.ts`), undefined for an unknown style */
export const familyIn = (table: Record<string, string>, id: string): PromptFamily | undefined =>
  Object.keys(table).find((f) => ` ${table[f]} `.includes(` ${id} `)) as PromptFamily | undefined

/** the CJK scripts a prompt names faces for: its own language's in a user prompt, else all three */
function fontScripts(lang: string, purpose: PromptPurpose): PromptScript[] {
  if (purpose !== 'user') return ['zh', 'ja', 'ko']
  const own = lang.split('-')[0]
  return own === 'zh' || own === 'ja' || own === 'ko' ? [own] : []
}

/** a language's prompt strings: its own, else English with an "answer in" line; English example labels where it has none */
async function promptStrings(lang: string): Promise<PromptStrings> {
  const own = await ownPromptStrings(lang)
  const strings = own ?? { ...PROMPT_EN, answerIn: "Answer in the user's language." }
  return {
    ...strings,
    examples: strings.examples ?? PROMPT_EN.examples,
    fonts: strings.fonts ?? PROMPT_EN.fonts,
    video: videoWords(strings.video),
    check: knownCheck(complete(strings.check, PROMPT_EN.check!)),
  }
}

/** the look-and-fix lines of every check block in use, which `withGuide` drops (8.1, Final check) */
const PREVIEWS = new Set([PROMPT_EN.check!.preview])
const knownCheck = (c: CheckStrings) => (PREVIEWS.add(c.preview), c)

/** every key of `en`, nested ones too, has a value in `own` */
const covers = (en: unknown, own: unknown): boolean =>
  en && typeof en === 'object'
    ? !!own &&
      typeof own === 'object' &&
      Object.keys(en).every((key) =>
        covers((en as Record<string, unknown>)[key], (own as Record<string, unknown>)[key]),
      )
    : own !== undefined

/** a language's block while it has every key of the English one, nested ones too, else English */
export const complete = <T extends object>(own: T | undefined, en: T): T =>
  own && covers(en, own) ? own : en

/**
 * A language's video words, or English while they lack a key the English words have: after the
 * English source changes, until the translation catches up (8.1, Video, Strings). The craft
 * lines may lack: one line less is better than the whole block in English.
 */
export function videoWords(own: VideoStrings | undefined): VideoStrings {
  const en = PROMPT_EN.video!
  const { craft: _, ...needed } = en
  return own && Object.keys(needed).every((key) => own[key as keyof VideoStrings] !== undefined)
    ? own
    : en
}

/**
 * A user prompt made without examples (`stylePrompt` in `lang`) with the example links
 * section added, exactly as `stylePrompt` with `examples` would end it (8.1).
 */
export async function withExamples(
  prompt: string,
  lang: string,
  examples: readonly PromptExample[],
): Promise<string> {
  // a picture prompt is one paragraph; only page prompts start with their `# name` heading
  if (!prompt.startsWith('#') || !examples.length) return prompt
  const links = examplesSection(await promptStrings(lang), examples)
  return prompt && links ? `${prompt}\n${links}` : prompt
}

/**
 * A full user prompt made without a guide with `guide` added, exactly as `stylePrompt` with
 * `guide` would end it (8.1); a picture prompt stays as it is.
 */
export const withGuide = (prompt: string, guide: PromptGuide): string => {
  if (!prompt.startsWith('#')) return prompt
  // the guide ends with its own render-and-review request, so the check list drops its line
  let text = prompt
  for (const line of PREVIEWS) text = text.replace(`\n${line}\n`, '\n')
  return `${text}\n${guideSection(guide)}`
}

/** the picker's prompt options; the CLI also asks for a DESIGN.md (`designmd`) */
type PromptOptions = {
  lang: string
  purpose: 'user' | 'ai'
  kind?: Exclude<PromptKind, 'picture'>
  /** a video prompt's motion guide (8.1, Video) */
  motion?: PromptGuide
}

/**
 * Style prompts over the same static data folder as the picker (stylepick.md §8.1): read
 * only the requested language bucket; the entry handles unsupported languages.
 */
export function createPrompts(
  read: ReadData,
): (style: string, options: PromptOptions) => Promise<string> {
  return async (style, options) => {
    const path = promptPath(style, options.lang)
    // a missing file only leaves its part out; a corrupt one is an error, never a quiet gap
    const optional = <T>(file: string): Promise<Record<string, T>> =>
      (read(file) as Promise<Record<string, T>>).catch((err: unknown) => {
        if (err instanceof SyntaxError) throw err
        return {}
      })
    const [file, fields, never] = await Promise.all([
      read(path) as Promise<Record<string, StylePromptData>>,
      // without the fields file the prompt has no numbers
      optional<StyleFields>(fieldsPath(style)),
      // the never sentences only go into the final check, which an AI prompt (not a DESIGN.md,
      // a user prompt whatever the purpose) leaves out
      options.purpose === 'ai' && options.kind !== 'designmd'
        ? ({} as Record<string, string[]>)
        : optional<string[]>(neverSentencesPath(style, options.lang)),
    ])
    const own = never?.[style]
    const data = file[style] && {
      ...file[style],
      ...fields?.[style],
      ...(own ? { never: own } : {}),
    }
    const text = data ? await stylePrompt({ [style]: data }, style, options) : ''
    if (!text) throw new Error(`${path}: no prompt for ${style}`)
    return text
  }
}
