// SPDX-License-Identifier: Apache-2.0
// A film's bloom (docs/spec/motion/film-post.md, 11.8): its gain at a moment, its levels'
// blurs (the export's canvas pass, export/video/bloom.ts) and the same numbers as an SVG
// filter (the preview stage, render --time). Pure, DOM-free; loaded with import() only for a
// film with bloom.
import { easing } from '../animation/easing'
import type { Bloom } from './film'

/** the near level: a quarter of the frame; the far level a twelfth, its blur this much wider */
export const NEAR_SCALE = 4
export const FAR_SCALE = 12
export const FAR_WIDER = 2.2

/** the bloom's gain `ms` into the film: its keys eased between, held outside; else `gain` */
export function bloomGain(b: Pick<Bloom, 'gain' | 'keys'>, ms: number): number {
  const keys = b.keys
  if (!keys.length) return b.gain
  if (ms <= keys[0]!.at) return keys[0]!.value
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1]!
    const z = keys[i]!
    if (ms < z.at) {
      const p = (ms - a.at) / (z.at - a.at)
      return a.value + (z.value - a.value) * easing(a.ease)(p)
    }
  }
  return keys[keys.length - 1]!.value
}

/** σ of the near and far blurs in output px of a frame `height` lines high */
export const bloomSigmas = (b: Pick<Bloom, 'radius'>, height: number): [number, number] => {
  const near = (b.radius * height) / 1080
  return [near, near * FAR_WIDER]
}

const num = (v: number) => String(Math.round(v * 1e4) / 1e4)

/**
 * The bloom as an SVG filter `id` for a frame `height` px high on screen (the preview's stage
 * px): the same bright pass per channel, the two levels' blurs at their σ and the gain, added
 * over the picture (outside the frame is see-through, as for the canvas blur). Markup for an
 * `<svg>` of no size.
 */
export function bloomFilter(id: string, b: Bloom, gain: number, height: number): string {
  const [near, far] = bloomSigmas(b, height)
  const k = 1 / (1 - b.threshold)
  const fn = (c: string) =>
    `<feFunc${c} type="linear" slope="${num(k)}" intercept="${num(-b.threshold * k)}"/>`
  return (
    `<svg width="0" height="0" aria-hidden="true" style="position:absolute"><filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">` +
    `<feComponentTransfer in="SourceGraphic" result="bright">${fn('R')}${fn('G')}${fn('B')}</feComponentTransfer>` +
    `<feGaussianBlur in="bright" stdDeviation="${num(near)}" result="near"/>` +
    `<feGaussianBlur in="bright" stdDeviation="${num(far)}" result="far"/>` +
    `<feComposite in="near" in2="far" operator="arithmetic" k2="${num(gain)}" k3="${num(gain)}" result="glow"/>` +
    `<feComposite in="SourceGraphic" in2="glow" operator="arithmetic" k2="1" k3="1"/>` +
    `</filter></svg>`
  )
}
