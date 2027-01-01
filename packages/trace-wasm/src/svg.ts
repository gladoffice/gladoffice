// SPDX-License-Identifier: Apache-2.0
// A traced result as SVG markup (the dialog's preview and its size figure) and path data.
import { formatColor } from '@gladoffice/ui/color'
import type {
  PathCommand,
  Gradient,
  PerfectShape,
  Rgb,
  TraceResult,
  TracedShape,
  TracedText,
} from './types'

/** `#rrggbb` of a palette colour */
export const hex = ([r, g, b]: Rgb) => formatColor({ r, g, b, a: 1 })

const num = (v: number, decimals: number) => String(Number(v.toFixed(decimals)))

function pathData(subpaths: PathCommand[][], decimals = 2): string {
  const n = (v: number) => num(v, decimals)
  return subpaths
    .flat()
    .map((c) =>
      c.type === 'Z'
        ? 'Z'
        : c.type === 'C'
          ? `C${n(c.x1)} ${n(c.y1)} ${n(c.x2)} ${n(c.y2)} ${n(c.x)} ${n(c.y)}`
          : `${c.type}${n(c.x)} ${n(c.y)}`,
    )
    .join('')
}

function gradientMarkup(id: string, g: Gradient, d: number): string {
  const stops = g.stops
    .map((s) => {
      const opacity = s.opacity === undefined ? '' : ` stop-opacity="${num(s.opacity, 3)}"`
      return `<stop offset="${num(s.offset, 3)}" stop-color="${hex(s.color)}"${opacity}/>`
    })
    .join('')
  return g.type === 'linear'
    ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(g.x1, d)}" y1="${num(g.y1, d)}" x2="${num(g.x2, d)}" y2="${num(g.y2, d)}">${stops}</linearGradient>`
    : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${num(g.cx, d)}" cy="${num(g.cy, d)}" r="${num(g.r, d)}">${stops}</radialGradient>`
}

function shapeMarkup(s: PerfectShape, paint: string, d: number): string {
  const n = (v: number) => num(v, d)
  if (s.type === 'ellipse')
    return `<ellipse cx="${n(s.cx)}" cy="${n(s.cy)}" rx="${n(s.rx)}" ry="${n(s.ry)}"${s.rotation ? ` transform="rotate(${n(s.rotation)} ${n(s.cx)} ${n(s.cy)})"` : ''} ${paint}/>`
  const cx = s.x + s.width / 2
  const cy = s.y + s.height / 2
  return `<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.width)}" height="${n(s.height)}"${s.r ? ` rx="${n(s.r)}"` : ''}${s.rotation ? ` transform="rotate(${n(s.rotation)} ${n(cx)} ${n(cy)})"` : ''} ${paint}/>`
}

export function toSvg(result: TraceResult, decimals = 2): string {
  const defs: string[] = []
  const body = result.shapes.map((shape: TracedShape, i) => {
    let fill = hex(result.palette[shape.color]!)
    if (shape.gradient) {
      defs.push(gradientMarkup(`g${i}`, shape.gradient, decimals))
      fill = `url(#g${i})`
    }
    const paint =
      shape.strokeWidth !== undefined
        ? `fill="none" stroke="${fill}" stroke-width="${num(shape.strokeWidth, decimals)}" stroke-linecap="round" stroke-linejoin="round"`
        : `fill="${fill}"${shape.evenOdd ? ' fill-rule="evenodd"' : ''}`
    return shape.shape
      ? shapeMarkup(shape.shape, paint, decimals)
      : `<path d="${pathData(shape.subpaths, decimals)}" ${paint}/>`
  })
  const texts = (result.texts ?? []).map((t) => textMarkup(t, decimals))
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${result.width} ${result.height}" width="${result.width}" height="${result.height}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body.join('')}${texts.join('')}</svg>`
}

/** as its outline: the preview is an image, which loads no font */
function textMarkup(t: TracedText, d: number): string {
  const n = (v: number) => num(v, d)
  const path = t.outline.map((p) => `M${p.map((v) => num(v * t.size, d)).join(' ')}Z`).join('')
  return `<path d="${path}" transform="translate(${n(t.x)} ${n(t.y)}) rotate(${n(t.rotation)})" fill="${t.color}"/>`
}
