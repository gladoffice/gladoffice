// SPDX-License-Identifier: Apache-2.0
/**
 * The mood vocabulary (docs/spec/music-library.md, Moods): 35 moods, and where every
 * word the generator and the first catalogue used goes. The import and `writeIndex` pass
 * a piece's moods through `pieceMoods`, the address and the agent search through
 * `canonicalMood`; the old words stay search words of their mood (`terms/en.json`).
 */

/** every mood, by family: calm, warm, light and happy, energetic, dark */
export const MOODS = [
  ...['calm', 'relaxed', 'gentle', 'dreamy', 'reflective', 'focused', 'steady', 'flowing'],
  ...['warm', 'cozy', 'tender', 'nostalgic', 'wistful', 'elegant'],
  ...['light', 'bright', 'happy', 'playful', 'quirky', 'lively', 'curious', 'hopeful'],
  ...['uplifting', 'festive', 'groovy', 'cool', 'retro'],
  ...['energetic', 'driving', 'confident', 'determined', 'epic'],
  ...['mysterious', 'tense', 'dark'],
] as const
export type Mood = (typeof MOODS)[number]

/** an old mood word and the mood it now is (a synonym or a near kind of it) */
export const MOOD_ALIASES: Readonly<Record<string, Mood>> = {
  // calm
  peaceful: 'calm',
  serene: 'calm',
  settled: 'calm',
  patient: 'calm',
  unhurried: 'calm',
  mellow: 'relaxed',
  easygoing: 'relaxed',
  smooth: 'cool',
  soft: 'gentle',
  delicate: 'gentle',
  quiet: 'gentle',
  floating: 'dreamy',
  spacious: 'dreamy',
  enchanted: 'dreamy',
  wonder: 'dreamy',
  thoughtful: 'reflective',
  clear: 'focused',
  ordered: 'focused',
  grounded: 'steady',
  lyrical: 'flowing',
  // warm
  welcoming: 'warm',
  friendly: 'warm',
  content: 'warm',
  contented: 'warm',
  soulful: 'warm',
  intimate: 'tender',
  bittersweet: 'wistful',
  graceful: 'elegant',
  poised: 'elegant',
  polished: 'elegant',
  // light and happy
  airy: 'light',
  breezy: 'light',
  luminous: 'bright',
  radiant: 'bright',
  sunny: 'bright',
  cheerful: 'happy',
  joyful: 'happy',
  fun: 'playful',
  jaunty: 'playful',
  charming: 'playful',
  cheeky: 'quirky',
  buoyant: 'lively',
  nimble: 'lively',
  bouncy: 'lively',
  spirited: 'lively',
  sociable: 'lively',
  open: 'hopeful',
  soaring: 'uplifting',
  sleek: 'cool',
  // energetic
  exciting: 'energetic',
  bold: 'confident',
  assertive: 'confident',
  resolute: 'determined',
  heroic: 'epic',
  triumphant: 'epic',
  adventurous: 'epic',
  // dark
  intriguing: 'mysterious',
  alert: 'tense',
  restless: 'tense',
  dramatic: 'tense',
  brooding: 'dark',
}

/** old mood words that name a tag (`src/tags.ts`), not a mood */
export const MOOD_TAGS: Readonly<Record<string, string>> = {
  wintry: 'winter',
  nocturnal: 'night',
}

const KNOWN = new Set<string>(MOODS)

/** The mood a word names (a mood, or an old word for it), or undefined. */
export function canonicalMood(word: string): Mood | undefined {
  const value = word.trim().toLowerCase()
  return KNOWN.has(value) ? (value as Mood) : MOOD_ALIASES[value]
}

/** A piece's moods in the vocabulary, in their order, each once; words of a tag left out. */
export function pieceMoods(moods: readonly string[]): Mood[] {
  return [...new Set(moods.map(canonicalMood).filter((mood): mood is Mood => !!mood))]
}

/** The tags a piece's old mood words name (`wintry` → `winter`). */
export function moodTags(moods: readonly string[]): string[] {
  return moods.flatMap((mood) => MOOD_TAGS[mood.trim().toLowerCase()] ?? [])
}
