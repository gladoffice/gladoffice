// SPDX-License-Identifier: Apache-2.0
// Trace image, start to end (docs/spec/svg-editor.md, Trace image › How it traces):
// background → pre-pass → palette (or ink) → gradients → small regions → sub-pixel
// labels → regions in paint order → curve tracer → straight lines and perfect shapes.
import { cornerColor } from '@gladoffice/cutout/colour'
import { centerlines } from './centerline'
import { deltaE, srgbToOklab } from './oklab'
import { findGradientRegions } from './gradient'
import { binarize, quantize } from './palette'
import { prepass } from './prepass'
import { mergeSmallRegions, minRegionArea, regionsOf, vote3 } from './regions'
import type { TraceSettings } from './settings'
import { fitPerfectShape, snapLines } from './shapes'
import { refineLabels } from './subpixel'
import {
  NONE,
  type Gradient,
  type ImageKind,
  type LabelMap,
  type Rgb,
  type Rgba,
  type TraceResult,
  type TracedShape,
} from './types'
import type { Core } from './wasm'

/** Ignore background › By colour clears the palette colours this close (ΔE) to the corners' */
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
  const rgba = withoutSubject(picture, settings, extras)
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

  if (settings.draw === 'centerline' && bw) return centrelineResult(map, settings)

  // flat pictures and illustrations keep the sub-pixel position of their anti-aliased edges
  // (and the slivers that leaves, under 2 picture pixels, join their neighbours)
  let fine =
    kind === 'flat' || kind === 'illustration'
      ? mergeSmallRegions(refineLabels(map, rgba, 2), 8)
      : map
  // Ignore background › By colour: the corner colour goes after the sub-pixel pass, so the
  // edges it leaves keep their anti-aliased position
  if (settings.ignoreBackground === 'color') fine = withoutColour(fine, cornerColor(rgba))
  const background = backgroundOf(fine)
  const shapes = core.trace(regionsOf(fine), coreOptions(settings, fine.scale))
  for (const shape of shapes) {
    const gradient = gradients.get(shape.color)
    if (gradient) shape.gradient = gradient
    else post(shape, settings)
    if (settings.draw === 'stroke') shape.strokeWidth = 1
  }
  return { width: map.width, height: map.height, palette: map.palette, shapes, background }
}

/** Ignore background › Subject: transparent where the subject model sees no subject */
function withoutSubject(picture: Rgba, settings: TraceSettings, extras: TraceExtras): Rgba {
  if (settings.ignoreBackground !== 'subject' || !extras.subject) return picture
  const rgba = { ...picture, data: new Uint8ClampedArray(picture.data) }
  for (let p = 0; p < extras.subject.length; p++)
    rgba.data[p * 4 + 3] = Math.min(rgba.data[p * 4 + 3]!, extras.subject[p]!)
  return rgba
}

/** the label map without the palette colours close to `color` (everywhere, holes too) */
function withoutColour(map: LabelMap, color: Rgb): LabelMap {
  const target = srgbToOklab(...color)
  const clear = map.palette.map((c) => deltaE(srgbToOklab(...c), target) <= BACKGROUND_TOLERANCE)
  if (!clear.includes(true)) return map
  const labels = map.labels.map((l) => (l !== NONE && clear[l] ? NONE : l))
  return { ...map, labels }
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

/** the background colour: the one that holds most of the picture's border, or -1 */
function backgroundOf({ width, height, labels, palette }: LabelMap): number {
  const border = new Float64Array(palette.length)
  for (let p = 0; p < labels.length; p++) {
    const l = labels[p]!
    if (l === NONE) continue
    const x = p % width
    const y = (p - x) / width
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border[l]!++
  }
  let bg = -1
  for (let k = 0; k < palette.length; k++) if (bg < 0 || border[k]! > border[bg]!) bg = k
  return bg >= 0 && border[bg]! >= width + height ? bg : -1
}

/** the settings as the curve tracer's parameters, in label-map pixels */
export function coreOptions(settings: TraceSettings, scale: number) {
  // a turn sharper than this many degrees is a corner (90 keeps a square's corners)
  const corner = { smooth: 135, auto: 90, sharp: 45 }[settings.corners]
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
  // a circle, ellipse or rectangle traces to one outline of a few curves
  const [outline] = shape.subpaths
  if (settings.layers === 'stacked' && shape.subpaths.length === 1 && outline!.length <= 24) {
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
