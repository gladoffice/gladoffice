// SPDX-License-Identifier: Apache-2.0
// Lottie import, part 3: colours, gradients and the fill and stroke of a shape list.
import { parseColor } from '@gladoffice/ui/color'
import { clamp, cleanNumber, transformPaint } from '../model/geometry'
import type { GradientStop, Paint, Stroke, Vec2 } from '../model/types'
import {
  type GeometryResult,
  type JsonObject,
  type ImportContext,
  type ParsedProperty,
  type StyleResult,
  type TrackSpec,
  fail,
  objectAt,
  arrayAt,
  numberAt,
  stringAt,
  warn,
  decodeScalar,
  decodeVector,
  readProperty,
  propertyTrack,
} from './lottie-import-read'
import { bakedTrack, valueAt } from './lottie-import-sample'

function decodeColor(value: unknown, path: string): number[] {
  const color = arrayAt(value, path)
  if (color.length < 3) fail(`${path} must contain RGB values`)
  return [
    numberAt(color[0], `${path}[0]`),
    numberAt(color[1], `${path}[1]`),
    numberAt(color[2], `${path}[2]`),
    color[3] === undefined ? 1 : numberAt(color[3], `${path}[3]`),
  ]
}

function byte(value: number): string {
  return Math.round(clamp(value) * 255)
    .toString(16)
    .padStart(2, '0')
}

export function colorString(value: number[], opacity = 1): string {
  const alpha = clamp((value[3] ?? 1) * opacity)
  const red = Math.round(clamp(value[0]) * 255)
  const green = Math.round(clamp(value[1]) * 255)
  const blue = Math.round(clamp(value[2]) * 255)
  if (alpha >= 1 - 1e-9) return `#${byte(value[0])}${byte(value[1])}${byte(value[2])}`
  return `rgba(${red},${green},${blue},${Number(alpha.toFixed(6))})`
}

type Painted = { paint: Paint; tracks: TrackSpec[] }

/** A solid `c` and `o` (fl, st): an animated opacity is baked into the colour track's alpha. */
function readSolid(
  item: JsonObject,
  path: string,
  property: 'fillColor' | 'strokeColor',
  context: ImportContext,
): Painted {
  const color = readProperty(item.c, `${path}.c`, [0, 0, 0, 1], decodeColor, context)
  const opacity = readProperty(item.o, `${path}.o`, 100, decodeScalar, context)
  const colorAt = (time: number) =>
    colorString(valueAt(color, time), clamp(valueAt(opacity, time) / 100))
  // the editor interpolates each channel and the alpha linearly: affine in either source
  const track = bakedTrack(property, [color, opacity], colorAt, context, true)
  return {
    paint: { kind: 'solid', color: colorString(color.value, clamp(opacity.value / 100)) },
    tracks: track ? [track] : [],
  }
}

function decodeNumbers(value: unknown, path: string): number[] {
  return arrayAt(value, path).map((part, index) => numberAt(part, `${path}[${index}]`))
}

type Sample = { offset: number; value: number[] }

/** The stops' value at `offset`, linear between them and held beyond the ends. */
function sampleStops(stops: Sample[], offset: number): number[] {
  if (offset <= stops[0].offset) return stops[0].value
  for (let index = 1; index < stops.length; index += 1) {
    const right = stops[index]
    if (offset > right.offset) continue
    const left = stops[index - 1]
    const span = right.offset - left.offset
    const t = span <= 0 ? 1 : (offset - left.offset) / span
    return left.value.map((value, channel) => value + (right.value[channel] - value) * t)
  }
  return stops.at(-1)!.value
}

/**
 * A Lottie gradient's `g.k` (`count` colour stops `[offset, r, g, b]`, then opacity stops
 * `[offset, alpha]`) as editor stops: the opacity stops folded in at every offset of either
 * kind, times `opacity`.
 */
function gradientStops(values: number[], count: number, opacity: number): GradientStop[] {
  const colors: Sample[] = []
  for (let index = 0; index < count && index * 4 + 3 < values.length; index += 1)
    colors.push({ offset: values[index * 4], value: values.slice(index * 4 + 1, index * 4 + 4) })
  if (colors.length === 0) return []
  const alphas: Sample[] = []
  for (let index = colors.length * 4; index + 1 < values.length; index += 2)
    alphas.push({ offset: values[index], value: [values[index + 1]] })
  const offsets = [...colors, ...alphas]
    .map((stop) => stop.offset)
    .sort((left, right) => left - right)
    .filter((offset, index, sorted) => index === 0 || offset - sorted[index - 1] > 1e-9)
  return offsets.map((offset) => ({
    offset: clamp(offset),
    color: colorString([...sampleStops(colors, offset), 1]),
    opacity: clamp((alphas.length > 0 ? sampleStops(alphas, offset)[0] : 1) * opacity),
  }))
}

/**
 * A gradient fill or stroke (gf, gs) in the list's coordinates, as lottie-web draws it: linear
 * from `s` to `e`; radial around `s` with radius `|e − s|` and its focal point at `h` percent
 * of the radius (at most 99), `a` degrees from the `s`→`e` direction. An animated gradient
 * keeps its first value with a warning.
 */
function readGradient(item: JsonObject, path: string, context: ImportContext): Painted {
  const start = readProperty(item.s, `${path}.s`, [0, 0], decodeVector, context)
  const end = readProperty(item.e, `${path}.e`, [0, 0], decodeVector, context)
  const highlight = readProperty(item.h, `${path}.h`, 0, decodeScalar, context)
  const angle = readProperty(item.a, `${path}.a`, 0, decodeScalar, context)
  const opacity = readProperty(item.o, `${path}.o`, 100, decodeScalar, context)
  const gradient = item.g === undefined ? {} : objectAt(item.g, `${path}.g`)
  const count = gradient.p === undefined ? 0 : numberAt(gradient.p, `${path}.g.p`)
  const values = readProperty(gradient.k, `${path}.g.k`, [], decodeNumbers, context)
  const sources: ParsedProperty<unknown>[] = [start, end, highlight, angle, opacity, values]
  if (sources.some((source) => source.keyframes))
    warn(
      context,
      `Animated gradient at ${path} is unsupported; its first value was used.`,
      'io.lottie.animatedGradient',
      { path },
    )
  const stops = gradientStops(values.value, count, clamp(opacity.value / 100))
  if (stops.length === 0) return { paint: { kind: 'none' }, tracks: [] }
  const from = { x: start.value[0], y: start.value[1] }
  const to = { x: end.value[0], y: end.value[1] }
  const type = item.t === undefined ? 1 : numberAt(item.t, `${path}.t`)
  if (type !== 2) return { paint: { kind: 'linear-gradient', from, to, stops }, tracks: [] }
  const radius = Math.hypot(to.x - from.x, to.y - from.y)
  if (radius <= 0) {
    // players draw everything outside a radius of 0 in the last stop
    const last = stops.at(-1)!
    const { r, g, b } = parseColor(last.color)!
    const color = colorString([r / 255, g / 255, b / 255, 1], last.opacity)
    return { paint: { kind: 'solid', color }, tracks: [] }
  }
  const distance = radius * Math.max(-0.99, Math.min(0.99, highlight.value / 100))
  const direction = Math.atan2(to.y - from.y, to.x - from.x) + (angle.value * Math.PI) / 180
  // rounded like the editor's numbers, without trigonometry noise
  const focal = {
    x: cleanNumber(from.x + Math.cos(direction) * distance),
    y: cleanNumber(from.y + Math.sin(direction) * distance),
  }
  return {
    paint: {
      kind: 'radial-gradient',
      center: from,
      radius,
      ...(distance === 0 ? {} : { focal }),
      stops,
    },
    tracks: [],
  }
}

function readFill(item: JsonObject, path: string, context: ImportContext): Painted {
  return item.ty === 'gf'
    ? readGradient(item, path, context)
    : readSolid(item, path, 'fillColor', context)
}

function readStroke(
  item: JsonObject,
  path: string,
  context: ImportContext,
): { stroke: Stroke; tracks: TrackSpec[] } {
  const painted =
    item.ty === 'gs'
      ? readGradient(item, path, context)
      : readSolid(item, path, 'strokeColor', context)
  const width = readProperty(item.w, `${path}.w`, 1, decodeScalar, context)
  const lineCaps: Record<number, Stroke['cap']> = { 1: 'butt', 2: 'round', 3: 'square' }
  const lineJoins: Record<number, Stroke['join']> = { 1: 'miter', 2: 'round', 3: 'bevel' }
  const capNumber = item.lc === undefined ? 1 : numberAt(item.lc, `${path}.lc`)
  const joinNumber = item.lj === undefined ? 1 : numberAt(item.lj, `${path}.lj`)
  if (!lineCaps[capNumber])
    warn(
      context,
      `Unknown line cap at ${path}.lc was replaced with butt.`,
      'io.lottie.unknownLineCap',
      { path },
    )
  if (!lineJoins[joinNumber])
    warn(
      context,
      `Unknown line join at ${path}.lj was replaced with miter.`,
      'io.lottie.unknownLineJoin',
      { path },
    )
  const dash: number[] = []
  let dashOffset = 0
  let dashOffsetTrack: TrackSpec | null = null
  if (item.d !== undefined) {
    arrayAt(item.d, `${path}.d`).forEach((entry, index) => {
      const dashItem = objectAt(entry, `${path}.d[${index}]`)
      const name = stringAt(dashItem.n, `${path}.d[${index}].n`)
      const amount = readProperty(dashItem.v, `${path}.d[${index}].v`, 0, decodeScalar, context)
      if (name === 'd' || name === 'g') {
        dash.push(amount.value)
        if (amount.keyframes)
          warn(
            context,
            `Animated dash lengths at ${path}.d are unsupported; their first values were used.`,
            'io.lottie.animatedDashLengths',
            { path },
          )
      } else if (name === 'o') {
        dashOffset = amount.value
        dashOffsetTrack = propertyTrack('dashOffset', amount)
      } else {
        warn(
          context,
          `Unknown dash entry “${name}” at ${path}.d was ignored.`,
          'io.lottie.unknownDashEntry',
          { name, path },
        )
      }
    })
  }
  const tracks = [...painted.tracks]
  const widthTrack = propertyTrack('strokeWidth', width)
  if (widthTrack) tracks.push(widthTrack)
  if (dashOffsetTrack) tracks.push(dashOffsetTrack)
  return {
    stroke: {
      paint: painted.paint,
      width: Math.max(0, width.value),
      cap: lineCaps[capNumber] ?? 'butt',
      join: lineJoins[joinNumber] ?? 'miter',
      dash,
      dashOffset,
    },
    tracks,
  }
}

/** The fill and stroke of a shape list: its first fill (fl, gf) and its first stroke (st, gs). */
export function readStyle(items: JsonObject[], path: string, context: ImportContext): StyleResult {
  let fill: Paint = { kind: 'none' }
  let stroke: Stroke | null = null
  const tracks: TrackSpec[] = []
  let foundFill = false
  let foundStroke = false
  items.forEach((item, index) => {
    if (item.hd === true) return
    if (item.ty === 'fl' || item.ty === 'gf') {
      if (foundFill)
        warn(
          context,
          `Multiple fills at ${path} were reduced to the first supported fill.`,
          'io.lottie.multipleFills',
          { path },
        )
      else {
        const result = readFill(item, `${path}[${index}]`, context)
        fill = result.paint
        tracks.push(...result.tracks)
        foundFill = true
      }
    } else if (item.ty === 'st' || item.ty === 'gs') {
      if (foundStroke)
        warn(
          context,
          `Multiple strokes at ${path} were reduced to the first supported stroke.`,
          'io.lottie.multipleStrokes',
          { path },
        )
      else {
        const result = readStroke(item, `${path}[${index}]`, context)
        stroke = result.stroke
        tracks.push(...result.tracks)
        foundStroke = true
      }
    }
  })
  return { fill, stroke, tracks }
}

/** `paint` in the coordinates of a shape whose own origin sits at `offset`. */
export function shiftPaint(paint: Paint, offset: Vec2): Paint {
  return transformPaint(paint, { a: 1, b: 0, c: 0, d: 1, e: -offset.x, f: -offset.y })
}

/**
 * A geometry result whose gradients (read in the list's coordinates) are moved into its
 * node's own coordinates (the node's origin sits at `offset`).
 */
export function shiftStyle<T extends GeometryResult>(result: T): T {
  const { node, offset } = result
  if (offset.x === 0 && offset.y === 0) return result
  const stroke = node.stroke && { ...node.stroke, paint: shiftPaint(node.stroke.paint, offset) }
  return { ...result, node: { ...node, fill: shiftPaint(node.fill, offset), stroke } }
}
