// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { Fill, GradientFill } from '../types'

export function isGradient(fill: Fill): fill is GradientFill {
  return typeof fill === 'object' && fill !== null && 'stops' in fill
}

/** CSS background value for a fill */
export function fillToCss(fill: Fill): string {
  if (!isGradient(fill)) return fill
  const stops = fill.stops
    .slice()
    .sort((a, b) => a.offset - b.offset)
    .map((s) => `${s.color} ${Math.round(s.offset * 100)}%`)
    .join(', ')
  if (fill.type === 'radial') return `radial-gradient(circle at center, ${stops})`
  return `linear-gradient(${fill.angle}deg, ${stops})`
}

/** A flat color representative of the fill (for swatches / palettes) */
export function fillPrimaryColor(fill: Fill): string {
  if (!isGradient(fill)) return fill
  return fill.stops[0]?.color ?? '#000000'
}

/** SVG gradient definition props; used by shape rendering */
export function gradientSvgStops(fill: GradientFill) {
  return fill.stops
    .slice()
    .sort((a, b) => a.offset - b.offset)
    .map((s) => ({ offset: `${Math.round(s.offset * 100)}%`, color: s.color }))
}

/** Convert CSS gradient angle (0=up, cw) to SVG x1/y1/x2/y2 unit coords */
export function gradientSvgCoords(angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  const x = Math.cos(rad)
  const y = Math.sin(rad)
  return {
    x1: `${(0.5 - x / 2) * 100}%`,
    y1: `${(0.5 - y / 2) * 100}%`,
    x2: `${(0.5 + x / 2) * 100}%`,
    y2: `${(0.5 + y / 2) * 100}%`,
  }
}
