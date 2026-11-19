// SPDX-License-Identifier: Apache-2.0
// Element masks and blend modes (docs/spec/motion/masks-blend.md): what an element's
// `clipShape` and `blend` and a keyframe's clip fields may be, and which elements take a
// corner `radius` (docs/spec/editors/design-editing.md). Plain JavaScript: the
// template validator (validate-rules.mjs) runs it in Node, the editor (animation/clip-shape.ts,
// the .glad reader, the ops) bundles it.

/**
 * the blend modes CSS `mix-blend-mode` and canvas `globalCompositeOperation` share by name, and
 * additive `plus-lighter` (canvas `lighter`)
 */
export const BLEND_MODES = [
  'multiply',
  'screen',
  'overlay',
  'soft-light',
  'hard-light',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
  'plus-lighter',
]
const BLENDS = new Set(BLEND_MODES)

/** the clip shapes, one per clipShape and per keyframe list (`round` goes with `inset`) */
export const CLIP_KINDS = ['inset', 'circle', 'ellipse', 'polygon']
/** the keyframe and clipShape fields that draw the clip */
export const CLIP_FIELDS = new Set([...CLIP_KINDS, 'round'])
/** a polygon's points */
export const POLYGON_POINTS = [3, 16]

const SIZE = [0, 200]
const CENTRE = [-100, 200]
const SIDE = [0, 100]
/** each list field's ranges, in order, and how it is read */
const LISTS = {
  circle: { ranges: [SIZE, CENTRE, CENTRE], says: '[r, cx, cy]: r 0–200, cx and cy −100–200 (%)' },
  ellipse: {
    ranges: [SIZE, SIZE, CENTRE, CENTRE],
    says: '[rx, ry, cx, cy]: rx and ry 0–200, cx and cy −100–200 (%)',
  },
  inset: { ranges: [SIDE, SIDE, SIDE, SIDE], says: '[top, right, bottom, left], each 0–100 (%)' },
}
/** a rounded inset's corner radius, page px */
export const ROUND_MAX = 10000

const within = (n, r) => Number.isFinite(n) && n >= r[0] && n <= r[1]

/** what is wrong with one clip field's value (`circle`, `ellipse`, `inset`, `polygon`, `round`), or null */
export function clipFieldProblem(field, v) {
  if (field === 'round')
    return within(v, [0, ROUND_MAX]) ? null : `round must be px in 0–${ROUND_MAX}`
  if (field === 'polygon') {
    const [lo, hi] = POLYGON_POINTS
    const ok =
      Array.isArray(v) &&
      v.length % 2 === 0 &&
      v.length >= lo * 2 &&
      v.length <= hi * 2 &&
      v.every((n) => within(n, CENTRE))
    return ok ? null : `polygon must be ${lo}–${hi} x y pairs, each −100–200 (%)`
  }
  const list = LISTS[field]
  if (!list) return `unknown clip field "${field}"`
  const ok =
    Array.isArray(v) &&
    v.length === list.ranges.length &&
    v.every((n, i) => within(n, list.ranges[i]))
  return ok ? null : `${field} must be ${list.says}`
}

/** what is wrong with an element's `clipShape`, or null */
export function clipShapeProblem(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'clipShape must be an object'
  const kinds = CLIP_KINDS.filter((k) => v[k] !== undefined)
  if (kinds.length !== 1)
    return 'clipShape takes exactly one of inset (with round), circle, ellipse, polygon'
  for (const [field, value] of Object.entries(v)) {
    if (!CLIP_FIELDS.has(field)) return `clipShape: unknown field "${field}"`
    if (field === 'round' && kinds[0] !== 'inset') return 'clipShape: round goes with inset'
    const problem = clipFieldProblem(field, value)
    if (problem) return `clipShape: ${problem}`
  }
  return null
}

/** what is wrong with an element's `blend`, or null (`type`: the element's) */
export function blendProblem(v, type) {
  if (v === undefined) return null
  if (type === 'group') return 'a group takes no blend (blend its parts)'
  return BLENDS.has(v) ? null : `unknown blend "${v}": one of ${BLEND_MODES.join(', ')}`
}

/** the clip kind a keyframe names, if any */
const kindOf = (k) =>
  CLIP_KINDS.find((c) => k[c] !== undefined) ?? (k.round !== undefined ? 'inset' : undefined)

/**
 * What is wrong with a keyframe list's clips as a whole (each field already in range), or
 * null: one clip kind a list, `round` with `inset` only, polygons of one size
 */
export function keyframeClipsProblem(list) {
  let kind
  let points
  for (const [i, k] of list.entries()) {
    const own = CLIP_KINDS.filter((c) => k[c] !== undefined)
    if (own.length > 1 || (k.round !== undefined && own.length && own[0] !== 'inset'))
      return `params.kf keyframe ${i}: one clip shape a keyframe (round goes with inset)`
    const at = kindOf(k)
    if (!at) continue
    if (kind && at !== kind)
      return `params.kf keyframe ${i}: ${at} after ${kind}; one clip shape a keyframes list`
    kind = at
    if (k.polygon) {
      if (points !== undefined && k.polygon.length !== points)
        return `params.kf keyframe ${i}: every polygon of a list has as many points as the first`
      points = k.polygon.length
    }
  }
  return null
}

/** a corner radius rounds a picture (and a form control); a shape is rounded by its outline */
export const RADIUS_HINT =
  'radius is for pictures: for rounded corners use shapeId "rounded-rect" (12 % of the shorter side)'

/** an element's animations, as a list */
const animationsOf = (el) => [el.animation, ...(el.animations ?? [])].filter(Boolean)

/** whether a group's parts include a blended element */
const blendsInside = (el) =>
  (el.children ?? []).some((c) => c.blend !== undefined || blendsInside(c))

/**
 * The validator's checks of an element's clipShape, blend and corner radius: errors, and a warning when a
 * clipped or animated group holds a blended element (the preview mixes it with the group's
 * own parts only, 10.2)
 */
export function checkComposite(el, where, errors, warnings) {
  if (el.clipShape !== undefined) {
    const problem = clipShapeProblem(el.clipShape)
    if (problem) errors.push(`${where}: ${problem}`)
  }
  const blend = blendProblem(el.blend, el.type)
  if (blend) errors.push(`${where}: ${blend}`)
  if (el.radius !== undefined && el.type !== 'image' && el.type !== 'form')
    errors.push(`${where}: ${RADIUS_HINT}`)
  if (
    el.type === 'group' &&
    (el.clipShape !== undefined || animationsOf(el).length) &&
    blendsInside(el)
  )
    warnings.push({
      code: 'blend',
      message: `${where}: a blended element inside a clipped or animated group mixes with the group's own parts only in the preview; move it out of the group`,
    })
}
