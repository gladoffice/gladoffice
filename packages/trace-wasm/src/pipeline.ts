// SPDX-License-Identifier: Apache-2.0
// Trace image, start to end (docs/spec/svg-editor.md, Trace image › How it traces):
// background → pre-pass → palette (or ink) → gradients → small regions → order →
// sub-pixel labels → curve tracer → straight lines and perfect shapes.
import { cornerColor, removeBackground } from '@gladoffice/cutout/colour'
import { centerlines } from './centerline'
import { findGradientRegions } from './gradient'
import { binarize, quantize } from './palette'
import { prepass } from './prepass'
import { mergeSmallRegions, minRegionArea, vote3 } from './regions'
import type { TraceSettings } from './settings'
import { fitPerfectShape, snapLines } from './shapes'
import { refineLabels } from './subpixel'
import {
  NONE,
  type Gradient,
  type ImageKind,
  type LabelMap,
  type Rgba,
  type TraceResult,
  type TracedShape,
} from './types'
import type { Core } from './wasm'

/** How close (0–100 % of the largest colour distance) Ignore background › By colour clears */
const BACKGROUND_TOLERANCE = 12

export interface TraceExtras {
  /** Ignore background › Subject: the subject mask (0–255 a pixel) at the picture's size */
  subject?: Uint8ClampedArray | undefined
}

export function tracePicture(
  core: Core,
  picture: Rgba,
  settings: TraceSettings,
  extras: TraceExtras = {},
): TraceResult {
  const kind: ImageKind = settings.preset === 'custom' ? 'illustration' : settings.preset
  const rgba = withoutBackground(picture, settings, extras)
  const clean = prepass(rgba, kind)
  const bw = settings.mode === 'bw' || kind === 'lineart'
  let map = bw
    ? binarize(clean, kind === 'lineart')
    : quantize(clean, {
        colors: settings.colors,
        detail: settings.detail,
        palette: settings.palette,
      })
  const gradients = new Map<number, Gradient>()
  if (settings.gradients && !bw) map = withGradients(map, clean, gradients)
  if (kind === 'photo') map = vote3(map)
  map = mergeSmallRegions(map, minRegionArea(settings.detail, map.width, map.height))
  const order = paintOrder(map)
  map = order.map
  const background = order.background

  if (settings.draw === 'centerline' && bw) return centrelineResult(map, settings)

  // flat pictures and illustrations keep the sub-pixel position of their anti-aliased edges
  const fine = kind === 'flat' || kind === 'illustration' ? refineLabels(map, rgba, 2) : map
  const shapes = core.trace(fine, coreOptions(settings, fine.scale))
  for (const shape of shapes) post(shape, settings)
  for (const shape of shapes) {
    const gradient = gradients.get(order.from[shape.color]!)
    if (gradient) shape.gradient = gradient
    if (settings.draw === 'stroke') shape.strokeWidth = 1
  }
  return { width: map.width, height: map.height, palette: map.palette, shapes, background }
}

/** Ignore background: transparent where the corner colour (or what is not the subject) is */
function withoutBackground(picture: Rgba, settings: TraceSettings, extras: TraceExtras): Rgba {
  if (settings.ignoreBackground === 'off') return picture
  const rgba = { ...picture, data: new Uint8ClampedArray(picture.data) }
  if (settings.ignoreBackground === 'color')
    removeBackground(rgba, cornerColor(rgba), BACKGROUND_TOLERANCE, false)
  else if (extras.subject)
    for (let p = 0; p < extras.subject.length; p++)
      rgba.data[p * 4 + 3] = Math.min(rgba.data[p * 4 + 3]!, extras.subject[p]!)
  return rgba
}

/** each smooth-gradient region becomes one colour of its own, remembered with its gradient */
function withGradients(map: LabelMap, rgba: Rgba, gradients: Map<number, Gradient>): LabelMap {
  const palette = [...map.palette]
  const labels = new Uint8Array(map.labels)
  for (const region of findGradientRegions(rgba)) {
    if (palette.length >= NONE - 1) break
    const index = palette.length
    palette.push(region.color)
    gradients.set(index, region.gradient)
    for (let p = 0; p < labels.length; p++)
      if (region.mask[p] && labels[p] !== NONE) labels[p] = index
  }
  return { ...map, labels, palette }
}

/**
 * Bottom to top: the background colour (the commonest on the picture's border) first,
 * then the others from the largest area to the smallest, so small details lie on top.
 * `from[new index]` is the old index. Unused colours sort last and draw nothing.
 */
function paintOrder(map: LabelMap): { map: LabelMap; background: number; from: number[] } {
  const { width, height, labels, palette } = map
  const area = new Float64Array(palette.length)
  const border = new Float64Array(palette.length)
  for (let p = 0; p < labels.length; p++) {
    const l = labels[p]!
    if (l === NONE) continue
    area[l]!++
    const x = p % width
    const y = (p - x) / width
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border[l]!++
  }
  const perimeter = 2 * (width + height)
  let bg = -1
  for (let k = 0; k < palette.length; k++) if (bg < 0 || border[k]! > border[bg]!) bg = k
  // a colour counts as background only when it holds most of the border
  if (bg >= 0 && border[bg]! < perimeter * 0.5) bg = -1
  const from = palette
    .map((_, k) => k)
    .sort((a, b) => (a === bg ? -1 : b === bg ? 1 : area[b]! - area[a]!))
  const to = new Uint8Array(256).fill(NONE)
  from.forEach((old, k) => (to[old] = k))
  const remapped = new Uint8Array(labels.length)
  for (let p = 0; p < labels.length; p++) remapped[p] = to[labels[p]!]!
  return {
    map: { ...map, labels: remapped, palette: from.map((k) => palette[k]!) },
    background: bg < 0 ? -1 : 0,
    from,
  }
}

/** the settings as the curve tracer's parameters, in label-map pixels */
export function coreOptions(settings: TraceSettings, scale: number) {
  const corner = { smooth: 120, auto: 60, sharp: 30 }[settings.corners]
  return {
    cutout: settings.layers === 'cutout',
    cornerThreshold: corner,
    lengthThreshold: 4 * scale,
    spliceThreshold: 45,
    // Smoothness 0 keeps every fitted curve; 100 lets the simplifier move them 3 px
    simplify: (settings.smoothness / 100) * 3 * scale,
    maxIterations: 10,
    decimals: settings.decimals,
  }
}

/** straight lines snap; in stacked layers a lone outline that is a circle, ellipse or rectangle becomes one */
function post(shape: TracedShape, settings: TraceSettings) {
  if (!settings.perfectShapes) return
  shape.subpaths = shape.subpaths.map((sub) => snapLines(sub, 0.75))
  if (settings.layers === 'stacked') {
    const perfect = fitPerfectShape(shape.subpaths, 1)
    if (perfect) shape.shape = perfect
  }
}

function centrelineResult(map: LabelMap, settings: TraceSettings): TraceResult {
  const ink = new Uint8Array(map.labels.length)
  for (let p = 0; p < ink.length; p++) ink[p] = map.labels[p] === NONE ? 0 : 1
  const { subpaths, strokeWidth } = centerlines(ink, map.width, map.height, {
    smoothness: settings.smoothness,
  })
  return {
    width: map.width,
    height: map.height,
    palette: map.palette,
    shapes: subpaths.length ? [{ color: 0, subpaths, strokeWidth }] : [],
    background: -1,
  }
}
