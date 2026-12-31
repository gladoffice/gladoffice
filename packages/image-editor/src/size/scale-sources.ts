// SPDX-License-Identifier: Apache-2.0
// Text and shape layers' sources scaled with their picture (docs/spec/image-editor.md, Image
// size… and Layer model › Shape layers): a resize by the same factor on both sides keeps them,
// so the next edit draws them at their new size. Pure; a PSD scaled down as it opens uses the
// text's too (fit-editor.ts).
import type { ShapeGeometry, ShapeSource } from '../shape/model'
import type { Affine } from '../text/affine'
import type { TextSource } from '../text/commit'
import type { PenPath } from '../tools/pen/path'
import type { Point } from '../transform'

const scaledPoint = ([x, y]: Point, k: number): Point => [x * k, y * k]
const scaledPath = (path: PenPath, k: number): PenPath => ({
  closed: path.closed,
  anchors: path.anchors.map((a) => ({
    ...a,
    x: a.x * k,
    y: a.y * k,
    in: a.in && scaledPoint(a.in, k),
    out: a.out && scaledPoint(a.out, k),
  })),
})

/** the Text options' lengths in px (src/text/extra.ts): the stroke, the shadow's offset and blur */
const EXTRA_PX = ['strokeWidth', 'shadowX', 'shadowY', 'shadowBlur'] as const

/**
 * a text source scaled with its picture (a PSD scaled down as it opens, a uniform resize): its
 * place, its sizes and every length of its Text options
 */
export function scaleSource(source: TextSource, k: number): TextSource {
  const { spec, box, transform: t } = source
  const size = (n: number) => Math.round(n * k * 100) / 100
  const extra = { ...spec.box?.extra }
  for (const key of EXTRA_PX) {
    const n = extra[key]
    if (typeof n === 'number') extra[key] = size(n)
  }
  return {
    // the same turn or flip about the scaled place
    ...(t ? { transform: [t[0], t[1], t[2], t[3], t[4] * k, t[5] * k] as Affine } : {}),
    spec: {
      ...spec,
      x: spec.x * k,
      y: spec.y * k,
      size: size(spec.size),
      box: { ...spec.box, extra },
      ...(spec.frame
        ? { frame: { width: spec.frame.width * k, height: spec.frame.height * k } }
        : {}),
      ...(spec.path
        ? { path: { path: scaledPath(spec.path.path, k), offset: spec.path.offset * k } }
        : {}),
      ...(spec.runs
        ? {
            runs: spec.runs.map((r) => ({
              text: r.text,
              style: { ...r.style, size: size(r.style.size) },
            })),
          }
        : {}),
    },
    box: [
      Math.floor(box[0] * k),
      Math.floor(box[1] * k),
      Math.ceil(box[2] * k),
      Math.ceil(box[3] * k),
    ],
  }
}

/** a shape source scaled with its picture: its geometry, a corner's radius, a line's and the stroke's width */
export function scaleShape(source: ShapeSource, k: number): ShapeSource {
  const g = source.geometry
  const geometry: ShapeGeometry =
    g.kind === 'line' || g.kind === 'arrow'
      ? { ...g, from: scaledPoint(g.from, k), to: scaledPoint(g.to, k), width: g.width * k }
      : g.kind === 'path'
        ? {
            kind: 'path',
            paths: g.paths.map((path) => scaledPath(path, k)),
          }
        : {
            ...g,
            box: [g.box[0] * k, g.box[1] * k, g.box[2] * k, g.box[3] * k],
            ...(g.kind === 'rounded' ? { radius: g.radius * k } : {}),
          }
  return {
    ...source,
    geometry,
    stroke: source.stroke && { ...source.stroke, width: source.stroke.width * k },
  }
}
