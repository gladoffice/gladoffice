// SPDX-License-Identifier: Apache-2.0
// An SVG path in the shape library's 0 0 100 100 viewBox → PowerPoint custom geometry
// (absolute M/L/C/Q/Z in the shape's own EMU space, from `absoluteCommands`).
import { absoluteCommands } from '@gladoffice/artboard/model'
import type { CustGeomPath } from '@gladoffice/pptx-engine/custgeom'

/** The path scaled from the 0–100 viewBox to a `w` × `h` shape (EMU). */
export function pathToCustGeom(d: string, w: number, h: number): CustGeomPath {
  const sx = w / 100
  const sy = h / 100
  const round = (n: number) => Math.round(n * 1000) / 1000
  return {
    w,
    h,
    cmds: absoluteCommands(d).map((c) => ({
      op: c.op,
      pts: c.pts.map((v, i) => round(i % 2 ? v * sy : v * sx)),
    })),
  }
}

const short = (n: number) => String(Math.round(n * 1000) / 1000)

/**
 * A path drawn in a `w` × `h` box (px) as a shape path in the 0 0 100 100 viewBox:
 * absolute M/L/C/Q/Z (arcs become cubics), so it stretches with the shape.
 */
export function viewBoxPath(d: string, w: number, h: number): string {
  const sx = 100 / Math.max(w, 1e-6)
  const sy = 100 / Math.max(h, 1e-6)
  return absoluteCommands(d)
    .map((c) => c.op + c.pts.map((v, i) => short(i % 2 ? v * sy : v * sx)).join(' '))
    .join('')
}

/** A closed polygon (`x0, y0, x1, y1…` in a `w` × `h` box) as a shape path. */
export function polygonPath(points: number[], w: number, h: number): string {
  const xy = (i: number) => `${short((points[i]! * 100) / w)} ${short((points[i + 1]! * 100) / h)}`
  let d = `M${xy(0)}`
  for (let i = 2; i + 1 < points.length; i += 2) d += `L${xy(i)}`
  return `${d}Z`
}

/** A rectangle with corner radius `r` (px) in a `w` × `h` box, as a shape path. */
export function roundRectPath(r: number, w: number, h: number): string {
  const rx = short((Math.min(r, w / 2) * 100) / w)
  const ry = short((Math.min(r, h / 2) * 100) / h)
  const x2 = short(100 - Number(rx))
  const y2 = short(100 - Number(ry))
  return (
    `M${rx} 0H${x2}A${rx} ${ry} 0 0 1 100 ${ry}V${y2}A${rx} ${ry} 0 0 1 ${x2} 100` +
    `H${rx}A${rx} ${ry} 0 0 1 0 ${y2}V${ry}A${rx} ${ry} 0 0 1 ${rx} 0Z`
  )
}
