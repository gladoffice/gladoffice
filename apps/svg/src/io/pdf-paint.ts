// SPDX-License-Identifier: Apache-2.0
/**
 * Colours and gradients of the SVG editor's PDF export (io/pdf-export.ts): CSS colours as
 * PDF RGB channels, linear and radial gradients as PDF shading patterns (axial and radial,
 * padded past the ends as SVG's `spreadMethod="pad"`).
 */
import type { PDFDocument, PDFName, PDFPage } from 'pdf-lib'
import type { Matrix } from '../model/geometry'
import type { GradientStop, Paint } from '../model/types'
import { parseColor } from './svg-import-style'

/** channels 0–1 */
export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

/** A CSS colour (hex, rgb(a), a name) as channels 0–1; null when it is none of them. */
export function rgbaOf(color: string): Rgba | null {
  const text = parseColor(color)
  if (!text) return null
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(text)
  if (hex)
    return {
      r: parseInt(hex[1]!, 16) / 255,
      g: parseInt(hex[2]!, 16) / 255,
      b: parseInt(hex[3]!, 16) / 255,
      a: 1,
    }
  const rgba = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(text)
  if (!rgba) return null
  return {
    r: Number(rgba[1]) / 255,
    g: Number(rgba[2]) / 255,
    b: Number(rgba[3]) / 255,
    a: Number(rgba[4]),
  }
}

/** A stop or its colour is see-through: a PDF shading has no alpha, so it is drawn opaque. */
export function stopsHaveAlpha(stops: readonly GradientStop[]): boolean {
  return stops.some((stop) => stop.opacity < 1 || (rgbaOf(stop.color)?.a ?? 1) < 1)
}

type Gradient = Extract<Paint, { kind: 'linear-gradient' | 'radial-gradient' }>

/** The stops as a PDF function of t in 0–1: one segment, or segments stitched together. */
function stopFunction(pdf: PDFDocument, stops: readonly GradientStop[]) {
  const sorted: { offset: number; rgb: number[] }[] = []
  let last = 0
  for (const stop of [...stops].sort((a, b) => a.offset - b.offset)) {
    // offsets only grow, as SVG clamps them
    last = Math.max(last, Math.min(1, Math.max(0, stop.offset)))
    const color = rgbaOf(stop.color) ?? { r: 0, g: 0, b: 0, a: 1 }
    sorted.push({ offset: last, rgb: [color.r, color.g, color.b].map(round) })
  }
  if (!sorted.length) sorted.push({ offset: 0, rgb: [0, 0, 0] })
  // the end colours run on to 0 and 1
  if (sorted[0]!.offset > 0) sorted.unshift({ ...sorted[0]!, offset: 0 })
  if (sorted.at(-1)!.offset < 1) sorted.push({ ...sorted.at(-1)!, offset: 1 })
  if (sorted.length === 1) sorted.push({ ...sorted[0]!, offset: 1 })
  const segment = (from: (typeof sorted)[number], to: (typeof sorted)[number]) =>
    pdf.context.obj({ FunctionType: 2, Domain: [0, 1], C0: from.rgb, C1: to.rgb, N: 1 })
  if (sorted.length === 2) return segment(sorted[0]!, sorted[1]!)
  const functions = []
  const bounds: number[] = []
  const encode: number[] = []
  for (let i = 1; i < sorted.length; i++) {
    functions.push(segment(sorted[i - 1]!, sorted[i]!))
    if (i < sorted.length - 1) bounds.push(round(sorted[i]!.offset))
    encode.push(0, 1)
  }
  return pdf.context.obj({
    FunctionType: 3,
    Domain: [0, 1],
    Functions: functions,
    Bounds: bounds,
    Encode: encode,
  })
}

/**
 * A shading pattern for `paint` on `page`; `matrix` maps the shape's own space (where the
 * gradient's points are) to the page's default space. Its name in the page's resources.
 */
export function gradientPattern(
  lib: typeof import('pdf-lib'),
  pdf: PDFDocument,
  page: PDFPage,
  paint: Gradient,
  matrix: Matrix,
  tag: string,
): PDFName {
  const { PDFName: Name, PDFDict } = lib
  const coords =
    paint.kind === 'linear-gradient'
      ? [paint.from.x, paint.from.y, paint.to.x, paint.to.y]
      : [
          (paint.focal ?? paint.center).x,
          (paint.focal ?? paint.center).y,
          0,
          paint.center.x,
          paint.center.y,
          Math.max(0, paint.radius),
        ]
  const shading = pdf.context.obj({
    ShadingType: paint.kind === 'linear-gradient' ? 2 : 3,
    ColorSpace: 'DeviceRGB',
    Coords: coords.map(round),
    Function: stopFunction(pdf, paint.stops),
    Extend: [true, true],
  })
  const pattern = pdf.context.register(
    pdf.context.obj({
      Type: 'Pattern',
      PatternType: 2,
      Shading: shading,
      Matrix: [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f].map(round),
    }),
  )
  const { Resources } = page.node.normalizedEntries()
  let patterns = Resources.lookupMaybe(Name.of('Pattern'), PDFDict)
  if (!patterns) {
    patterns = pdf.context.obj({})
    Resources.set(Name.of('Pattern'), patterns)
  }
  const name = Name.of(tag)
  patterns.set(name, pattern)
  return name
}

const round = (value: number) => Math.round(value * 10000) / 10000
