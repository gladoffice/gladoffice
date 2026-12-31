// SPDX-License-Identifier: Apache-2.0
/**
 * The page transitions this version plays (docs/format/glad.md, Animation and time); a
 * transition of another name is kept and plays as a fade (docs/format/README.md, Names from a
 * growing list). A list of names only, so the reader loads no motion code (the effects
 * themselves are animation/effects/transitions.ts, docs/spec/motion.md).
 */
import { isCatalogName } from '@gladoffice/platform/catalog-name'
import { fitTimeline } from '../animation/slide-timeline'
import type { Page } from '../types'

/** a page's camera and timeline from a file: a malformed one is dropped, times are fitted */
export function sanitizePageMotion(page: Page): void {
  if (page.camera !== undefined && !validCamera(page.camera)) delete page.camera
  const fitted = page.timeline && fitTimeline(page.timeline)
  if (fitted) page.timeline = fitted
  else delete page.timeline
}

export const GLAD_TRANSITIONS: ReadonlySet<string> = new Set([
  ...['fade', 'push', 'zoom', 'wipe', 'split', 'circle', 'cover', 'uncover', 'dissolve'],
  ...['random', 'morph'],
  // batch 1 (docs/spec/motion.md, 9.7)
  ...['parallax-push', 'brush-wipe', 'plate-slide', 'eraser-wipe', 'grid-push'],
  // the kitsch family's
  ...['checkerboard', 'blinds-tr', 'newsflash'],
  // batch 2 (docs/spec/motion.md, 2.11)
  ...['zoom-through', 'page-curl', 'curtains', 'ripple', 'gallery', 'conveyor', 'cube'],
  ...['press', 'pop-up-page', 'ink-wipe', 'torn-paper', 'seam', 'shutter', 'pixel-dissolve'],
  ...['scroll-roll', 'whip-pan'],
  // batch 3 (docs/spec/motion.md, 9.12)
  ...['shared-axis', 'container-transform', 'fade-through', 'film-burn'],
])

const CAMERA_DIRECTIONS = new Set(['right', 'left', 'up', 'down'])
/** the camera moves this version plays; another name is kept and holds still */
export const CAMERA_MOVES: ReadonlySet<string> = new Set([
  'drift',
  'push-in',
  'pull-out',
  'depth-parallax',
  'rack-focus',
])
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** a page camera (docs/spec/motion.md, 5.1), the other page motion a file may name */
function validCamera(v: unknown): boolean {
  const c = v as Record<string, unknown> | null
  return (
    typeof c === 'object' &&
    c !== null &&
    isCatalogName(c.move) &&
    (c.amount === undefined || (isFiniteNumber(c.amount) && c.amount >= 0 && c.amount <= 0.1)) &&
    (c.duration === undefined ||
      (isFiniteNumber(c.duration) && c.duration >= 0 && c.duration <= 120000)) &&
    (c.direction === undefined || CAMERA_DIRECTIONS.has(c.direction as string))
  )
}
