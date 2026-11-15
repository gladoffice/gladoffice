// SPDX-License-Identifier: Apache-2.0
// The page kinds and budgets of the designs 7.13 brought in, and layered scenes
// (docs/spec/motion.md, 7.13 and 7.14).
import type { CanvasElement, Page } from '../../types'
import type { AnimateMode } from '../auto'
import { sceneDepths } from '../depth'
import { fnv1a } from '../random'
import type { MotionLevel } from './levels'
import { type ChoreoInput, sizeOf } from './existing'
import type { ContentKind } from './types'

/** the page kinds of the designs 7.13 brought in */
export const INTRO_KINDS: Readonly<Record<string, ContentKind>> = {
  poster: 'poster',
  flyer: 'poster',
  infographic: 'infographic',
  'photo-collage': 'collage',
  'youtube-thumbnail': 'thumbnail',
}
/** their sequence budgets (7.13); the others take the intro's 2500 */
export const INTRO_BUDGETS: Partial<Record<ContentKind, number>> = {
  poster: 3200,
  infographic: 4500,
  collage: 3200,
  thumbnail: 2000,
}

export const deckRole = (page: Page, index: number, count: number): ContentKind | null => {
  const r = page.role
  if (r === 'title' || (index === 0 && !r)) return 'cover'
  if (
    r === 'section' ||
    r === 'closing' ||
    r === 'content' ||
    r === 'two-content' ||
    r === 'comparison' ||
    r === 'picture' ||
    r === 'quote' ||
    r === 'stats' ||
    r === 'agenda' ||
    r === 'team' ||
    r === 'timeline'
  )
    return r
  if (index === count - 1 && count > 2) return 'closing'
  return null
}

/** pages ranked for a layered scene (7.14): cover, then section and picture, then closing */
const SCENE_RANK: Partial<Record<ContentKind, number>> = {
  cover: 0,
  section: 1,
  picture: 1,
  closing: 2,
}

/**
 * The deck's layered scenes that take the `depth-parallax` camera (docs/spec/motion.md,
 * 7.14): one or two scene pages of a deck or video whose gate opens, by page index, with
 * the depths to write.
 */
export function layeredScenes(
  t: ChoreoInput,
  mode: AnimateMode | null,
  level: MotionLevel,
  isCutout: (el: CanvasElement) => boolean,
  familyParallax: boolean,
): Map<number, Map<string, number>> {
  const out = new Map<number, Map<string, number>>()
  if ((mode !== 'presentation' && mode !== 'video') || level !== 'full') return out
  const n = t.pages.length
  const found = t.pages.flatMap((page, index) => {
    const kind = deckRole(page, index, n) ?? 'content'
    const rank = SCENE_RANK[kind] ?? (mode === 'video' ? 3 : undefined)
    const scene = rank === undefined ? null : sceneDepths(page, sizeOf(t, page), isCutout)
    return scene && rank !== undefined ? [{ index, rank, ...scene }] : []
  })
  const cutouts = found.some((x) => x.kind === 'cutout')
  if (!found.length || !(cutouts || familyParallax || fnv1a(`${t.id}:depth`) % 4 !== 0)) return out
  found.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(b.kind === 'cutout') - Number(a.kind === 'cutout') ||
      a.index - b.index,
  )
  const [first, ...rest] = found
  out.set(first!.index, first!.depths)
  const second = n >= 5 ? rest.find((x) => Math.abs(x.index - first!.index) > 1) : undefined
  if (second) out.set(second.index, second.depths)
  return out
}
