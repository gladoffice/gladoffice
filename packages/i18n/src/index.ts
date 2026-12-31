// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { KEY_NAMES, type KeyNames } from './key-names'

export type Lang =
  | 'zh'
  | 'en'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'es'
  | 'th'
  | 'id'
  | 'ru'
  | 'ar'
  | 'pt'
  | 'it'
  | 'pl'
  | 'cs'
  | 'nl'
  | 'ms'
  | 'he'
  | 'hi'
  | 'zh-TW'
  | 'vi'

// The order of the language menu: English, French and Chinese first (the languages
// templates are written in), then the most used languages, then the rest.
export const LANGS: readonly Lang[] = [
  'en',
  'fr',
  'zh',
  'zh-TW',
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
]

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value)
}

/** map a raw locale string ('zh-CN', 'zh-Hans', 'ja-JP', 'ko-KR', …) to a supported Lang */
export function normalizeLang(raw: string | null | undefined): Lang {
  const value = raw?.trim().toLowerCase()
  if (!value) return 'en'
  // traditional-script Chinese variants must win over the generic 'zh' prefix
  if (/^zh[-_](tw|hk|mo|hant)/.test(value)) return 'zh-TW'
  for (const lang of LANGS) {
    if (lang === 'en' || lang === 'zh-TW') continue
    if (value === lang || value.startsWith(`${lang}-`) || value.startsWith(`${lang}_`)) return lang
  }
  // 'in' is the legacy ISO code for Indonesian still reported by some systems
  if (/^in\b/.test(value) || /^in[-_]/.test(value)) return 'id'
  // 'iw' is the legacy ISO code for Hebrew
  if (/^iw\b/.test(value) || /^iw[-_]/.test(value)) return 'he'
  return 'en'
}

const HTML_LANGS: Record<Lang, string> = {
  zh: 'zh-CN',
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR',
  fr: 'fr-FR',
  de: 'de-DE',
  es: 'es-ES',
  th: 'th-TH',
  id: 'id-ID',
  ru: 'ru-RU',
  ar: 'ar-SA',
  pt: 'pt-BR',
  it: 'it-IT',
  pl: 'pl-PL',
  cs: 'cs-CZ',
  nl: 'nl-NL',
  ms: 'ms-MY',
  he: 'he-IL',
  hi: 'hi-IN',
  'zh-TW': 'zh-TW',
  vi: 'vi-VN',
}

/** BCP-47 tag for document.documentElement.lang (drives CSS :lang() and Chromium's per-language
 *  font fallback), and the locale the editors format dates, numbers and sorting in */
export function htmlLang(lang: Lang): string {
  return HTML_LANGS[lang]
}

/** Languages whose script reads right-to-left: UI chrome flips direction for them */
const RTL_LANGS: readonly Lang[] = ['ar', 'he']

/** Whether this UI language lays out right-to-left (drives the renderers' html dir) */
export function isRtlLang(lang: string | undefined | null): boolean {
  return (RTL_LANGS as readonly string[]).includes(lang?.split('-')[0] ?? '')
}

/** The `dir` attribute value for a UI language: every bootstrap and every locale
 *  setter writes the same expression, so the ternary lives here once. */
export function htmlDir(lang: string | undefined | null): 'rtl' | 'ltr' {
  return isRtlLang(lang) ? 'rtl' : 'ltr'
}

// ---- platform-native shortcut hints ----
// Dictionaries write shortcut hints in Mac notation (⌘S, ⇧⌘Z, ⌘+Click); on
// Windows/Linux every translated string uses the UI language's Office key names.

const MAC_KEY_NAMES: Record<string, keyof KeyNames> = {
  '⌫': 'Backspace',
  '⌦': 'Delete',
  '⏎': 'Enter',
  '↩': 'Enter',
  '␣': 'Space',
  '⎋': 'Esc',
}

const NAMED_KEYS = Object.keys(KEY_NAMES.en).join('|') + '|Escape|Return|Del'
const CHORD = new RegExp(
  `([⌘⌃⌥⇧]+)(${NAMED_KEYS}|F\\d{1,2}|[A-Za-z0-9±=\u0060'\\\\,./;[\\]\\-←↑→↓⌫⌦⏎↩␣⎋]|\\+)?`,
  'g',
)
const CHORD_NAME = new RegExp(
  `(?<![\\p{L}\\p{N}_])(${NAMED_KEYS})(?=\\s*\\+)|(?<=\\+)(\\s*(?:${NAMED_KEYS}))(?![A-Za-z])`,
  'gu',
)
const KEY_ALIASES: Record<string, keyof KeyNames> = {
  Escape: 'Esc',
  Return: 'Enter',
  Del: 'Delete',
}

function keyName(key: string, lang: Lang): string {
  const names: Record<string, string> = KEY_NAMES[lang]
  return names[KEY_ALIASES[key] ?? key] ?? key
}

/** Only explicit chords and whole key labels are rewritten, never ordinary prose. */
function localizeKeyNames(text: string, lang: Lang): string {
  return text
    .replace(CHORD_NAME, (match) => match.replace(/\S+/, (key) => keyName(key, lang)))
    .split(' / ')
    .map((part) => keyName(part, lang))
    .join(' / ')
}

function chordToWin(mods: string, key: string | undefined, lang: Lang): string {
  const parts: string[] = []
  if (mods.includes('⌘') || mods.includes('⌃')) parts.push(KEY_NAMES[lang].Ctrl)
  if (mods.includes('⌥')) parts.push(KEY_NAMES[lang].Alt)
  if (mods.includes('⇧')) parts.push(KEY_NAMES[lang].Shift)
  if (key) parts.push(keyName(MAC_KEY_NAMES[key] ?? key, lang))
  return parts.join('+')
}

/** rewrite Mac shortcut notation in a UI string to Windows/Linux form (pure) */
export function macShortcutsToWin(text: string, lang: Lang = 'en'): string {
  return localizeKeyNames(text, lang)
    .replace(/⌘\/(?=\p{L}{2})/gu, '') // "⌘/Ctrl+Enter" dual-platform listings: keep the Ctrl side
    .replace(CHORD, (chord, mods: string, key: string | undefined, at: number, all: string) =>
      // "+" or "-" before a word joins a mouse action ("⌥-drag", "⌘+Click": Alt+drag, Ctrl+Click);
      // anywhere else they are the plus and minus keys ("⌘+": Ctrl++, "⌘-": Ctrl+-)
      /^[+-]$/.test(key ?? '') && /\p{L}/u.test(all[at + chord.length] ?? '')
        ? `${chordToWin(mods, undefined, lang)}+`
        : chordToWin(mods, key, lang),
    )
    .replace(/[⌫⌦⏎↩␣⎋]/g, (glyph) => KEY_NAMES[lang][MAC_KEY_NAMES[glyph]!])
}

/**
 * Whether a platform has Apple's keyboard, where shortcuts use ⌘ (macOS, iPadOS and iOS):
 * the user-agent data platform first, then `navigator.platform`, then Node's `process.platform`
 * where there is no navigator.
 */
export function isApplePlatform(
  agentPlatform?: string,
  navigatorPlatform?: string,
  nodePlatform?: string,
): boolean {
  const platform = agentPlatform || navigatorPlatform
  if (platform) return /^(mac|iphone|ipad|ipod|ios)/i.test(platform)
  return nodePlatform === 'darwin'
}

/** Whether this runs on an Apple platform, where shortcuts use ⌘ and some keys differ */
export const IS_MAC = (() => {
  const g = globalThis as {
    navigator?: { platform?: string; userAgentData?: { platform?: string } }
    process?: { platform?: string }
  }
  // Node's platform only without a navigator: a browser (or jsdom) never reports its host's
  return isApplePlatform(
    g.navigator?.userAgentData?.platform,
    g.navigator?.platform,
    g.navigator ? undefined : g.process?.platform,
  )
})()

/**
 * The one shortcut formatter (docs/spec/quality.md, Shortcut display): a UI string's
 * chords, written in Mac notation, in the user's system's form: as written on Apple
 * systems ("⇧⌘S", "⌥-drag"), "Ctrl+Shift+S" and "Alt+drag" in the UI language's key
 * names elsewhere.
 */
export function platformShortcuts(text: string, lang: Lang = 'en', isMac = IS_MAC): string {
  return isMac ? localizeKeyNames(text, lang) : macShortcutsToWin(text, lang)
}

/**
 * Items joined the way the language separates a list, without its final "and": the middle
 * separator of its conjunction list ("a, b, c" in English, the ideographic comma in Chinese
 * and Japanese, و in Arabic).
 */
export function joinList(items: readonly string[], lang: string): string {
  const middle = new Intl.ListFormat(lang, { type: 'conjunction' }).formatToParts(['0', '1', '2'])
  const separator = middle.find((part) => part.type === 'literal')?.value ?? ', '
  return items.join(separator)
}

export type Params = Record<string, string | number>

const PLURAL = /\{(\w+), plural,((?:[^{}]|\{[^{}]*\})*)\}/g
const PLURAL_CASE = /\s*(=\d+|zero|one|two|few|many|other)\s*\{([^{}]*)\}/g

/**
 * Fill `{name}` placeholders and ICU plural arguments
 * (`{n, plural, =0 {…} one {# item} few {…} other {# items}}`, docs/spec/i18n.md): a
 * plural picks its case by `lang`'s plural rules (an exact `=N` first, `other` when the
 * language's case is missing) and writes `#` as the number in `lang`'s format. Unknown or
 * nullish placeholders, and plurals without a number, are left as-is.
 */
export function format(template: string, params?: Params, lang: Lang = 'en'): string {
  if (!params) return template
  return template
    .replace(PLURAL, (match, name: string, body: string) => {
      const n = Object.hasOwn(params, name) ? params[name] : undefined
      if (typeof n !== 'number') return match
      const cases = new Map([...body.matchAll(PLURAL_CASE)].map(([, key, text]) => [key!, text!]))
      const text =
        cases.get(`=${n}`) ?? cases.get(new Intl.PluralRules(lang).select(n)) ?? cases.get('other')
      return text === undefined
        ? match
        : text.replaceAll('#', new Intl.NumberFormat(lang).format(n))
    })
    .replace(/\{(\w+)\}/g, (match, name: string) =>
      // hasOwn guards inherited properties; the nullish check keeps an explicitly
      // undefined param from rendering as the literal text "undefined"
      Object.hasOwn(params, name) && params[name] != null ? String(params[name]) : match,
    )
}

/** per-language dictionaries; English defines the key set, all others must match it */
export type LangDicts<D extends Record<string, string>> = { en: D } & {
  [L in Exclude<Lang, 'en'>]: Record<keyof D, string>
}

/**
 * Identity helper for dictionary shards: keeps literal key inference while
 * type-checking that every other language covers exactly the English key set.
 */
export function defineStrings<D extends Record<string, string>>(dicts: LangDicts<D>): LangDicts<D> {
  return dicts
}

/**
 * Build a translator over per-language dictionaries. The English dictionary defines
 * the key set; every other language must cover exactly the same keys
 * (compile-time checked), so a missing translation is a type error, not a
 * runtime fallback.
 */
export function createI18n<D extends Record<string, string>>(dicts: LangDicts<D>) {
  return (lang: Lang, key: keyof D, params?: Params): string => {
    // English defines the key set, but a partial runtime dictionary (a shard that
    // predates a new key) must degrade to the English string or the key itself
    // instead of throwing inside format()
    const text = dicts[lang]?.[key] ?? dicts.en[key] ?? String(key)
    return format(platformShortcuts(text, lang), params, lang)
  }
}

export * from './font-names'
