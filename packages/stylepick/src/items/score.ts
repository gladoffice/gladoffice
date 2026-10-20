// SPDX-License-Identifier: Apache-2.0
/** How well an option suits a style (docs/spec/stylepick.md 4.3). */
import { hexToOklab } from '../core/color'
import type { ItemOption } from './types'

export interface ScoredStyle {
  temperament: Partial<Record<string, number>>
  /** `<level-1>/<level-2>` */
  category: string
}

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
 * Cosine similarity of the temperaments (direction, not size, so extreme options do not win
 * everywhere), plus 0.5 for the style's level-2 category and 0.25 for its level-1. Range about −1…1.75.
 */
export function scoreOption(option: ItemOption<unknown>, style: ScoredStyle): number {
  const o = AXES.map((a) => option.suits.temperament?.[a] ?? 0)
  const s = AXES.map((a) => style.temperament[a] ?? 0)
  const dot = o.reduce((sum, v, i) => sum + v * s[i]!, 0)
  const norm = Math.hypot(...o) * Math.hypot(...s)
  let score = norm ? dot / norm : 0
  const categories = option.suits.categories ?? []
  if (categories.includes(style.category)) score += 0.5
  if (categories.includes(style.category.split('/')[0]!)) score += 0.25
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
