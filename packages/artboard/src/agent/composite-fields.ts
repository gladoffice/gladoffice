// SPDX-License-Identifier: Apache-2.0
// An element's own mask and blend as updateElement and addElement write them
// (docs/spec/motion/masks-blend.md, 10.4); the rules are template-rules/composite-rules.mjs.
import { z } from 'zod'
import {
  BLEND_MODES,
  POLYGON_POINTS,
  ROUND_MAX,
  clipShapeProblem,
} from '../template-rules/composite-rules.mjs'

const at = z.number().min(-100).max(200)
const side = z.number().min(0).max(100)

/** the fields, as design-ops' SETTABLE holds them; null removes one */
export const COMPOSITE_SETTABLE = {
  clipShape: z
    .union([
      z
        .object({
          inset: z.array(side).length(4),
          round: z.number().min(0).max(ROUND_MAX).optional(),
        })
        .strict(),
      z.object({ circle: z.array(z.number()).length(3) }).strict(),
      z.object({ ellipse: z.array(z.number()).length(4) }).strict(),
      z
        .object({
          polygon: z
            .array(at)
            .min(POLYGON_POINTS[0] * 2)
            .max(POLYGON_POINTS[1] * 2),
        })
        .strict(),
    ])
    .nullable()
    // the ranges of each place (circle's r 0–200, its centre −100–200 …) and the pairs
    .refine((v) => v === null || !clipShapeProblem(v), {
      error: (issue) => clipShapeProblem(issue.input) ?? 'not a clip shape',
    }),
  blend: z.enum(BLEND_MODES).nullable(),
}

/** the keys every element type takes (a group no blend: design-ops foreignFields) */
export const COMPOSITE_KEYS = ['clipShape', 'blend'] as const

/** the guide's line for them (designElementFields) */
export const COMPOSITE_GUIDE = `  clipShape: the element (a group: all its children, which move under it) cut to one shape in % of its box: {inset: [top, right, bottom, left] 0..100, round: corner px}, {circle: [r, cx, cy]} (r 0..200 of the box's diagonal / 1.414: 71 reaches a square's corners from its centre, 142 from a corner), {ellipse: [rx, ry, cx, cy]} (rx of the width, ry of the height), {polygon: [x, y, …]} (${POLYGON_POINTS[0]}-${POLYGON_POINTS[1]} points); centres and points -100..200; null removes it. The box counts what the element draws past it (half its stroke, its glow, an outer shadow), so inset 0 keeps them whole. Animate it with a keyframes effect (guide animation). blend: ${BLEND_MODES.join(', ')} (light leaks and glows: screen; additive light, overlapping beams or rays: plus-lighter; duotones: multiply; null: normal); not on groups, and keep blended elements out of clipped or animated groups.`
