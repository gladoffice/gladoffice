// SPDX-License-Identifier: Apache-2.0
/**
 * A drawing as SVG (docs/spec/viewers.md, CAD drawing): its layers' paths, one `<path>`
 * per colour, and its text, on the chosen ground, Y up, every line a hairline. The view
 * draws all layers and hides some; Save As SVG writes only the visible ones. DOM-free: the
 * CLI writes DXF → SVG with it.
 */
import { GROUNDS, hex, inkOn, type Ground } from './colors'
import { CLOSE, CURVE, LINE, MOVE } from './geometry'
import type { Drawing, Label } from './parse'

/** every path's style: a hairline (`vector-effect` is not inherited), round ends so a POINT shows */
const STROKE =
  'stroke-width="1" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"'

/** capital height to font size, for Helvetica and its look-alikes */
export const CAP_HEIGHT = 0.718
export const FONT_FAMILY = 'Helvetica, Arial, sans-serif'

export interface SvgOptions {
  ground: Ground
  /** which layers are shown, by index; the layers' own visibility when left out */
  visible?: readonly boolean[]
}

/** [x, y, width, height] of the drawing's extent with a margin; a unit square when empty */
export function paddedExtent(drawing: Drawing): [number, number, number, number] {
  const extent = drawing.extent
  if (!extent) return [0, 0, 1, 1]
  const [minX, minY, maxX, maxY] = extent
  const size = Math.max(maxX - minX, maxY - minY) || 1
  const margin = size * 0.02
  return [
    minX - margin,
    minY - margin,
    Math.max(maxX - minX, size * 1e-3) + 2 * margin,
    Math.max(maxY - minY, size * 1e-3) + 2 * margin,
  ]
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
export const escapeXml = (text: string): string => text.replace(/[&<>"']/g, (c) => ESCAPES[c]!)

/** numbers to a millionth of the drawing's size */
function formatter(drawing: Drawing): (n: number) => string {
  const [, , width, height] = paddedExtent(drawing)
  const digits = Math.min(8, Math.max(0, Math.ceil(6 - Math.log10(Math.max(width, height)))))
  return (n) => {
    const text = n.toFixed(digits)
    return digits ? text.replace(/\.?0+$/, '') || '0' : text
  }
}

/** SVG path data, Y flipped */
function pathData(path: number[], f: (n: number) => string): string {
  let d = ''
  for (let i = 0; i < path.length;) {
    const op = path[i++]!
    if (op === CLOSE) {
      d += 'Z'
      continue
    }
    const n = op === CURVE ? 3 : 1
    d += op === MOVE ? 'M' : op === LINE ? 'L' : 'C'
    for (let k = 0; k < n; k++, i += 2) d += `${k ? ' ' : ''}${f(path[i]!)} ${f(-path[i + 1]!)}`
  }
  return d
}

function labelSvg(label: Label, ink: string, f: (n: number) => string): string {
  const degrees = (-label.rotation * 180) / Math.PI
  const anchor = ['start', 'middle', 'end'][label.align]
  // a fitted line (Aligned, Fit) is squeezed or stretched to its length
  const fit =
    label.length === undefined
      ? ''
      : ` textLength="${f(label.length)}" lengthAdjust="spacingAndGlyphs"`
  const lines = label.lines
    .map((line, i) => `<tspan x="0" y="${f(i * label.spacing)}"${fit}>${escapeXml(line)}</tspan>`)
    .join('')
  return (
    `<text transform="translate(${f(label.x)} ${f(-label.y)})${degrees ? ` rotate(${+degrees.toFixed(3)})` : ''}"` +
    ` font-size="${f(label.height / CAP_HEIGHT)}" fill="${ink}"` +
    `${anchor === 'start' ? '' : ` text-anchor="${anchor}"`} xml:space="preserve">${lines}</text>`
  )
}

/**
 * The drawing's layers as SVG groups (`<g data-layer>`), Y flipped. With `all`, every
 * layer is written and the hidden ones get `display="none"` (the view toggles them);
 * else only the visible layers.
 */
export function svgLayers(drawing: Drawing, options: SvgOptions & { all?: boolean }): string {
  const f = formatter(drawing)
  const visible = options.visible ?? drawing.layers.map((layer) => layer.visible)
  const groups = drawing.layers.map(() => new Map<string, string[]>())
  const texts = drawing.layers.map(() => [] as string[])
  const inks = new Map<number, string>()
  const ink = (color: number) => {
    let value = inks.get(color)
    if (!value) inks.set(color, (value = hex(inkOn(color, options.ground))))
    return value
  }
  const wanted = (layer: number) => options.all || visible[layer]
  for (const shape of drawing.shapes) {
    if (!wanted(shape.layer)) continue
    const key = `${ink(shape.color)}${shape.fill ? 'f' : 's'}`
    const group = groups[shape.layer]!
    let parts = group.get(key)
    if (!parts) group.set(key, (parts = []))
    parts.push(pathData(shape.path, f))
  }
  for (const label of drawing.labels)
    if (wanted(label.layer)) texts[label.layer]!.push(labelSvg(label, ink(label.color), f))
  let out = ''
  drawing.layers.forEach((layer, index) => {
    if (!wanted(index)) return
    const paths = [...groups[index]!].map(([key, parts]) => {
      const color = key.slice(0, 7)
      const paint = key.endsWith('f')
        ? `fill="${color}" fill-rule="evenodd" stroke="${color}"`
        : `fill="none" stroke="${color}"`
      return `<path ${paint} ${STROKE} d="${parts.join('')}"/>`
    })
    if (!paths.length && !texts[index]!.length) return
    out +=
      `<g data-layer="${index}" data-name="${escapeXml(layer.name)}"${visible[index] ? '' : ' display="none"'}>` +
      paths.join('') +
      texts[index]!.join('') +
      '</g>'
  })
  return out
}

/**
 * The drawing as an SVG file on its ground: the visible layers, the real line colours, the
 * extent as the view box. `width` and `height` set its size in pixels (the PNG writer).
 */
export function drawingToSvg(
  drawing: Drawing,
  options: SvgOptions & { width?: number; height?: number },
): string {
  const f = formatter(drawing)
  const [x, y, width, height] = paddedExtent(drawing)
  const box = `${f(x)} ${f(-(y + height))} ${f(width)} ${f(height)}`
  const size =
    options.width && options.height ? ` width="${options.width}" height="${options.height}"` : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"${size}>` +
    `<rect x="${f(x)}" y="${f(-(y + height))}" width="${f(width)}" height="${f(height)}" fill="${hex(GROUNDS[options.ground])}"/>` +
    `<g font-family="${FONT_FAMILY}">${svgLayers(drawing, options)}</g></svg>`
  )
}
