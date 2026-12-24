// SPDX-License-Identifier: Apache-2.0
/**
 * Scripts and the GladOffice fonts that draw them where a family lacks them
 * (docs/spec/fonts.md, Script fallback). Plain JavaScript without imports: the fonts
 * package, the template validator and the translation tools (Node) share it.
 */

/**
 * Each script a text may contain, the catalogue tags (Google Fonts subset names) of a
 * family that draws it, and the GladOffice family that draws it otherwise. `shared` signs are
 * other scripts' too (the Arabic comma, the danda of Hindi and Bengali): they need no script of
 * their own and stay in the family after a script that is not listed. `sign` is the script's
 * money sign, which Unicode counts to none: a price alone finds its font, and a family is not
 * refused for it.
 */
export const SCRIPTS = [
  {
    name: 'Han',
    re: /\p{Script=Han}/u,
    tags: ['chinese-simplified', 'chinese-traditional', 'japanese', 'korean'],
    fallback: 'Noto Sans SC',
  },
  {
    name: 'Kana',
    re: /\p{Script=Hiragana}|\p{Script=Katakana}/u,
    tags: ['japanese'],
    fallback: 'Noto Sans JP',
  },
  { name: 'Hangul', re: /\p{Script=Hangul}/u, tags: ['korean'], fallback: 'Noto Sans KR' },
  {
    name: 'Arabic',
    re: /\p{Script=Arabic}/u,
    shared: /\p{scx=Arabic}/u,
    tags: ['arabic'],
    fallback: 'Noto Sans Arabic',
  },
  {
    name: 'Thai',
    re: /\p{Script=Thai}/u,
    sign: /฿/u,
    tags: ['thai'],
    fallback: 'Noto Sans Thai',
  },
  {
    name: 'Devanagari',
    re: /\p{Script=Devanagari}/u,
    // not the apostrophe U+02BC, a letter of Ukrainian and others
    shared: /(?!\u02bc)\p{scx=Devanagari}/u,
    tags: ['devanagari'],
    fallback: 'Noto Sans Devanagari',
  },
  { name: 'Hebrew', re: /\p{Script=Hebrew}/u, tags: ['hebrew'], fallback: 'Heebo' },
  { name: 'Greek', re: /\p{Script=Greek}/u, tags: ['greek'], fallback: 'Noto Sans' },
  { name: 'Cyrillic', re: /\p{Script=Cyrillic}/u, tags: ['cyrillic'], fallback: 'Noto Sans' },
]

/** The fallbacks in the order a `font-family` list names them. */
export const FALLBACK_ORDER = [
  'Noto Sans',
  'Noto Sans Arabic',
  'Heebo',
  'Noto Sans Thai',
  'Noto Sans Devanagari',
  'Noto Sans SC',
  'Noto Sans JP',
  'Noto Sans KR',
]

const INHERITED = /\p{Script=Inherited}/u
/** a letter that says nothing of the script around it */
const NEUTRAL = /[\p{Script=Latin}\p{Script=Common}]|\P{L}/u

/** Whether a family with these tags draws every script in `text` by itself. */
export function coversText(tags, text) {
  const has = new Set(tags)
  return SCRIPTS.every((s) => !s.re.test(text) || s.tags.some((t) => has.has(t)))
}

/**
 * `text` cut where the drawing family changes, for a family with these tags: each piece
 * with the fallback that draws it, or null for the family itself. A combining mark goes with
 * the character before it; characters of no listed script stay in the family, and so does a
 * shared sign in their text.
 */
export function scriptRuns(tags, text) {
  const has = new Set(tags)
  const runs = []
  let last
  let unlisted = false
  for (const char of text) {
    let family = null
    if (INHERITED.test(char) && last) family = last.fallback
    else {
      const own = SCRIPTS.find((s) => s.re.test(char) || s.sign?.test(char))
      if (own || !NEUTRAL.test(char)) unlisted = !own
      const script = own ?? (unlisted ? undefined : SCRIPTS.find((s) => s.shared?.test(char)))
      if (script && !script.tags.some((t) => has.has(t))) family = script.fallback
    }
    if (last && last.fallback === family) last.text += char
    else runs.push((last = { text: char, fallback: family }))
  }
  return runs
}

/** The fallbacks `text` needs in a family with these tags, in `FALLBACK_ORDER`. */
export function fallbacksFor(tags, text) {
  const needed = new Set(scriptRuns(tags, text).map((r) => r.fallback))
  return FALLBACK_ORDER.filter((f) => needed.has(f))
}
