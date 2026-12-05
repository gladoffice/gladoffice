// SPDX-License-Identifier: Apache-2.0
// An SVG asset's main colours for the library index (docs/spec/svg-asset-library.md, 14,
// `colours`): every painted shape's area goes to its paint's colour name, named by the image
// library's own rule (`colourName`); the names with a large enough share are the main ones.
// Runs when the index is built, never in the app.
import { colourBits } from '@gladoffice/platform/picture-colours.mjs'
import { colourName } from '@gladoffice/templates/picture-records'
import { shapePoints } from './geometry.mjs'
import { descendants, parseXml } from './xml.mjs'

/** a colour name with at least this share of the painted area is a main colour */
const MAIN_SHARE = 0.12
/** at most this many main colours */
const MOST = 4

/** elements that paint nothing themselves (definitions, metadata) */
const UNPAINTED = new Set([
  'defs',
  'metadata',
  'title',
  'desc',
  'style',
  'clipPath',
  'mask',
  'symbol',
  'pattern',
  'marker',
  'linearGradient',
  'radialGradient',
  'filter',
])

/** the properties a shape inherits from its groups (opacity multiplies instead) */
const INHERITED = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity']

/** An element's presentation properties: its attributes, then its `style` declarations. */
function ownProperties(element) {
  const own = {}
  for (const name of [...INHERITED, 'opacity', 'display', 'stop-color', 'stop-opacity'])
    if (element.attrs.has(name)) own[name] = element.attrs.get(name).trim()
  for (const rule of (element.attrs.get('style') ?? '').split(';')) {
    const at = rule.indexOf(':')
    if (at > 0) own[rule.slice(0, at).trim()] = rule.slice(at + 1).trim()
  }
  return own
}

const number = (value, fallback) => {
  const n = Number.parseFloat(value)
  return Number.isFinite(n) ? n : fallback
}
const hex2 = (n) =>
  Math.round(Math.min(255, Math.max(0, n)))
    .toString(16)
    .padStart(2, '0')

/** A paint as `#RRGGBB` (upper case, as `colourName` reads it), or null for none or unknown. */
function paintHex(value) {
  const text = String(value ?? '')
    .trim()
    .toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(text)) return text.toUpperCase()
  if (/^#[0-9a-f]{3}$/.test(text))
    return `#${[...text.slice(1)].map((c) => c + c).join('')}`.toUpperCase()
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(text)
  if (rgb)
    return `#${rgb
      .slice(1, 4)
      .map((c) => hex2(Number(c)))
      .join('')}`.toUpperCase()
  if (text === 'black') return '#000000'
  if (text === 'white') return '#FFFFFF'
  return null
}

/** The signed shoelace area of a point list, its subpaths summed (a reversed hole subtracts). */
function outlineArea(points) {
  const starts = [0, ...(points.starts ?? []), points.length]
  const rings = []
  for (let s = 0; s + 1 < starts.length; s++) rings.push(points.slice(starts[s], starts[s + 1]))
  // each subpath counts whole, whichever way it is drawn; one inside an odd number of others
  // is a hole and takes its area away (the even-odd reading, which a nonzero hole drawn the
  // other way round agrees with)
  let area = 0
  for (const ring of rings) {
    const depth = rings.filter((other) => other !== ring && inside(ring[0], other)).length
    area += (depth % 2 ? -1 : 1) * ringArea(ring)
  }
  return Math.max(0, area)
}

/** One closed ring's shoelace area, unsigned. */
function ringArea(ring) {
  let twice = 0
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[(i + 1) % ring.length]
    twice += x1 * y2 - x2 * y1
  }
  return Math.abs(twice) / 2
}

/** Whether a point lies inside a ring (ray casting). */
function inside([x, y], ring) {
  let within = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within
  }
  return within
}

/** The length of a point list's drawn lines (no line into a subpath's start). */
function outlineLength(points, closed) {
  const starts = new Set(points.starts ?? [])
  let length = 0
  for (let i = 1; i < points.length; i++)
    if (!starts.has(i))
      length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  if (closed && points.length > 2)
    length += Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1])
  return length
}

/**
 * The colours a paint stands for, each with its share: a plain colour is one; a gradient's
 * stops share evenly (`url(#id)`, its stops or those of the gradient it links to).
 */
function paintColours(value, gradients) {
  const ref = /^url\(\s*#([^)\s]+)\s*\)/.exec(String(value ?? '').trim())
  if (!ref) {
    const hex = paintHex(value)
    return hex ? [[hex, 1]] : []
  }
  let gradient = gradients.get(ref[1])
  for (let hops = 0; gradient && hops < 4; hops++) {
    const stops = gradient.children.filter((child) => child.name === 'stop')
    if (stops.length) {
      const hexes = stops
        .map((stop) => {
          const own = ownProperties(stop)
          return number(own['stop-opacity'], 1) > 0
            ? paintHex(own['stop-color'] ?? '#000000')
            : null
        })
        .filter(Boolean)
      return hexes.map((hex) => [hex, 1 / hexes.length])
    }
    const link = (gradient.attrs.get('href') ?? gradient.attrs.get('xlink:href') ?? '').replace(
      /^#/,
      '',
    )
    gradient = gradients.get(link)
  }
  return []
}

/**
 * The painted area of every colour name in an SVG text: each shape's fill area and stroke
 * (length × width), after its own and its groups' paint and opacity.
 * @returns {Map<string, number>} colour name → area
 */
function paintedAreas(svgText) {
  const { root } = parseXml(svgText)
  const gradients = new Map()
  for (const element of descendants(root))
    if (element.name === 'linearGradient' || element.name === 'radialGradient') {
      const id = element.attrs.get('id')
      if (id) gradients.set(id, element)
    }
  const areas = new Map()
  const add = (paint, area) => {
    if (!(area > 0)) return
    for (const [hex, share] of paintColours(paint, gradients)) {
      const name = colourName(hex)
      if (name) areas.set(name, (areas.get(name) ?? 0) + area * share)
    }
  }
  const walk = (element, inherited, opacity) => {
    if (UNPAINTED.has(element.name)) return
    const own = ownProperties(element)
    if (own.display === 'none') return
    const props = { ...inherited }
    for (const name of INHERITED) if (own[name] !== undefined) props[name] = own[name]
    const alpha = opacity * Math.min(1, Math.max(0, number(own.opacity, 1)))
    const points = shapePoints(element)
    if (points.length) {
      const fill = props.fill ?? '#000000'
      if (element.name !== 'line' && fill !== 'none')
        add(fill, outlineArea(points) * alpha * number(props['fill-opacity'], 1))
      const stroke = props.stroke
      if (stroke && stroke !== 'none') {
        const closed = !['path', 'line', 'polyline'].includes(element.name)
        add(
          stroke,
          outlineLength(points, closed) *
            number(props['stroke-width'], 1) *
            alpha *
            number(props['stroke-opacity'], 1),
        )
      }
    }
    for (const child of element.children) walk(child, props, alpha)
  }
  walk(root, {}, 1)
  return areas
}

/**
 * An SVG asset's main colours as the index keeps them: a bit per colour name
 * (`COLOUR_NAMES`); each name with at least 12 % of the painted area, at most four, the
 * largest first; the largest alone when none reaches it; 0 for a drawing with no paint.
 */
export function assetColours(svgText) {
  const areas = [...paintedAreas(svgText)].sort((a, b) => b[1] - a[1])
  const total = areas.reduce((sum, [, area]) => sum + area, 0)
  if (!total) return 0
  const main = areas.filter(([, area]) => area / total >= MAIN_SHARE).slice(0, MOST)
  return colourBits((main.length ? main : areas.slice(0, 1)).map(([name]) => name))
}
