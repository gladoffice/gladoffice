// SPDX-License-Identifier: Apache-2.0
// The choreographer's motion levels (docs/spec/motion.md, 7): the version it writes, the
// choreography each category gets and the gate that picks which templates animate.
import type { AnimateMode } from '../auto'
import { fnv1a } from '../random'

/** the motion the planner writes (`doc.motion.version`): 3 since v3 (7.11) */
export const MOTION_VERSION = 3
/** the first version the planner wrote (v2): anything from it on is its own work */
export const PLANNED_FROM = 2

/** the choreography each animated category gets (v1's modes) */
export const CATEGORY_MODES: Readonly<Record<string, AnimateMode>> = {
  presentation: 'presentation',
  video: 'video',
  'mobile-video': 'video',
  'social-story': 'video',
  website: 'web',
  'mobile-app': 'app',
  'social-post': 'intro',
  'vertical-post': 'intro',
  banner: 'intro',
  invitation: 'intro',
  card: 'intro',
  announcement: 'intro',
  // every design shown on screens moves (7.13)
  quote: 'intro',
  poster: 'intro',
  flyer: 'intro',
  infographic: 'intro',
  'photo-collage': 'intro',
  'youtube-thumbnail': 'intro',
  logo: 'logo',
}

/**
 * How much a template moves (7.6, 7.13): `full` (presentations, videos, stories, 60 % of
 * websites), `subtle` (every app), `intro` (every post, banner, invitation, card,
 * announcement, quote card, poster, flyer, infographic, photo collage and thumbnail),
 * `reveal` (every logo), `hover` (the other websites: hover states only), `none` (print
 * and document categories).
 */
export type MotionLevel = 'full' | 'subtle' | 'intro' | 'reveal' | 'hover' | 'none'

/** `fnv1a(templateId + ':motion') mod 1000`: the gate's deterministic draw */
export const gateHash = (id: string) => fnv1a(`${id}:motion`) % 1000

/** the share (per mille) of each gated category that animates; since every document has
 * an animation switch, only websites keep a gate (7.13) */
const GATES: Readonly<Record<string, number>> = {
  website: 600,
}

export function levelOf(category: string, id: string, looks: readonly string[] = []): MotionLevel {
  const mode = CATEGORY_MODES[category]
  if (!mode || looks.includes('writable-grid')) return 'none'
  const gate = GATES[category]
  const open = gate === undefined || gateHash(id) < gate
  if (mode === 'web') return open ? 'full' : 'hover'
  if (!open) return 'none'
  return mode === 'app'
    ? 'subtle'
    : mode === 'intro'
      ? 'intro'
      : mode === 'logo'
        ? 'reveal'
        : 'full'
}
