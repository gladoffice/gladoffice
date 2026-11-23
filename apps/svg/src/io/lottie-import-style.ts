// SPDX-License-Identifier: Apache-2.0
// Lottie import, part 3: colours and the fill and stroke of a shape list.
import { clamp } from '../model/geometry'
import type { Paint, Stroke } from '../model/types'
import {
  type JsonObject,
  type ImportContext,
  type StyleResult,
  type TrackSpec,
  fail,
  objectAt,
  arrayAt,
  numberAt,
  stringAt,
  warn,
  decodeScalar,
  readProperty,
  propertyTrack,
} from './lottie-import-read'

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

function readFill(
  item: JsonObject,
  path: string,
  context: ImportContext,
): { paint: Paint; tracks: TrackSpec[] } {
  const color = readProperty(item.c, `${path}.c`, [0, 0, 0, 1], decodeColor, context)
  const opacity = readProperty(item.o, `${path}.o`, 100, decodeScalar, context)
  if (opacity.keyframes)
    warn(
      context,
      `Animated fill opacity at ${path}.o is unsupported; its first value was used.`,
      'io.lottie.animatedFillOpacity',
      { path },
    )
  const alpha = clamp(opacity.value / 100)
  const tracks: TrackSpec[] = []
  if (color.keyframes) {
    tracks.push({
      property: 'fillColor',
      keyframes: color.keyframes.map((keyframe) => ({
        ...keyframe,
        value: colorString(keyframe.value, alpha),
      })),
    })
  }
  return { paint: { kind: 'solid', color: colorString(color.value, alpha) }, tracks }
}

function readStroke(
  item: JsonObject,
  path: string,
  context: ImportContext,
): { stroke: Stroke; tracks: TrackSpec[] } {
  const color = readProperty(item.c, `${path}.c`, [0, 0, 0, 1], decodeColor, context)
  const opacity = readProperty(item.o, `${path}.o`, 100, decodeScalar, context)
  if (opacity.keyframes)
    warn(
      context,
      `Animated stroke opacity at ${path}.o is unsupported; its first value was used.`,
      'io.lottie.animatedStrokeOpacity',
      { path },
    )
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
  const alpha = clamp(opacity.value / 100)
  const tracks: TrackSpec[] = []
  if (color.keyframes) {
    tracks.push({
      property: 'strokeColor',
      keyframes: color.keyframes.map((keyframe) => ({
        ...keyframe,
        value: colorString(keyframe.value, alpha),
      })),
    })
  }
  const widthTrack = propertyTrack('strokeWidth', width)
  if (widthTrack) tracks.push(widthTrack)
  if (dashOffsetTrack) tracks.push(dashOffsetTrack)
  return {
    stroke: {
      paint: { kind: 'solid', color: colorString(color.value, alpha) },
      width: Math.max(0, width.value),
      cap: lineCaps[capNumber] ?? 'butt',
      join: lineJoins[joinNumber] ?? 'miter',
      dash,
      dashOffset,
    },
    tracks,
  }
}

export function readStyle(items: JsonObject[], path: string, context: ImportContext): StyleResult {
  let fill: Paint = { kind: 'none' }
  let stroke: Stroke | null = null
  const tracks: TrackSpec[] = []
  let foundFill = false
  let foundStroke = false
  items.forEach((item, index) => {
    if (item.ty === 'gf' || item.ty === 'gs') {
      warn(
        context,
        `Gradient shape at ${path}[${index}] is unsupported and was skipped.`,
        'io.lottie.unsupportedGradient',
        { path: `${path}[${index}]` },
      )
    } else if (item.ty === 'fl' && item.hd !== true) {
      if (foundFill)
        warn(
          context,
          `Multiple fills at ${path} were reduced to the first supported fill.`,
          'io.lottie.multipleFills',
          { path },
        )
      if (!foundFill) {
        const result = readFill(item, `${path}[${index}]`, context)
        fill = result.paint
        tracks.push(...result.tracks)
        foundFill = true
      }
    } else if (item.ty === 'st' && item.hd !== true) {
      if (foundStroke)
        warn(
          context,
          `Multiple strokes at ${path} were reduced to the first supported stroke.`,
          'io.lottie.multipleStrokes',
          { path },
        )
      if (!foundStroke) {
        const result = readStroke(item, `${path}[${index}]`, context)
        stroke = result.stroke
        tracks.push(...result.tracks)
        foundStroke = true
      }
    }
  })
  return { fill, stroke, tracks }
}
