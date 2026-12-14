// SPDX-License-Identifier: Apache-2.0
// The pressure curves (docs/spec/image-editor.md, Brush engine › Dynamics; Brush options UI ›
// Pressure curves are named shapes): four named shapes and a least value, not control points.

export const PRESSURE_SHAPES = ['off', 'linear', 'soft', 'firm'] as const
export type PressureShape = (typeof PRESSURE_SHAPES)[number]

/** the speed that reads as no pressure at all, px/ms (2,000 px/s: a quick flick) */
const FULL_SPEED = 2

/**
 * The share (0–1) a pressure gives through `shape`, running from `min` (0–1) at no pressure
 * to 1 at full: off is always 1; soft gives most of it at a light touch, firm only at a press.
 */
export function pressureCurve(shape: PressureShape, min: number, pressure: number): number {
  if (shape === 'off') return 1
  const p = Math.min(1, Math.max(0, pressure))
  const f = shape === 'linear' ? p : shape === 'soft' ? 1 - (1 - p) * (1 - p) : p * p
  return min + (1 - min) * f
}

/** Mouse and finger: pressure from speed (Brush options UI › Without a pen): fast is light */
export function pressureFromSpeed(speed: number): number {
  return 1 - Math.min(1, speed / FULL_SPEED)
}
