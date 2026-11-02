// SPDX-License-Identifier: Apache-2.0
// Start blank in this style (docs/spec/styles-site.md, Style page): the formats GladOffice
// makes a blank document in (the app's `?format=`, apps/web/src/blank-formats.ts), ordered by
// what the style is good for (its uses).
import { BLANK_FORMATS, type BlankFormatId } from '../../../web/src/blank-formats'

/** every format, in the app's order: the order of a style without uses, and of ties */
export const FORMATS = Object.keys(BLANK_FORMATS) as BlankFormatId[]
export type { BlankFormatId }

/** each use's formats, the one it needs most first (the uses of stylepick's taxonomy) */
export const FORMATS_BY_USE: Record<string, readonly BlankFormatId[]> = {
  // prettier-ignore
  business: ['presentation', 'doc', 'website', 'flyer', 'social-post', 'poster', 'social-story', 'mobile-app', 'invitation'],
  // prettier-ignore
  education: ['presentation', 'doc', 'poster', 'flyer', 'website', 'social-post', 'social-story', 'mobile-app', 'invitation'],
  // prettier-ignore
  children: ['invitation', 'poster', 'flyer', 'presentation', 'social-post', 'social-story', 'doc', 'website', 'mobile-app'],
  // prettier-ignore
  'food-drink': ['flyer', 'poster', 'social-post', 'website', 'social-story', 'invitation', 'mobile-app', 'presentation', 'doc'],
  // prettier-ignore
  'wedding-celebration': ['invitation', 'social-post', 'poster', 'social-story', 'flyer', 'website', 'presentation', 'doc', 'mobile-app'],
  // prettier-ignore
  'festival-holiday': ['poster', 'invitation', 'social-post', 'flyer', 'social-story', 'website', 'presentation', 'doc', 'mobile-app'],
  // prettier-ignore
  technology: ['website', 'mobile-app', 'presentation', 'social-post', 'doc', 'social-story', 'poster', 'flyer', 'invitation'],
  // prettier-ignore
  'culture-arts': ['poster', 'website', 'social-post', 'flyer', 'presentation', 'social-story', 'invitation', 'doc', 'mobile-app'],
  // prettier-ignore
  'wellness-beauty': ['social-post', 'website', 'social-story', 'flyer', 'poster', 'mobile-app', 'presentation', 'invitation', 'doc'],
  // prettier-ignore
  'fashion-retail': ['social-post', 'social-story', 'website', 'poster', 'flyer', 'mobile-app', 'presentation', 'invitation', 'doc'],
  // prettier-ignore
  'real-estate-architecture': ['website', 'flyer', 'presentation', 'doc', 'poster', 'social-post', 'social-story', 'mobile-app', 'invitation'],
  // prettier-ignore
  'travel-outdoors': ['website', 'social-post', 'poster', 'social-story', 'flyer', 'presentation', 'mobile-app', 'doc', 'invitation'],
  // prettier-ignore
  'nonprofit-public': ['poster', 'flyer', 'presentation', 'website', 'social-post', 'doc', 'social-story', 'invitation', 'mobile-app'],
  // prettier-ignore
  personal: ['website', 'social-post', 'invitation', 'doc', 'presentation', 'social-story', 'poster', 'flyer', 'mobile-app'],
  // prettier-ignore
  sports: ['poster', 'social-post', 'social-story', 'flyer', 'website', 'mobile-app', 'presentation', 'invitation', 'doc'],
}

/**
 * The formats in the order a style's uses (its first use counting most) need them: each use
 * gives a format points by its rank there, weighted by the use's place in the style's list;
 * ties, and a style without uses, keep the app's order.
 */
export function formatsFor(uses: readonly string[]): BlankFormatId[] {
  const score = new Map<BlankFormatId, number>(FORMATS.map((f) => [f, 0]))
  uses.forEach((use, i) => {
    const ranked = FORMATS_BY_USE[use]
    if (!ranked) return
    const weight = uses.length - i
    ranked.forEach((f, rank) => score.set(f, score.get(f)! + weight * (ranked.length - rank)))
  })
  return FORMATS.map((f, i) => ({ f, i, s: score.get(f)! }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.f)
}

/** the app's address of a blank in a style, in the page's language (shell.md, Deep links) */
export const startBlankLink = (format: BlankFormatId, style: string, lang: string) =>
  `/new?format=${format}&style=${encodeURIComponent(style)}&lang=${lang}`
