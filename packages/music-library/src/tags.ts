// SPDX-License-Identifier: Apache-2.0
/**
 * The tag vocabulary (docs/spec/music-library.md, Tags): what a piece is for beyond its
 * moods and uses — the game scenes and game genres the Games filter lists, and the
 * occasions, topics and feelings a search names. A piece carries any number of them, in
 * every context where it works (a cozy game theme is also kids' video music). Labels and
 * search words in every language are in `library/terms/<lang>.json` (`tag_<id>`, the label
 * first); a tag's kind only decides where the view lists it.
 */

const TAG_KINDS = ['game-scene', 'game-genre', 'occasion', 'topic', 'feel'] as const
type TagKind = (typeof TAG_KINDS)[number]

const kind = (k: TagKind, ids: readonly string[]) => ids.map((id) => [id, k] as const)

/** every tag and its kind, in the order the view lists them */
export const TAGS: ReadonlyMap<string, TagKind> = new Map([
  ...kind('game-scene', [
    'game-menu',
    'game-overworld',
    'game-town',
    'game-dungeon',
    'game-battle',
    'game-boss',
    'game-stealth',
    'game-puzzle',
    'game-life-sim',
    'game-romance',
    'game-festival',
    'game-victory',
    'game-over',
    'game-cutscene',
    'game-stinger',
  ]),
  ...kind('game-genre', [
    'rpg',
    'platformer',
    'pixel',
    'arcade',
    'racing',
    'farming',
    'visual-novel',
    'fantasy',
    'sci-fi',
    'horror',
    'cute',
  ]),
  ...kind('occasion', [
    'christmas',
    'halloween',
    'new-year',
    'lunar-new-year',
    'valentines',
    'easter',
    'thanksgiving',
    'wedding',
    'birthday',
    'graduation',
    'party',
  ]),
  ...kind('topic', [
    'technology',
    'business',
    'sports',
    'workout',
    'travel',
    'nature',
    'ocean',
    'city',
    'night',
    'rain',
    'space',
    'food',
    'fashion',
    'summer',
    'winter',
    'spring',
    'autumn',
    'morning',
    'sleep',
    'documentary',
    'tutorial',
    'news',
  ]),
  ...kind('feel', ['romantic', 'sad', 'funny', 'inspiring']),
])

/** the kinds the view's Games filter lists */
const GAME_KINDS: readonly TagKind[] = ['game-scene', 'game-genre']

export const isGameTag = (tag: string): boolean => GAME_KINDS.includes(TAGS.get(tag)!)

/**
 * The tags every piece of a style carries (the import and `scripts/tags.ts` add them to the
 * labelled ones): a game style is named after its scene. Styles not yet in the catalogue
 * (the next game styles) are listed so their pieces arrive tagged.
 */
export const STYLE_TAGS: Readonly<Record<string, readonly string[]>> = {
  'game-menu': ['game-menu'],
  'game-battle': ['game-battle'],
  'game-puzzle': ['game-puzzle'],
  'game-cozy': ['game-life-sim'],
  'game-adventure': ['game-overworld', 'fantasy'],
  'game-jingles': ['game-stinger'],
  'game-overworld': ['game-overworld'],
  'game-town': ['game-town'],
  'game-dungeon': ['game-dungeon'],
  'game-boss': ['game-boss', 'game-battle'],
  'game-space': ['sci-fi', 'space'],
  'game-racing': ['racing'],
  'game-stealth': ['game-stealth'],
  'game-cutscene': ['game-cutscene'],
  'game-victory': ['game-victory'],
  'game-cozy-farm': ['game-life-sim', 'farming'],
  'game-cozy-night': ['game-life-sim', 'night'],
  'game-romance': ['game-romance', 'romantic'],
  'game-festival': ['game-festival'],
  'game-beach': ['ocean', 'summer'],
  'game-kawaii': ['cute'],
  'game-cafe': ['game-town', 'food'],
  chiptune: ['pixel'],
  'chinese-festive': ['lunar-new-year'],
  corporate: ['business'],
  'birthday-party': ['birthday', 'party'],
  'graduation-march': ['graduation'],
  lullaby: ['sleep'],
  'news-bed': ['news'],
  'sea-shanty': ['ocean'],
  'spooky-halloween': ['halloween'],
  'sports-anthem': ['sports'],
  wedding: ['wedding'],
}

/** A piece's tags: its own, then its style's, each once, unknown ones dropped. */
export function pieceTags(style: string, own: readonly string[] = []): string[] {
  return [...new Set([...own, ...(STYLE_TAGS[style] ?? [])])].filter((tag) => TAGS.has(tag))
}
