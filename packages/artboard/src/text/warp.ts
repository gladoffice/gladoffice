// SPDX-License-Identifier: Apache-2.0
import type { TextElement } from '../types'

/**
 * WordArt text warp (docs/spec/editors.md, WordArt): PowerPoint's `prstTxWarp` presets
 * that follow a line (arches, circles, waves) draw the text along that line, stretched to
 * fill it. Envelope presets (inflate, chevron, slant…) draw the text unwarped (approx).
 */

/** the presets drawn along a path; the pour variants draw as their single-line forms */
const PATHS: Record<string, string> = {
  textArchUp: 'archUp',
  textArchUpPour: 'archUp',
  textArchDown: 'archDown',
  textArchDownPour: 'archDown',
  textCircle: 'circle',
  textCirclePour: 'circle',
  textWave1: 'wave1',
  textWave2: 'wave2',
  textWave4: 'wave2',
  textDoubleWave1: 'doubleWave',
}

/** whether a preset draws along a path here */
export const warpDrawn = (preset: string | undefined): boolean => !!preset && preset in PATHS

const n = (v: number) => Math.round(v * 100) / 100

/**
 * The line a warped box's text runs along, in the box's px (null: drawn unwarped). An
 * arch or circle keeps the glyphs inside the box: its baseline is one ascent in from the
 * edge it follows.
 */
export function warpPath(
  el: Pick<TextElement, 'warp' | 'width' | 'height' | 'fontSize'>,
): string | null {
  const kind = el.warp && PATHS[el.warp.preset]
  if (!kind) return null
  const w = Math.max(1, el.width)
  const h = Math.max(1, el.height)
  const cx = w / 2
  const cy = h / 2
  const ascent = Math.min(el.fontSize * 0.8, cx, cy)
  if (kind === 'archUp' || kind === 'circle') {
    const rx = Math.max(1, cx - ascent)
    const ry = Math.max(1, cy - ascent)
    const left = `M ${n(cx - rx)} ${n(cy)}`
    const over = `A ${n(rx)} ${n(ry)} 0 0 1 ${n(cx + rx)} ${n(cy)}`
    // a circle runs on round under the box's middle, back to where it started
    return kind === 'circle'
      ? `${left} ${over} A ${n(rx)} ${n(ry)} 0 0 1 ${n(cx - rx)} ${n(cy)}`
      : `${left} ${over}`
  }
  if (kind === 'archDown') {
    // the glyphs stand on the lower arc, their tops towards the middle
    const rx = Math.max(1, cx - el.fontSize * 0.2)
    const ry = Math.max(1, cy - el.fontSize * 0.2)
    return `M ${n(cx - rx)} ${n(cy)} A ${n(rx)} ${n(ry)} 0 0 0 ${n(cx + rx)} ${n(cy)}`
  }
  // waves: a sine through the middle, the baseline half an ascent below it
  const periods = kind === 'doubleWave' ? 2 : 1
  const sign = kind === 'wave2' ? -1 : 1
  const amp = Math.max(0, Math.min(h * 0.18, (h - el.fontSize) / 2))
  const base = cy + ascent / 2
  const points: string[] = []
  for (let i = 0; i <= 48; i++) {
    const x = (w * i) / 48
    const y = base - sign * amp * Math.sin((2 * Math.PI * periods * i) / 48)
    points.push(`${i ? 'L' : 'M'} ${n(x)} ${n(y)}`)
  }
  return points.join(' ')
}

/** the path's length, to stretch the text over (an ellipse by Ramanujan's formula) */
export function warpLength(
  el: Pick<TextElement, 'warp' | 'width' | 'height' | 'fontSize'>,
): number {
  const d = warpPath(el)
  if (!d) return 0
  const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number)
  if (d.includes('A')) {
    const [rx, ry] = [nums[2]!, nums[3]!]
    const full = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)))
    return d.split('A').length > 2 ? full : full / 2
  }
  let length = 0
  for (let i = 2; i + 1 < nums.length; i += 2)
    length += Math.hypot(nums[i]! - nums[i - 2]!, nums[i + 1]! - nums[i - 1]!)
  return length
}
