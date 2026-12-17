// SPDX-License-Identifier: Apache-2.0
// Trace image, start to end (docs/spec/svg-editor.md, Trace image › How it traces):
// background → pre-pass → palette (or ink) → gradients → small regions → sub-pixel
// labels → regions in paint order → curve tracer → straight lines and perfect shapes.
import { cornerColor } from '@gladoffice/cutout/colour'
import { centerlines } from './centerline'
import { sharpenCorners } from './corners'
import { deltaE, srgbToOklab } from './oklab'
import { detectKind } from './detect'
import { mergeRamps, regionGradients } from './gradient'
import { downscale } from './metrics'
import { binarize, quantize } from './palette'
import { prepass } from './prepass'
import {
  counters,
  mergeSmallRegions,
  minRegionArea,
  NO_REGION,
  regionsOf,
  vote3,
  type Regions,
} from './regions'
import { presetSettings, type TraceSettings } from './settings'
import { fitPerfectShape, fitPolygon, perfectPath, snapLines } from './shapes'
import { withShine } from './shine'
import { refineLabels } from './subpixel'
import {
  NONE,
  type Gradient,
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

/**
 * Automatic (the dialog's first settings): the preset of the picture's kind. A flat picture
 * or illustration that is mostly colour ramps (an icon) traces them as gradients, with
 * little smoothing, like a logo.
 */
export function autoSettings(picture: Rgba): TraceSettings {
  const kind = detectKind(picture)
  const settings = presetSettings(kind)
  if (kind !== 'flat' && kind !== 'illustration') return settings
  const small = downscale(picture, 256)
  const bands = mergeSmallRegions(
    quantize(prepass(small, kind), {
      colors: 0,
      detail: settings.detail,
      palette: null,
      snapEdges: true,
    }),
    minRegionArea(settings.detail, small.width, small.height),
  )
  const { map, gradients } = mergeRamps(bands, small)
  const shaded = regionGradients(map, small, gradients)
  let opaque = 0
  let ramps = 0
  let flatOnShading = 0
  for (const label of map.labels) {
    if (label === NONE) continue
    opaque++
    if (gradients.has(label)) ramps++
    else if (shaded.has(label)) flatOnShading++
  }
  // flat colours on one shaded background (text on a gradient) trace as a flat picture
  const onShading = kind === 'illustration' && ramps === 0 && flatOnShading >= opaque * 0.5
  if (onShading) return { ...presetSettings('flat'), gradients: true }
  return ramps + flatOnShading >= opaque * RAMP_SHARE
    ? { ...settings, gradients: true, smoothness: Math.min(settings.smoothness, 25) }
    : settings
}

/** the share of a picture its ramps must cover to turn Gradients on */
const RAMP_SHARE = 0.3

/** a fitted corner radius (px) from which a rounded rectangle is round on purpose */
const ROUNDED = 3.5

export async function tracePicture(
  core: Core,
  picture: Rgba,
  settings: TraceSettings,
  extras: TraceExtras = {},
): Promise<TraceResult> {
  const kind = settings.preset
  const rgba = withoutSubject(picture, settings, extras)
  const clean = prepass(rgba, kind)
  const bw = settings.mode === 'bw'
  let map = bw
    ? binarize(clean, kind === 'lineart')
    : quantize(clean, {
        colors: settings.colors,
        detail: settings.detail,
        palette: settings.palette,
        snapEdges: kind === 'flat' || settings.gradients,
        flatColours: kind === 'flat',
      })
  // a strict palette's darkest colour is the ink of a black-and-white trace
  const strict = settings.palette?.strict ? settings.palette.colors : []
  if (bw && strict.length)
    map.palette = [strict.reduce((a, b) => (srgbToOklab(...b)[0] < srgbToOklab(...a)[0] ? b : a))]
  if (kind === 'photo') map = vote3(map)
  map = mergeSmallRegions(
    map,
    minRegionArea(settings.detail, map.width, map.height),
    kind === 'flat',
  )
  const bands = map
  let gradients = new Map<number, Gradient>()
  // a strict palette's colours are the only fills, so its bands never merge into ramps
  if (settings.gradients && !bw && !settings.palette?.strict) {
    ;({ map, gradients } = mergeRamps(map, clean))
    for (const [c, gradient] of regionGradients(map, clean, gradients)) gradients.set(c, gradient)
  }

  if (settings.draw === 'centerline' && bw) return centrelineResult(map, settings)

  // flat pictures and illustrations keep the sub-pixel position of their anti-aliased edges
  // (and the slivers that leaves, under 2 picture pixels, join their neighbours)
  // (the sub-pixel pass reads the bands' own colours; their ramps merge after it)
  let fine =
    kind === 'flat' || kind === 'illustration'
      ? carryLabels(mergeSmallRegions(refineLabels(bands, rgba, 2), 8, kind === 'flat'), bands, map)
      : map
  // Ignore background › By colour: the corner colour goes after the sub-pixel pass, so the
  // edges it leaves keep their anti-aliased position
  if (settings.ignoreBackground === 'color') fine = withoutColour(fine, cornerColor(rgba))
  const background = backgroundOf(fine)
  const regions = regionsOf(fine, kind === 'flat')
  let shapes = await core.trace(regions, coreOptions(settings, fine.scale))
  // a stacked flat picture's counters (background-coloured regions inside one other region)
  // are holes in that region's shape, not shapes of the background's colour on top of it
  const boxes = regionBoxes(regions)
  for (const shape of shapes) {
    const gradient = gradients.get(shape.color)
    if (gradient) shape.gradient = gradient
    // logos and text: a photo's or a drawing's turns are no glyph corners
    const sharp =
      kind === 'flat' && settings.corners !== 'smooth'
        ? shape.subpaths.map(sharpenCorners)
        : shape.subpaths
    // a circle or a rounded rectangle is fitted from the outline as the tracer drew it,
    // whose rounding the pass would square; but a fitted radius under ROUNDED is the
    // tracer's own rounding of a square corner (a square traced at an em of 24 fits 2.9 px,
    // a true 2 px radius 3.7 px), so that corner goes sharp
    const plain = { ...shape }
    if (sharp.some((sub, i) => sub !== shape.subpaths[i]) && settings.layers === 'stacked')
      post(plain, settings, boxes)
    const fitted = plain.shape
    if (fitted && (fitted.type !== 'rect' || fitted.r === 0 || fitted.r >= ROUNDED))
      Object.assign(shape, plain)
    else {
      shape.subpaths = sharp
      post(shape, settings, boxes)
    }
    if (settings.draw === 'stroke') shape.strokeWidth = 1
  }
  if (kind === 'flat' && settings.layers === 'stacked' && background >= 0)
    shapes = withCounters(shapes, regions, background)
  let result = { width: map.width, height: map.height, palette: map.palette, shapes, background }
  if (gradients.size && settings.layers === 'stacked' && settings.draw === 'fill')
    result = withShine(result, rgba, regions, boxes)
  for (const shape of result.shapes) delete shape.region
  return result
}

/** each counter's outline joins the shape around it as an even-odd hole */
function withCounters(shapes: TracedShape[], regions: Regions, background: number) {
  const { around, onGround } = counters(regions, background)
  const byRegion = new Map(shapes.map((s) => [s.region, s]))
  const holes = new Set<TracedShape>()
  for (const shape of shapes) {
    if (shape.region === undefined || regions.color[shape.region] !== background) continue
    const outer = byRegion.get(around[shape.region]!)
    // the shape around lies below it (stacked, so it covers the counter), on the background
    // alone (so the hole shows the background colour), and keeps its fill
    if (!outer || outer.region! > shape.region || !onGround[outer.region!]) continue
    if (outer.gradient || shape.gradient || outer.shape || shape.strokeWidth) continue
    // the counter keeps the outline it was fitted to (a perfect rectangle's sharp corners)
    outer.subpaths.push(...(shape.shape ? [perfectPath(shape.shape)] : shape.subpaths))
    outer.evenOdd = true
    holes.add(shape)
  }
  return holes.size ? shapes.filter((s) => !holes.has(s)) : shapes
}

/** Ignore background › Subject: transparent where the subject model sees no subject */
export function withoutSubject(picture: Rgba, settings: TraceSettings, extras: TraceExtras): Rgba {
  // a mask found for the picture at another Quality does not fit: none rather than a wrong one
  if (
    settings.ignoreBackground !== 'subject' ||
    extras.subject?.length !== picture.width * picture.height
  )
    return picture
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

/**
 * `fine` (a finer copy of `before`) relabelled as `after` relabels `before`: a fine pixel
 * takes the new label of the picture pixel under it, or of a neighbour of that pixel, that
 * had its label.
 */
function carryLabels(fine: LabelMap, before: LabelMap, after: LabelMap): LabelMap {
  if (after === before) return fine
  const { width, height } = before
  const k = fine.scale / before.scale
  const labels = fine.labels.slice()
  for (let y = 0, i = 0; y < fine.height; y++)
    for (let x = 0; x < fine.width; x++, i++) {
      const px = Math.min(width - 1, Math.floor(x / k))
      const py = Math.min(height - 1, Math.floor(y / k))
      const p = py * width + px
      const near = [
        p,
        px > 0 ? p - 1 : p,
        px < width - 1 ? p + 1 : p,
        py > 0 ? p - width : p,
        py < height - 1 ? p + width : p,
      ]
      const q = near.find((n) => before.labels[n] === labels[i])
      if (q !== undefined) labels[i] = after.labels[q]!
    }
  return { ...fine, labels, palette: after.palette }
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
function coreOptions(settings: TraceSettings, scale: number) {
  // a turn sharper than this many degrees is a corner (90 keeps a square's corners)
  const corner = { smooth: 135, auto: 90, sharp: 60 }[settings.corners]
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
function post(shape: TracedShape, settings: TraceSettings, boxes: Float64Array) {
  if (!settings.perfectShapes) return
  shape.subpaths = shape.subpaths.map((sub) => snapLines(sub, 0.75))
  // a circle, ellipse or (rounded) rectangle traces to one outline of a few dozen curves;
  // a large one may stray a little further from the exact shape than a small one
  const [outline] = shape.subpaths
  if (settings.layers !== 'stacked' || shape.subpaths.length !== 1 || outline!.length > 64) return
  const points = outline!.flatMap((c) => (c.type === 'Z' ? [] : [c]))
  const xs = points.map((c) => c.x)
  const ys = points.map((c) => c.y)
  const w = Math.max(...xs) - Math.min(...xs)
  const h = Math.max(...ys) - Math.min(...ys)
  const size = Math.max(w, h)
  // the tolerance grows with the shape, but never past a fifth of its short side (a thin bar)
  const perfect = fitPerfectShape(
    shape.subpaths,
    Math.max(1, Math.min(size * 0.012, Math.min(w, h) * 0.2)),
  )
  // in a flat picture an outline that is no circle or rectangle but has straight sides (a
  // star) becomes that polygon, its corners sharp
  if (!perfect && !shape.gradient && settings.preset === 'flat') {
    const polygon = fitPolygon(shape.subpaths, Math.max(1, size * 0.005))
    if (polygon) shape.subpaths = [polygon]
  }
  // a gradient is in picture coordinates: it stays on a shape that is not turned
  if (!perfect || (shape.gradient && perfect.rotation)) return
  shape.shape = perfect
  // an upright rectangle's sides are where its region's own pixels end, when the fitted
  // curves (which bow a little) put them within a pixel and a half of there
  const r = shape.region
  if (perfect.type !== 'rect' || perfect.rotation || r === undefined) return
  const [left, top, right, bottom] = boxes.subarray(r * 4, r * 4 + 4)
  const sides = [perfect.x, perfect.y, perfect.x + perfect.width, perfect.y + perfect.height]
  if ([left!, top!, right!, bottom!].every((v, i) => Math.abs(v - sides[i]!) <= 1.5))
    Object.assign(perfect, { x: left, y: top, width: right! - left!, height: bottom! - top! })
}

/** each region's own pixels' bounds [left, top, right, bottom], in picture pixels */
function regionBoxes({ width, labels, color, scale }: Regions): Float64Array {
  const boxes = new Float64Array(color.length * 4)
  for (let r = 0; r < color.length; r++)
    boxes.set([Infinity, Infinity, -Infinity, -Infinity], r * 4)
  for (let p = 0; p < labels.length; p++) {
    const r = labels[p]!
    if (r === NO_REGION) continue
    const x = p % width
    const y = (p - x) / width
    const b = r * 4
    boxes[b] = Math.min(boxes[b]!, x / scale)
    boxes[b + 1] = Math.min(boxes[b + 1]!, y / scale)
    boxes[b + 2] = Math.max(boxes[b + 2]!, (x + 1) / scale)
    boxes[b + 3] = Math.max(boxes[b + 3]!, (y + 1) / scale)
  }
  return boxes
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
