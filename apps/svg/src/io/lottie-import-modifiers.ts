// SPDX-License-Identifier: Apache-2.0
// Lottie import: the shape modifiers (rounded corners, trim paths, merge paths, repeater)
// read and applied to outlines (lottie-import-outline.ts).
import { pathRegion, regionPathData, type Clipper, type MultiPolygon } from '../engine/region'
import { pathDataToCubicPaths } from '../engine/path'
import { decomposeMatrix, multiplyMatrices, type Matrix } from '../model/geometry'
import type { Stroke, Transform } from '../model/types'
import {
  type ImportContext,
  type JsonObject,
  type ParsedProperty,
  type TrackSpec,
  decodeScalar,
  decodeVector,
  readProperty,
  warn,
} from './lottie-import-read'
import {
  FIRST,
  type Outline,
  isStatic,
  outlineData,
  outlineLength,
  roundCorners,
  trimPaths,
  trimRange,
} from './lottie-import-outline'
import { bakedTrack, valueAt } from './lottie-import-sample'

const scalarAt = (
  item: JsonObject,
  key: string,
  path: string,
  fallback: number,
  context: ImportContext,
) => readProperty(item[key], `${path}.${key}`, fallback, decodeScalar, context)

// ---- rounded corners ------------------------------------------------------------------

/** A rounded-corners item's radius (an animated one keeps its first value). */
export function readRoundCorners(item: JsonObject, path: string, context: ImportContext): number {
  const radius = scalarAt(item, 'r', path, 0, context)
  if (radius.keyframes)
    warn(
      context,
      `Animated rounded corners at ${path} are unsupported; their first radius was used.`,
      'io.lottie.animatedRoundCorners',
      { path },
    )
  return Math.max(0, radius.value)
}

export function roundedOutline(outline: Outline, radius: number): Outline {
  return {
    at: (time) => outline.at(time).map((path) => roundCorners(path, radius)),
    sources: outline.sources,
    affine: false,
  }
}

// ---- trim paths -----------------------------------------------------------------------

export interface Trim {
  start: ParsedProperty<number>
  end: ParsedProperty<number>
  offset: ParsedProperty<number>
}

export function readTrim(item: JsonObject, path: string, context: ImportContext): Trim {
  if (item.m === 2)
    warn(
      context,
      `Trim paths at ${path} trim shapes one after another; each shape was trimmed on its own.`,
      'io.lottie.trimIndividually',
      { path },
    )
  return {
    start: scalarAt(item, 's', path, 0, context),
    end: scalarAt(item, 'e', path, 100, context),
    offset: scalarAt(item, 'o', path, 0, context),
  }
}

/** The outline trimmed at every time (the trimmed part baked into the path). */
export function trimmedOutline(outline: Outline, trim: Trim): Outline {
  return {
    at: (time) =>
      trimPaths(
        outline.at(time),
        ...trimRange(
          valueAt(trim.start, time),
          valueAt(trim.end, time),
          valueAt(trim.offset, time),
        ),
      ),
    sources: [...outline.sources, trim.start, trim.end, trim.offset],
    affine: false,
  }
}

export interface DashTrim {
  stroke: Stroke
  tracks: TrackSpec[]
}

const within = (property: ParsedProperty<number>) =>
  (property.keyframes ?? []).every((key) => key.value >= 0 && key.value <= 100)

/**
 * A trim of a still, single outline as its stroke's dash: the visible part one dash of the
 * outline's length `L`. Still ends: dash `[visible, L − visible]` from the start. One end
 * moving while the other stays at 0 % or 100 % (a draw-on): dash `[L, L]` with an offset
 * track, `L · (1 − end)` or `L · (2 − start)`. Null when it takes a baked path.
 */
export function trimAsDash(
  outline: Outline,
  trim: Trim,
  stroke: Stroke,
  context: ImportContext,
): DashTrim | null {
  if (!isStatic(outline) || stroke.dash.length > 0) return null
  const paths = outline.at(FIRST)
  if (paths.length !== 1) return null
  const length = outlineLength(paths)
  if (length <= 0) return null
  const moving = [trim.start, trim.end, trim.offset].filter((property) => property.keyframes)
  if (moving.length === 0) {
    const [s, e] = trimRange(trim.start.value, trim.end.value, trim.offset.value)
    if (e - s >= 1) return { stroke, tracks: [] }
    if (e - s <= 0) return null
    const visible = (e - s) * length
    return {
      stroke: {
        ...stroke,
        dash: [visible, length - visible],
        dashOffset: (((-s * length) % length) + length) % length,
      },
      tracks: [],
    }
  }
  if (moving.length !== 1 || moving[0] === trim.offset || trim.offset.value % 360 !== 0) return null
  const animated = moving[0]
  const still = Math.min(100, Math.max(0, (animated === trim.start ? trim.end : trim.start).value))
  if ((still !== 0 && still !== 100) || !within(animated)) return null
  // the moving end is the end of the visible part when the other stays at 0 %, else its start
  const offset = (value: number) => length * ((still === 0 ? 1 : 2) - value / 100)
  const track = bakedTrack(
    'dashOffset',
    [animated],
    (time) => offset(valueAt(animated, time)),
    context,
    true,
  )
  return {
    stroke: { ...stroke, dash: [length, length], dashOffset: offset(animated.value) },
    tracks: track ? [track] : [],
  }
}

// ---- merge paths ----------------------------------------------------------------------

const IDENTITY: Matrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

export interface Merged {
  outline: Outline
  /** the result has holes that need the even-odd rule */
  evenOdd: boolean
}

/**
 * Merge paths over `outlines` (Lottie order, top first): mode 1 joins their subpaths; modes
 * 2–5 (add, subtract, intersect, exclude) combine still outlines with the boolean ops, the
 * bottom one with the union of the others, as players do. Null when they cannot be merged.
 */
export function mergeOutlines(
  outlines: Outline[],
  mode: number,
  clipper: Clipper | undefined,
): Merged | null {
  if (mode === 1 || outlines.length < 2) {
    return {
      outline: {
        at: (time) => outlines.flatMap((outline) => outline.at(time)),
        sources: outlines.flatMap((outline) => outline.sources),
        // joined contours move as each does: straight when every one does (bakedTrack)
        affine: outlines.every((outline) => outline.affine),
        independent: true,
      },
      evenOdd: false,
    }
  }
  if (!clipper || mode < 2 || mode > 5 || !outlines.every(isStatic)) return null
  const regions = outlines.map(
    (outline) => pathRegion(outlineData(outline.at(FIRST)), IDENTITY, undefined, clipper) ?? [],
  )
  const base = regions.at(-1)!
  const others = regions.slice(0, -1)
  const rest = (): MultiPolygon => clipper.union(others[0], ...others.slice(1))
  const region =
    mode === 2
      ? clipper.union(base, ...others)
      : mode === 3
        ? clipper.difference(base, ...others)
        : mode === 4
          ? clipper.intersection(base, rest())
          : clipper.xor(base, rest())
  const paths = pathDataToCubicPaths(regionPathData(region, IDENTITY)) ?? []
  return {
    outline: { at: () => paths, sources: [], affine: true },
    evenOdd: region.some((polygon) => polygon.length > 1),
  }
}

// ---- repeater -------------------------------------------------------------------------

export interface Repeater {
  copies: number
  /** copy `k` has the repeater's transform applied `k + offset` times */
  offset: number
  /** the last copy on top (`m` 1), else the first */
  above: boolean
  transform: (times: number) => Transform
  opacity: (copy: number) => number
}

const rotationAbout = (degrees: number, ax: number, ay: number): Matrix => {
  const radians = (degrees * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return {
    a: cos,
    b: sin,
    c: -sin,
    d: cos,
    e: ax - cos * ax + sin * ay,
    f: ay - sin * ax - cos * ay,
  }
}

const scaleAbout = (sx: number, sy: number, ax: number, ay: number): Matrix => ({
  a: sx,
  b: 0,
  c: 0,
  d: sy,
  e: ax - sx * ax,
  f: ay - sy * ay,
})

export function readRepeater(item: JsonObject, path: string, context: ImportContext): Repeater {
  const copies = scalarAt(item, 'c', path, 1, context)
  const offset = scalarAt(item, 'o', path, 0, context)
  const transform = (typeof item.tr === 'object' && item.tr !== null ? item.tr : {}) as JsonObject
  const trPath = `${path}.tr`
  const vector = (key: string, fallback: number[]) =>
    readProperty(transform[key], `${trPath}.${key}`, fallback, decodeVector, context)
  const position = vector('p', [0, 0])
  const anchor = vector('a', [0, 0])
  const scale = vector('s', [100, 100])
  const rotation = scalarAt(transform, 'r', trPath, 0, context)
  const startOpacity = scalarAt(transform, 'so', trPath, 100, context)
  const endOpacity = scalarAt(transform, 'eo', trPath, 100, context)
  if (
    [copies, offset, position, anchor, scale, rotation, startOpacity, endOpacity].some(
      (property) => property.keyframes,
    )
  )
    warn(
      context,
      `Animated repeater at ${path} is unsupported; its first values were used.`,
      'io.lottie.animatedRepeater',
      { path },
    )
  const count = Math.max(0, Math.ceil(copies.value))
  const [px, py] = position.value
  const [ax, ay] = anchor.value
  const [sx, sy] = scale.value.map((value) => value / 100)
  return {
    copies: count,
    offset: offset.value,
    above: item.m !== 2,
    // lottie-web's RepeaterModifier: translate · scale · rotate, the last two about the anchor,
    // a fraction of a step moving, scaling and turning by that fraction
    transform: (times) => {
      const whole = Math.trunc(times)
      const part = Math.abs(times - whole)
      const power = (value: number) => value ** Math.abs(whole) * (1 + (value - 1) * part)
      const invert = times < 0
      const scaleX = invert ? 1 / power(sx) : power(sx)
      const scaleY = invert ? 1 / power(sy) : power(sy)
      const matrix = [
        { ...IDENTITY, e: px * times, f: py * times },
        scaleAbout(scaleX, scaleY, ax, ay),
        rotationAbout(rotation.value * times, ax, ay),
      ].reduce(multiplyMatrices)
      return decomposeMatrix(matrix).transform
    },
    opacity: (copy) => {
      const share = count > 1 ? copy / (count - 1) : 0
      return Math.min(
        1,
        Math.max(0, (startOpacity.value + (endOpacity.value - startOpacity.value) * share) / 100),
      )
    },
  }
}
