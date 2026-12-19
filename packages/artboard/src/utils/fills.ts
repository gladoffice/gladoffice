// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { BackgroundImage, Fill, GradientFill, PatternFill, ShapeElement } from '../types'
import { mixColors } from './color'

export function isGradient(fill: Fill): fill is GradientFill {
  return typeof fill === 'object' && fill !== null && 'stops' in fill
}

/** A solid or gradient fill on a shape: it replaces a picture or pattern fill (one at a time). */
export function setShapeFill(el: ShapeElement, fill: Fill) {
  el.fill = fill
  delete el.fillPattern
  delete el.fillImage
}

/** A pattern fill: it replaces a picture or hand-drawn fill; the fill keeps its foreground. */
export function setShapePattern(el: ShapeElement, pattern: PatternFill | null) {
  if (pattern) {
    el.fillPattern = { ...pattern }
    el.fill = pattern.fg
    delete el.fillImage
    delete el.fillSketch
  } else delete el.fillPattern
}

/** A texture fill: it replaces a pattern, picture or hand-drawn fill; the fill stays under it. */
export function setShapeTexture(el: ShapeElement, image: BackgroundImage | null) {
  delete el.fillPattern
  delete el.fillSketch
  if (image) el.fillImage = image
  else delete el.fillImage
}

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

/** PowerPoint's gradient variations: the four directions as CSS angles */
export const VARIATION_DIRECTIONS = { down: 180, right: 90, up: 0, left: 270 } as const

/**
 * A Light or Dark Variation of `color` (PowerPoint's fill menu): light runs from a 60 %
 * tint to the colour, dark from the colour to a 50 % shade, in one of four directions.
 */
export function gradientVariation(
  color: string,
  tone: 'light' | 'dark',
  direction: keyof typeof VARIATION_DIRECTIONS,
): GradientFill {
  const base = mixColors(color, color, 0)
  const stops =
    tone === 'light'
      ? [mixColors(base, '#ffffff', 0.6), base]
      : [base, mixColors(base, '#000000', 0.5)]
  return {
    type: 'linear',
    angle: VARIATION_DIRECTIONS[direction],
    stops: stops.map((c, i) => ({ color: c, offset: i })),
  }
}

/**
 * A top bevel as a lighting gradient (approx): a band round the edge, its width the
 * bevel's, lit from the top left and shaded to the bottom right.
 */
export const BEVEL_LIGHT = [
  { offset: 0, color: '#ffffff', opacity: 0.65 },
  { offset: 0.45, color: '#ffffff', opacity: 0 },
  { offset: 0.55, color: '#000000', opacity: 0 },
  { offset: 1, color: '#000000', opacity: 0.4 },
]
