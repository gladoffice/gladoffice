// SPDX-License-Identifier: Apache-2.0
import { formatColor, parseColor as parseCssColor, type Rgba } from '@gladoffice/ui/color'
import type { Paint } from '../../model/types'

/** Colour conversions behind the colour picker. */

/** The picker's colour: any CSS colour the suite reads, else the default blue. */
export function parseColor(color: string): Rgba {
  return parseCssColor(color) ?? { r: 79, g: 140, b: 255, a: 1 }
}

export function rgbaString(color: Rgba): string {
  return color.a >= 0.999
    ? hexColor(color)
    : `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${Number(color.a.toFixed(3))})`
}

export function paintPreview(paint: Paint): string {
  if (paint.kind === 'none') return 'transparent'
  if (paint.kind === 'solid') return paint.color
  const stops = [...paint.stops]
    .sort((a, b) => a.offset - b.offset)
    .map(
      (stop) =>
        `${rgbaString({ ...parseColor(stop.color), a: stop.opacity })} ${stop.offset * 100}%`,
    )
    .join(', ')
  if (paint.kind === 'radial-gradient') return `radial-gradient(circle, ${stops})`
  const dx = paint.to.x - paint.from.x
  const dy = paint.to.y - paint.from.y
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90
  return `linear-gradient(${angle}deg, ${stops})`
}

export function defaultGradient(color: string): Paint {
  return {
    kind: 'linear-gradient',
    from: { x: 0, y: 0 },
    to: { x: 100, y: 0 },
    stops: [
      { offset: 0, color, opacity: 1 },
      { offset: 1, color: '#a9d0ff', opacity: 1 },
    ],
  }
}

type Box = { x: number; y: number; width: number; height: number }

/**
 * A picker's edit made to another selected layer's paint, across that layer's own box: a
 * gradient edit (an angle, a stop) changes each layer's own gradient, not a copy of the
 * first one's.
 */
export type PaintEdit = (paint: Paint, box?: Box) => Paint

// + 0 turns -0 into 0
const round = (value: number) => Math.round(value * 100) / 100 + 0

/**
 * A radial gradient centred in `box` (the shape's own box) with half its longer side as
 * radius, stops as `defaultGradient`; without a box it sits on 0 to 100 like that one
 * (docs/spec/svg-editor.md, Radial gradients).
 */
export function defaultRadialGradient(color: string, box?: Box): Paint {
  const { x, y, width, height } = box ?? { x: 0, y: 0, width: 100, height: 100 }
  return {
    kind: 'radial-gradient',
    center: { x: round(x + width / 2), y: round(y + height / 2) },
    radius: round(Math.max(width, height) / 2) || 50,
    stops: [
      { offset: 0, color, opacity: 1 },
      { offset: 1, color: '#a9d0ff', opacity: 1 },
    ],
  }
}

type LinearGradient = Extract<Paint, { kind: 'linear-gradient' }>

/** The gradient's direction in whole degrees, 0 to 359: 0 runs left to right, 90 top to bottom. */
export function gradientAngle(paint: LinearGradient): number {
  const degrees = (Math.atan2(paint.to.y - paint.from.y, paint.to.x - paint.from.x) * 180) / Math.PI
  return ((Math.round(degrees) % 360) + 360) % 360
}

/**
 * The gradient turned to `angle` degrees (docs/spec/svg-editor.md, Gradient direction):
 * its line runs through the centre of `box` (the shape's own box) and is as long as the
 * box's extent in that direction; without a box the current line turns about its middle.
 */
export function gradientAtAngle(paint: LinearGradient, angle: number, box?: Box): LinearGradient {
  const radians = (angle * Math.PI) / 180
  const dx = Math.cos(radians)
  const dy = Math.sin(radians)
  const centre = box
    ? { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    : { x: (paint.from.x + paint.to.x) / 2, y: (paint.from.y + paint.to.y) / 2 }
  const half = box
    ? (Math.abs(box.width * dx) + Math.abs(box.height * dy)) / 2
    : Math.hypot(paint.to.x - paint.from.x, paint.to.y - paint.from.y) / 2 || 50
  return {
    ...paint,
    from: { x: round(centre.x - dx * half), y: round(centre.y - dy * half) },
    to: { x: round(centre.x + dx * half), y: round(centre.y + dy * half) },
  }
}

/** `#rrggbb` of a colour, alpha dropped. */
export function hexColor(color: Rgba): string {
  return formatColor({ ...color, a: 1 })
}
