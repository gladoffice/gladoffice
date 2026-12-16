// SPDX-License-Identifier: Apache-2.0
// The set styles (docs/spec/svg-asset-library.md, 4. Styles, Set styles; owner, 2026-11-21):
// the looks of four outside CC0 illustration sets (Humaaans, Open Peeps, Kenney Toon Characters 1,
// Kenney Shape Characters), whose drawings are re-cut for the rigs. They are not our own styles, so
// the checker's rules that measure our own style (proportion rows, hand and shoulder size, the
// cartoon outline, shaded-game's value spread) do not apply to them; every rule of the format, the
// rig and the joints does.
//   base 'flat-cut': solid fills, no outline strokes round filled shapes, no gradients, at most three stroke widths.
//   gradients: linear gradients are allowed (one bone per gradient, as everywhere); no outline-stroke rule.
// `source` is the set id a delivery's provenance record names; `set`, `author`, `url` and `palette`
// make the credit line (import.mjs, ASSET-MODIFICATIONS.md).
// The isometric and hand-drawn styles (owner, 2026-12-03) are our own; their rules are at the end.

import { direction, shapeSegments } from './geometry.mjs'

/**
 * The set styles by id: `base` the rule family, `gradients` whether linear gradients are allowed,
 * `bytes` the size limit, and the set's credit.
 */
export const SET_STYLES = {
  humaaans: {
    base: 'flat-cut',
    gradients: false,
    bytes: 40960,
    source: 'humaaans',
    set: 'Humaaans',
    author: 'Pablo Stanley',
    url: 'https://www.humaaans.com/',
  },
  'open-peeps': {
    base: 'flat-cut',
    gradients: false,
    bytes: 81920,
    source: 'open-peeps',
    set: 'Open Peeps',
    author: 'Pablo Stanley',
    url: 'https://www.openpeeps.com/',
    palette: true,
  },
  'kenney-toon': {
    base: null,
    gradients: true,
    bytes: 81920,
    source: 'kenney-toon-characters-1',
    set: 'Toon Characters 1',
    author: 'Kenney',
    url: 'https://kenney.nl/assets/toon-characters-1',
  },
  'kenney-shape': {
    base: null,
    gradients: true,
    bytes: 81920,
    source: 'kenney-shape-characters',
    set: 'Shape Characters',
    author: 'Kenney',
    url: 'https://kenney.nl/assets/shape-characters',
  },
}

/** Whether the style is one of the set styles. */
export const isSetStyle = (style) => Object.hasOwn(SET_STYLES, style)

/**
 * The isometric and hand-drawn styles (section 4; owner, 2026-12-03): `bytes` the size limit,
 * `swatches` the swatch count range, `rigs` the rigs they may use.
 */
export const DRAWN_STYLES = {
  isometric: { bytes: 40960, swatches: [4, 6], rigs: ['none', 'parts'] },
  'hand-drawn': { bytes: 81920, swatches: [2, 6], rigs: ['none', 'parts'] },
}

/** Size limit in bytes for an asset of this style and category (section 1). */
export function sizeLimit(style, category) {
  const base =
    SET_STYLES[style]?.bytes ??
    DRAWN_STYLES[style]?.bytes ??
    (style === 'shaded-game' ? 81920 : 40960)
  return category === 'buildings' ? Math.round(base * 1.5) : base
}

/** The least and most swatches an asset of the style has (section 3). */
export const swatchRange = (style) =>
  style === 'mono-line' ? [2, 4] : (DRAWN_STYLES[style]?.swatches ?? [4, 6])

/**
 * The style rules of section 4 for one asset. `facts` come from the checker's pass over the
 * file: the metadata (`m`, `meta` when it was read), `strokes` and `shapes`, the `longerSide`,
 * `mayBeBlank` and `partPosition` (section 9), how many gradients and shapes both filled and
 * stroked there are, the swatches that fill and stroke, and whether an outline swatch exists.
 */
export function checkStyle(style, facts, error, warn) {
  const { meta, strokes, longerSide, mayBeBlank, gradientCount, filledAndStroked } = facts
  checkStrokeWidths(style, strokes, longerSide, mayBeBlank, error, warn)
  if (meta) checkDrawnStyle({ style, ...facts, error, warn })
  if (gradientCount && style !== 'shaded-game' && !SET_STYLES[style]?.gradients)
    error('style', `gradients are for shaded-game only, not ${style}`)
  // Set styles with base flat-cut, and isometric, follow flat-cut's outline rule.
  const flat =
    style === 'flat-cut' || style === 'isometric' || SET_STYLES[style]?.base === 'flat-cut'
  if (flat && filledAndStroked)
    error(
      'style',
      `${style} has no outlines around filled shapes (${filledAndStroked} shapes have both)`,
    )
  if (style === 'mono-line') {
    const lineSwatches = [...facts.strokeSwatches].filter((s) => s !== 'outline')
    if (lineSwatches.length)
      error(
        'style',
        `mono-line strokes are all in the outline swatch (also: ${lineSwatches.join(', ')})`,
      )
    // A paper (background) under-fill on limb segments does not count (owner, 2026-11-17).
    const fills = [...facts.fillSwatches].filter(
      (s) => s !== 'outline' && s !== 'light' && s !== 'paper',
    )
    if (fills.length > 2)
      error(
        'style',
        `mono-line has at most two fill swatches besides outline (${fills.join(', ')})`,
      )
  }
  if (style === 'rounded-cartoon' && !facts.hasOutline)
    error('style', 'rounded-cartoon needs an outline swatch')
  if (style === 'shaded-game' && gradientCount === 0)
    warn('style', 'shaded-game usually shades with linear gradients; none found')
}

const WEIGHT_LIMITS = {
  'mono-line': [28],
  'flat-cut': [14, 8, 4],
  'rounded-cartoon': [20],
  isometric: [14, 8, 4],
}

/** Style weights in the authored drawing and their maximum thickness in a 1000-unit box. */
function checkStrokeWidths(style, strokes, longerSide, mayBeBlank, error, warn) {
  const limits = WEIGHT_LIMITS[style]
  const flatSet = SET_STYLES[style]?.base === 'flat-cut'
  if (!limits && !flatSet) return
  const widths = new Set()
  const weights = new Map()
  for (const { width, matrix, object, line } of strokes) {
    if (!Number.isFinite(width) || width < 0) {
      error('stroke-width', 'give stroke-width as a nonnegative number in viewBox units', line)
      continue
    }
    if (object !== undefined) continue
    widths.add(width)
    if (!limits) continue
    let scale = 1
    if (matrix) {
      // Largest stretch of a circle under the part matrix, including shear and reflection.
      const [a, b, c, d] = matrix
      scale = (Math.hypot(a + d, b - c) + Math.hypot(a - d, b + c)) / 2
    }
    const weight = Number(((width * scale * 1000) / longerSide).toFixed(8))
    if (!weights.has(weight)) weights.set(weight, line)
  }
  if (style === 'mono-line') {
    if (widths.size > 1)
      error('style', `mono-line uses one stroke width (${[...widths].join(', ')})`)
    if (!strokes.length && !mayBeBlank)
      error('style', 'mono-line draws with lines, but nothing is stroked')
  } else if (widths.size > 3) {
    error('style', `${style} uses at most three stroke widths (${[...widths].join(', ')})`)
  }
  if (style === 'rounded-cartoon' && widths.size && Math.max(...widths) < 12)
    warn(
      'style',
      `the thickest outline is ${Math.max(...widths)}; rounded-cartoon silhouettes are 14 (owner, 2026-12-04: thinner lines)`,
    )
  if (!limits) return
  const ranked = [...weights.keys()].sort((a, b) => b - a)
  for (const [index, weight] of ranked.entries()) {
    const limit = limits[Math.min(index, limits.length - 1)]
    if (weight > limit)
      error(
        'stroke-width',
        `${style} stroke width ${weight} exceeds ${limit} on a 1000-unit longer side`,
        weights.get(weight),
      )
  }
}

/** An inherited presentation attribute of a parsed element (its own, else its groups'). */
function inherited(el, name) {
  for (let p = el; p?.attrs; p = p.parent) if (p.attrs.has(name)) return p.attrs.get(name)
  return undefined
}

const HEX = /^#[0-9a-fA-F]{6}$/
/** Isometric straight edges shorter than this (on a 1000-unit longer side) are not measured. */
const MIN_EDGE = 12
/** An edge is on an axis when its direction is within this many degrees of it. */
const AXIS_TOLERANCE = 2
const DIMETRIC = (Math.atan(0.5) * 180) / Math.PI
/** Off-axis share of the straight-edge length: a warning above the first, an error above the second. */
const OFF_AXIS = [0.2, 0.4]
/** The smaller of the 30° and 2:1 axis lengths may be at most this share of both. */
const MIXED = 0.1

/** The axis family of a direction in degrees: `square` (0°, 90°), `iso`, `dimetric` or null. */
function axisOf(degrees) {
  const a = ((degrees % 180) + 180) % 180
  const near = (target) => Math.abs(a - target) <= AXIS_TOLERANCE
  if (near(0) || near(90) || near(180)) return 'square'
  const iso = Math.min(Math.abs(a - 30), Math.abs(a - 150))
  const dim = Math.min(Math.abs(a - DIMETRIC), Math.abs(a - (180 - DIMETRIC)))
  if (Math.min(iso, dim) > AXIS_TOLERANCE) return null
  return iso <= dim ? 'iso' : 'dimetric'
}

/**
 * The rules of the isometric and hand-drawn styles (section 4). `shapes` are the checker's
 * painted shapes (`el`, `swatch`, `stroked`); `longerSide` scales lengths and widths to 1000
 * units; a part position (`partPosition`) skips the edge angles, which its moved parts turn.
 */
function checkDrawnStyle({ style, m, shapes, longerSide, partPosition, error, warn }) {
  const rules = DRAWN_STYLES[style]
  if (!rules) return
  const scale = 1000 / longerSide
  if (!rules.rigs.includes(m.rig))
    error('style', `${style} uses rig ${rules.rigs.join(' or ')}, not ${m.rig}`)
  if (style === 'isometric') {
    if (m.view !== 'three-quarter')
      error('style', `isometric is drawn in view three-quarter, not ${m.view}`)
    checkIsometric({ m, shapes, scale, partPosition, error, warn })
  } else checkHandDrawn({ shapes, scale, error, warn })
}

function checkIsometric({ m, shapes, scale, partPosition, error, warn }) {
  // A swatch is one material: its base and at most two tones (top, left, right faces).
  const colours = new Map()
  for (const sw of Array.isArray(m.swatches) ? m.swatches : []) {
    colours.set(sw?.id, sw?.color?.toLowerCase())
    for (const [tone, colour] of Object.entries(sw?.tones ?? {}))
      colours.set(`${sw.id}.${tone}`, String(colour).toLowerCase())
  }
  const used = new Map()
  for (const { el } of shapes) {
    const swatch = inherited(el, 'data-gladoffice-swatch')
    if (!swatch || !colours.has(swatch)) continue
    const base = swatch.split('.')[0]
    if (!used.has(base)) used.set(base, new Set())
    used.get(base).add(colours.get(swatch))
  }
  for (const [base, set] of used)
    if (set.size > 3)
      error(
        'iso-faces',
        `the swatch ${base} is drawn in ${set.size} colours; an isometric material has at most three (top, left, right)`,
      )
  if (partPosition) return
  const length = { square: 0, iso: 0, dimetric: 0, off: 0 }
  for (const { el } of shapes) {
    let lines
    try {
      ;({ lines } = shapeSegments(el))
    } catch {
      continue // geometry errors are reported by the checker
    }
    for (const [x1, y1, x2, y2] of lines) {
      const len = Math.hypot(x2 - x1, y2 - y1) * scale
      if (len < MIN_EDGE) continue
      length[axisOf(direction(x1, y1, x2, y2)) ?? 'off'] += len
    }
  }
  const sloped = length.iso + length.dimetric
  if (Math.min(length.iso, length.dimetric) > MIXED * sloped)
    error(
      'iso-angle',
      `the drawing mixes the 30° axes (${Math.round(length.iso)} units of edge) and the 2:1 axes (${Math.round(length.dimetric)}); use one`,
    )
  const total = length.square + sloped + length.off
  const off = total ? length.off / total : 0
  const share = `${Math.round(off * 100)} % of the straight-edge length is off the isometric axes`
  if (off > OFF_AXIS[1])
    error('iso-angle', `${share} (at most ${OFF_AXIS[1] * 100} %): no perspective`)
  else if (off > OFF_AXIS[0]) warn('iso-angle', `${share}; keep slopes to gables and ramps`)
  if (!sloped) warn('iso-angle', 'no straight edge lies on the 30° (or 2:1) axes')
}

function checkHandDrawn({ shapes, scale, error, warn }) {
  const palette = new Set()
  const widths = new Set()
  let lines = 0
  let curves = 0
  for (const { el, stroked } of shapes) {
    if (el.name !== 'path')
      error('hand-path', `<${el.name}>: hand-drawn shapes are paths only`, el.line)
    for (const name of ['fill', 'stroke']) {
      const value = inherited(el, name)
      if (HEX.test(value ?? '')) palette.add(value.toLowerCase())
    }
    if (stroked) {
      const width = Number(inherited(el, 'stroke-width') ?? 1)
      // a physical object's thickness is no line weight (section 4), as in checkStrokeWidths
      const object = el.attrs.has('data-gladoffice-stroke-object')
      if (!object) widths.add(width)
      const weight = Math.round(width * scale * 10) / 10
      if (
        inherited(el, 'stroke-linecap') !== 'round' ||
        inherited(el, 'stroke-linejoin') !== 'round'
      )
        error('hand-stroke', 'a hand-drawn stroke has round caps and round joins', el.line)
      else if (!object && !(weight >= 3 && weight <= 16))
        error('hand-stroke', `stroke width ${weight}; hand-drawn strokes are 3 to 16 wide`, el.line)
    }
    try {
      const segments = shapeSegments(el)
      lines += segments.lines.filter(([x1, y1, x2, y2]) => x1 !== x2 || y1 !== y2).length
      curves += segments.curves
    } catch {
      // geometry errors are reported by the checker
    }
  }
  if (palette.size > 8)
    error('hand-palette', `${palette.size} colours; a hand-drawn asset has at most eight`)
  if (widths.size > 3)
    error('style', `hand-drawn uses at most three stroke widths (${[...widths].join(', ')})`)
  if (lines + curves && curves / (lines + curves) < 0.4)
    warn(
      'hand-wobble',
      `${Math.round((lines / (lines + curves)) * 100)} % of the path segments are straight; hand-drawn lines wobble`,
    )
}
