// SPDX-License-Identifier: Apache-2.0
// Types for composite-rules.mjs (plain JavaScript, run by Node and bundled by the editor).

export const BLEND_MODES: readonly [
  'multiply',
  'screen',
  'overlay',
  'soft-light',
  'hard-light',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
  'plus-lighter',
]
export const CLIP_KINDS: readonly ['inset', 'circle', 'ellipse', 'polygon']
export const CLIP_FIELDS: ReadonlySet<string>
export const POLYGON_POINTS: readonly [number, number]
export const ROUND_MAX: number
export const RADIUS_HINT: string
export function clipFieldProblem(field: string, v: unknown): string | null
export function clipShapeProblem(v: unknown): string | null
export function blendProblem(v: unknown, type: string): string | null
export function keyframeClipsProblem(list: readonly Record<string, unknown>[]): string | null
export function checkComposite(
  el: Record<string, unknown>,
  where: string,
  errors: string[],
  warnings: { code: string; message: string }[],
): void
