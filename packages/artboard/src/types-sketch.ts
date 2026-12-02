// SPDX-License-Identifier: Apache-2.0
/**
 * Hand-drawn fills (docs/spec/editors/design-formatting.md, Hand-drawn fills and the two-pass
 * outline): the model. The geometry is utils/sketchFill.ts.
 */

/** the hand-drawn fill styles */
export const SKETCH_FILL_STYLES = ['hachure', 'cross-hatch', 'zigzag', 'dots'] as const
export type SketchFillStyle = (typeof SKETCH_FILL_STYLES)[number]

/** a shape's hand-drawn fill, drawn in its fill colour; absent numbers: SKETCH_DEFAULTS */
export interface SketchFill {
  style: SketchFillStyle
  /** degrees clockwise from the x axis */
  angle?: number
  /** px between rows */
  gap?: number
  /** the strokes' width in px (a dot's diameter is twice it) */
  width?: number
  /** 0–1: 0 ruler-straight, 1 the most wobble */
  roughness?: number
}

/**
 * a stored hand-drawn fill a file may keep: a known style, its numbers finite (renderers
 * clamp); a key it does not define is kept (docs/format/glad.md, Unknown keys inside a field)
 */
export function isSketchFill(v: unknown): v is SketchFill {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const f = v as Record<string, unknown>
  return (
    (SKETCH_FILL_STYLES as readonly unknown[]).includes(f.style) &&
    (['angle', 'gap', 'width', 'roughness'] as const).every(
      (k) => f[k] === undefined || (typeof f[k] === 'number' && Number.isFinite(f[k])),
    )
  )
}

/** the ink a hand-drawn fill gets when its shape has no colour (the Border popover's default) */
export const SKETCH_INK = '#1f232d'

/** the defaults and the ranges each number is clamped to */
export const SKETCH_DEFAULTS = { angle: -41, gap: 8, width: 1.5, roughness: 0.5 } as const
export const SKETCH_RANGES = {
  gap: [2, 100],
  width: [0.25, 20],
  roughness: [0, 1],
} as const
