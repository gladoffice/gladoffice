// SPDX-License-Identifier: Apache-2.0
import type { Paint } from '../../model/types'

/** Colour conversions behind the colour picker. */

interface RGBA {
  r: number
  g: number
  b: number
  a: number
}
interface HSV {
  h: number
  s: number
  v: number
}

export function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

function byte(value: number): string {
  return Math.round(clamp(value, 0, 255))
    .toString(16)
    .padStart(2, '0')
}

export function parseColor(color: string): RGBA {
  const hex = color.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i)
  if (hex) {
    const value =
      hex[1].length === 3
        ? hex[1]
            .split('')
            .map((part) => part + part)
            .join('')
        : hex[1]
    return {
      r: Number.parseInt(value.slice(0, 2), 16),
      g: Number.parseInt(value.slice(2, 4), 16),
      b: Number.parseInt(value.slice(4, 6), 16),
      a: 1,
    }
  }
  const rgb = color.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  )
  if (rgb) {
    return {
      r: clamp(Number(rgb[1]), 0, 255),
      g: clamp(Number(rgb[2]), 0, 255),
      b: clamp(Number(rgb[3]), 0, 255),
      a: clamp(rgb[4] === undefined ? 1 : Number(rgb[4])),
    }
  }
  return { r: 79, g: 140, b: 255, a: 1 }
}

export function rgbaString(color: RGBA): string {
  return color.a >= 0.999
    ? hexColor(color)
    : `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${Number(color.a.toFixed(3))})`
}

export function rgbToHsv(color: RGBA): HSV {
  const r = color.r / 255
  const g = color.g / 255
  const b = color.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let h = 0
  if (delta !== 0) {
    if (max === r) h = 60 * (((g - b) / delta) % 6)
    else if (max === g) h = 60 * ((b - r) / delta + 2)
    else h = 60 * ((r - g) / delta + 4)
  }
  return { h: h < 0 ? h + 360 : h, s: max === 0 ? 0 : delta / max, v: max }
}

export function hsvToRgb(hsv: HSV, alpha: number): RGBA {
  const chroma = hsv.v * hsv.s
  const section = hsv.h / 60
  const x = chroma * (1 - Math.abs((section % 2) - 1))
  const m = hsv.v - chroma
  let rgb: [number, number, number]
  if (section < 1) rgb = [chroma, x, 0]
  else if (section < 2) rgb = [x, chroma, 0]
  else if (section < 3) rgb = [0, chroma, x]
  else if (section < 4) rgb = [0, x, chroma]
  else if (section < 5) rgb = [x, 0, chroma]
  else rgb = [chroma, 0, x]
  return { r: (rgb[0] + m) * 255, g: (rgb[1] + m) * 255, b: (rgb[2] + m) * 255, a: alpha }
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
export function hexColor(color: RGBA): string {
  return `#${byte(color.r)}${byte(color.g)}${byte(color.b)}`
}
