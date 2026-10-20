// SPDX-License-Identifier: Apache-2.0
/** How well an option suits a style (docs/spec/stylepick.md 4.3). */
import { hexToOklab } from '../core/color'
import type { ItemOption } from './types'

export interface ScoredStyle {
  temperament: Partial<Record<string, number>>
  /** `<level-1>/<level-2>` */
  category: string
}

/** suits shorter than this (one firm axis) count as partial */
const FULL = 2

const AXES = [
  'luminance',
  'nature',
  'fidelity',
  'intensity',
  'maturity',
  'boldness',
  'sweetness',
  'era',
]

/**
 * Temperament: the cosine of the two directions, damped for options with thin suits (a single
 * `era: -1` must not match every old style as well as a full profile does). Category: +1 for
 * the style's level-2 category, +0.5 for its level-1; an option with categories that match
 * neither loses 0.5, so themed options (chalk, pixel, deco trim) stay with their themes, and
 * one that avoids the style's category loses 1.
 */
export function scoreOption(option: ItemOption<unknown>, style: ScoredStyle): number {
  const o = AXES.map((a) => option.suits.temperament?.[a] ?? 0)
  const s = AXES.map((a) => style.temperament[a] ?? 0)
  const dot = o.reduce((sum, v, i) => sum + v * s[i]!, 0)
  const norm = Math.max(Math.hypot(...o), FULL) * Math.hypot(...s)
  let score = norm ? dot / norm : 0
  const categories = option.suits.categories ?? []
  const [level1] = style.category.split('/')
  if (categories.includes(style.category)) score += 1
  else if (categories.includes(level1!)) score += 0.5
  else if (categories.length) score -= 0.5
  const avoid = option.suits.avoid ?? []
  if (avoid.includes(style.category) || avoid.includes(level1!)) score -= 1
  return score
}

/** 0–1: how close the option's colours are to a swatch (mean nearest OKLab distance). */
export function colourCloseness(colours: string[], swatch: string[]): number {
  if (!swatch.length || !colours.length) return 0
  const lab = (h: string) => hexToOklab(h)
  const s = swatch.map(lab)
  const d =
    colours
      .map(lab)
      .map((c) => Math.min(...s.map((x) => Math.hypot(c[0] - x[0], c[1] - x[1], c[2] - x[2]))))
      .reduce((a, b) => a + b, 0) / colours.length
  return Math.max(0, 1 - d / 0.3)
}

/** A deterministic tie-breaker that does not favour any id. */
export function tieBreak(a: string, b: string): number {
  let h = 2166136261
  for (const ch of `${a}|${b}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return (h >>> 0) / 4294967296
}
