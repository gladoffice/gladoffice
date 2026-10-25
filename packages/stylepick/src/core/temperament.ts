// SPDX-License-Identifier: Apache-2.0
/** Temperament vectors, similarity and the derived dials (design SPEC sections 2 and 9). */
import { AXES, type Vector } from './data'

export const ZERO: Vector = Object.fromEntries(AXES.map((a) => [a, 0])) as Vector

export function vec(v: Partial<Vector> | undefined): Vector {
  return Object.fromEntries(AXES.map((a) => [a, v?.[a] ?? 0])) as Vector
}

export function dot(a: Partial<Vector>, b: Partial<Vector>): number {
  return AXES.reduce((s, k) => s + (a[k] ?? 0) * (b[k] ?? 0), 0)
}

export function norm(a: Partial<Vector>): number {
  return Math.sqrt(dot(a, a))
}

/** Cosine similarity; two zero vectors (or one) give 0 (SPEC 9). */
export function cosine(a: Partial<Vector>, b: Partial<Vector>): number {
  const n = norm(a) * norm(b)
  return n === 0 ? 0 : dot(a, b) / n
}

export function distance(a: Partial<Vector>, b: Partial<Vector>): number {
  return Math.sqrt(AXES.reduce((s, k) => s + ((a[k] ?? 0) - (b[k] ?? 0)) ** 2, 0))
}

/** Style similarity: 0.7 × cosine of temperaments + 0.3 × same family (SPEC 9, D15). */
export function styleSimilarity(
  a: { temperament: Vector; family: string },
  b: { temperament: Vector; family: string },
): number {
  return 0.7 * cosine(a.temperament, b.temperament) + 0.3 * (a.family === b.family ? 1 : 0)
}

/** Weighted mean of vectors; returns ZERO when there is no weight. */
export function weightedMean(items: { v: Vector; w: number }[]): Vector {
  const total = items.reduce((s, x) => s + x.w, 0)
  if (!total) return { ...ZERO }
  return Object.fromEntries(
    AXES.map((a) => [a, items.reduce((s, x) => s + x.v[a] * x.w, 0) / total]),
  ) as Vector
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const round2 = (x: number) => Math.round(x * 100) / 100

export function roundVector(v: Vector): Vector {
  return Object.fromEntries(AXES.map((a) => [a, round2(v[a])])) as Vector
}

/**
 * Derived dials (SPEC 2), each 1–10. Skipped dimensions count as 5.
 * VARIANCE = round(layout variance × 0.7 + (5.5 + fidelity + 0.5 intensity) × 0.3)
 * DENSITY = density dial (+1 for the dense layout)
 * ENERGY = round(style 0.35 + tone 0.25 + voice 0.2 + motion 0.2), style = 5.5 + 0.9 int + 0.9 bold + 0.4 lum
 */
export function dials(input: {
  t: Vector
  layoutVariance: number | null
  densityDial: number | null
  denseLayout: boolean
  toneEnergy: number | null
  voiceEnergy: number | null
  motionEnergy: number | null
}): { variance: number; density: number; energy: number } {
  const t = input.t
  const variance = Math.round(
    (input.layoutVariance ?? 5) * 0.7 + (5.5 + 1.0 * t.fidelity + 0.5 * t.intensity) * 0.3,
  )
  const density = (input.densityDial ?? 5) + (input.denseLayout ? 1 : 0)
  const styleEnergy = 5.5 + 0.9 * t.intensity + 0.9 * t.boldness + 0.4 * t.luminance
  const energy = Math.round(
    styleEnergy * 0.35 +
      (input.toneEnergy ?? 5) * 0.25 +
      (input.voiceEnergy ?? 5) * 0.2 +
      (input.motionEnergy ?? 5) * 0.2,
  )
  return {
    variance: clamp(variance, 1, 10),
    density: clamp(density, 1, 10),
    energy: clamp(energy, 1, 10),
  }
}

/** softmax (temperature 1) over scores → [p1, p2] of the top two (SPEC 9 "Confidence"). */
export function confidence(scores: number[]): { p1: number; p2: number; certain: boolean } {
  if (!scores.length) return { p1: 0, p2: 0, certain: false }
  const max = Math.max(...scores)
  const exps = scores.map((s) => Math.exp(s - max))
  const sum = exps.reduce((a, b) => a + b, 0)
  const ps = exps.map((e) => e / sum).sort((a, b) => b - a)
  const p1 = ps[0]!
  const p2 = ps[1] ?? 0
  return { p1: round2(p1), p2: round2(p2), certain: p1 >= 0.6 && p1 - p2 >= 0.25 }
}
