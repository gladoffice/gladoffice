// SPDX-License-Identifier: Apache-2.0
/**
 * The validator's rules for easings, the keyframes effect and a video's film (validate-rules.mjs
 * uses them): a step's own easing, a keyframes step's `params.kf`, `film`. No Node APIs.
 */

import * as composite from './composite-rules.mjs'

// the named easings (EASING_IDS in packages/artboard/src/animation/easing.ts)
const EASINGS = new Set([
  'settle',
  'reveal',
  'glide',
  'leave',
  'linear',
  'overshoot',
  'ink',
  'classic',
  'spring-gentle',
  'spring-bouncy',
  'spring-snappy',
  'on-twos',
  'on-threes',
  'flicker',
])
// `steps(n)` too: n held frames (isEasingId in packages/artboard/src/animation/easing.ts)
const STEPS_EASING = /^steps\([1-9]\d?\)$/
// and a custom curve `cubic-bezier(x1, y1, x2, y2)`, x1 and x2 in 0-1 as CSS takes them
const N = '\\s*(-?(?:\\d+\\.?\\d*|\\.\\d+))\\s*'
const BEZIER_EASING = new RegExp(`^cubic-bezier\\(${N},${N},${N},${N}\\)$`)
// and the custom spring, back and elastic forms with their ranges (easing.ts SHAPED;
// docs/spec/motion/custom-motion-extras.md, 12.6)
const SHAPED = {
  spring: [
    [0.05, 4],
    [1, 100],
  ],
  back: [[0, 10]],
  elastic: [[0.5, 20]],
}
const SHAPED_EASING = new RegExp(`^(spring|back|elastic)\\(${N}(?:,${N})?\\)$`)
const shapedEasing = (e) => {
  const m = e.length <= 80 ? SHAPED_EASING.exec(e) : null
  if (!m) return false
  const n = [m[2], m[3]].filter((v) => v !== undefined).map(Number)
  const ranges = SHAPED[m[1]]
  return n.length === ranges.length && n.every((v, i) => v >= ranges[i][0] && v <= ranges[i][1])
}
/** whether a step's own `easing` is one it plays (isEasingId) */
export const stepEasing = (e) => {
  if (typeof e !== 'string') return false
  if (EASINGS.has(e) || STEPS_EASING.test(e) || shapedEasing(e)) return true
  const m = e.length <= 80 ? BEZIER_EASING.exec(e) : null
  return !!m && +m[1] >= 0 && +m[1] <= 1 && +m[3] >= 0 && +m[3] <= 1
}
// the keyframes effect's list (KF_MAX_LENGTH, MAX_KEYFRAMES and the limits in
// packages/artboard/src/animation/effects/keyframes.ts; docs/spec/video.md, 5)
const KF_MAX_LENGTH = 131072
const MAX_KEYFRAMES = 64
const KEYFRAME_LIMITS = {
  offset: [0, 1],
  x: [-100000, 100000],
  y: [-100000, 100000],
  scale: [0, 100],
  rotate: [-36000, 36000],
  opacity: [0, 1],
  blur: [0, 200],
  skewX: [-89, 89],
  skewY: [-89, 89],
  // custom-motion-extras.md, 12.5
  rx: [-3600, 3600],
  ry: [-3600, 3600],
  // the depth the turn is drawn in (custom-motion-extras.md, 12.5)
  perspective: [200, 20000],
  sx: [0, 100],
  sy: [0, 100],
  // an element's own grade (docs/spec/motion/film-post.md, 11.4)
  brightness: [0, 4],
  saturate: [0, 4],
}
// colour keyframes (keyframes-colour.ts; custom-motion-extras.md 12.9)
const HEX_COLOUR = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const MAX_STOPS = 32
// a CSS easing a keyframe may name besides the named ones (keyframes.ts CSS_EASE)
const CSS_EASE =
  /^(cubic-bezier\(\s*-?[\d.]+(\s*,\s*-?[\d.]+){3}\s*\)|steps\(\d{1,3}(\s*,\s*(start|end|jump-start|jump-end))?\)|ease|ease-in|ease-out|ease-in-out|linear)$/

/** what is wrong with a keyframes effect's `params.kf`, or null */
export function keyframesProblem(kf) {
  if (typeof kf !== 'string')
    return 'needs params.kf: JSON text of a list of keyframes (docs/spec/video.md, 5)'
  if (kf.length > KF_MAX_LENGTH)
    return `params.kf is ${kf.length} characters; at most ${KF_MAX_LENGTH}`
  let list
  try {
    list = JSON.parse(kf)
  } catch {
    return 'params.kf is not JSON'
  }
  if (!Array.isArray(list) || !list.length || list.length > MAX_KEYFRAMES)
    return `params.kf must be a list of 1–${MAX_KEYFRAMES} keyframes`
  for (const [i, k] of list.entries()) {
    const at = `params.kf keyframe ${i}:`
    if (!k || typeof k !== 'object' || Array.isArray(k)) return `${at} not an object`
    if (k.offset === undefined) return `${at} offset (0–1) is missing`
    for (const [field, v] of Object.entries(k)) {
      const range = KEYFRAME_LIMITS[field]
      if (range) {
        if (!(Number.isFinite(v) && v >= range[0] && v <= range[1]))
          return `${at} ${field} must be a number in ${range[0]}–${range[1]}`
      } else if (composite.CLIP_FIELDS.has(field)) {
        const problem = composite.clipFieldProblem(field, v)
        if (problem) return `${at} ${problem}`
      } else if (field === 'fillColor' || field === 'strokeColor') {
        if (typeof v !== 'string' || !HEX_COLOUR.test(v))
          return `${at} ${field} must be a hex colour (#rgb, #rrggbb or #rrggbbaa)`
      } else if (field === 'stopColors') {
        const n = list.find((x) => Array.isArray(x?.stopColors))?.stopColors.length
        if (
          !Array.isArray(v) ||
          !v.length ||
          v.length > MAX_STOPS ||
          !v.every((c) => typeof c === 'string' && HEX_COLOUR.test(c))
        )
          return `${at} stopColors must be a list of 1–${MAX_STOPS} hex colours, one per stop of the element's gradient`
        if (v.length !== n)
          return `${at} stopColors lists ${v.length} colours, keyframe before lists ${n}; every list as many as the gradient's stops`
      } else if (field === 'ease') {
        if (
          typeof v !== 'string' ||
          v.length >= 80 ||
          !(EASINGS.has(v) || STEPS_EASING.test(v) || CSS_EASE.test(v) || shapedEasing(v))
        )
          return `${at} unknown ease "${v}"`
      } else return `${at} unknown field "${field}"`
    }
    // they play sorted by offset (cleanKeyframes): a list out of order is not the motion
    // it reads as; equal offsets are a jump, in the order written
    const before = list[i - 1]?.offset
    if (i > 0 && k.offset < before)
      return `${at} offset ${k.offset} comes before keyframe ${i - 1}'s ${before}; list keyframes in offset order`
  }
  return composite.keyframeClipsProblem(list)
}

/**
 * The properties a valid `params.kf` names first after its first keyframe, as a sentence,
 * or null: such a property is at rest at offset 0 and slides from there across the
 * keyframes before it (CSS's rule), which reads as a hold but is not (docs/spec/video.md, 5)
 */
export function keyframesSlide(kf) {
  const list = JSON.parse(kf)
  const first = new Map()
  list.forEach((k, i) => {
    for (const p of [...Object.keys(KEYFRAME_LIMITS), 'inset'])
      if (p !== 'offset' && k[p] !== undefined && !first.has(p)) first.set(p, i)
  })
  const late = [...first].filter(([, i]) => i > 0 && list[i].offset > 0)
  if (!late.length) return null
  const at = [...new Set(late.map(([, i]) => i))]
    .map(
      (i) =>
        `${late
          .filter(([, j]) => j === i)
          .map(([p]) => p)
          .join(', ')} first named at keyframe ${i}`,
    )
    .join('; ')
  return `${at} slide from rest from offset 0; name them at keyframe 0 to hold them`
}

/** the fields an additive Custom motion step may name (custom-motion-extras.md, 12.3) */
const ADDITIVE = new Set(['offset', 'x', 'y', 'rotate', 'scale', 'ease'])
/** a Custom motion step's own numbers and their ranges (custom-motion-extras.md 12.2, 12.3) */
const EXTRA_LIMITS = {
  noise: [0, 1000],
  noiseTurn: [0, 180],
  noiseHz: [0.05, 10],
  seed: [0, 4294967295],
}

/** a range problem of `params[field]`, or null */
const outOfRange = (params, field, range, integer = false) => {
  const [lo, hi] = range
  const v = params[field]
  if (v === undefined) return null
  return Number.isFinite(v) && v >= lo && v <= hi && (!integer || Number.isInteger(v))
    ? null
    : `params.${field} must be ${integer ? 'an integer' : 'a number'} in ${lo}–${hi}`
}

/**
 * What is wrong with a valid keyframes step's pivot, noise and additive params, or null
 * (docs/spec/motion/custom-motion-extras.md, 12.7)
 */
export function keyframesExtrasProblem(params) {
  const o = params.origin
  if (o !== undefined) {
    const n = typeof o === 'string' ? o.trim().split(/\s+/).map(Number) : []
    if (n.length !== 2 || !n.every((v) => Number.isFinite(v) && v >= -1000 && v <= 1000))
      return 'params.origin must be "x y", two numbers in % of the box, each −1000–1000'
  }
  for (const [field, range] of Object.entries(EXTRA_LIMITS)) {
    const problem = outOfRange(params, field, range, field === 'seed')
    if (problem) return problem
  }
  const links = keyframesLinks(params.link)
  if (typeof links === 'string') return links
  if (params.add === undefined) return null
  if (typeof params.add !== 'boolean') return 'params.add must be true or false'
  if (!params.add) return null
  for (const [i, k] of JSON.parse(params.kf).entries())
    for (const field of Object.keys(k))
      if (!ADDITIVE.has(field))
        return `params.kf keyframe ${i}: an additive step (params.add) moves only x, y, rotate and scale, not ${field}`
  return null
}

// linked values (animation/link.ts LINK_FIELDS; custom-motion-extras.md 12.10)
const LINK_FIELDS = new Set([
  'x',
  'y',
  'scale',
  'rotate',
  'opacity',
  'rx',
  'ry',
  'sx',
  'sy',
  'blur',
  'saturate',
  'bright',
])

/** a keyframes step's `params.link` as [field, source id, source field] triples, or a problem */
export function keyframesLinks(link) {
  if (link === undefined) return []
  let v
  try {
    v = typeof link === 'string' ? JSON.parse(link) : null
  } catch {
    v = null
  }
  if (!v || typeof v !== 'object' || Array.isArray(v))
    return 'params.link must be JSON text of {"field": {"from": "id.field", "ratio": n, "offset": n}}'
  const out = []
  for (const [field, spec] of Object.entries(v)) {
    const at = `params.link ${field}:`
    if (!LINK_FIELDS.has(field))
      return `${at} not a field a link moves (${[...LINK_FIELDS].join(', ')})`
    const from = typeof spec?.from === 'string' ? spec.from : ''
    const dot = from.lastIndexOf('.')
    if (dot <= 0 || !LINK_FIELDS.has(from.slice(dot + 1)))
      return `${at} from must be "elementId.field" with a field of ${[...LINK_FIELDS].join(', ')}`
    for (const [k, [lo, hi]] of /** @type {[string, [number, number]][]} */ ([
      ['ratio', [-1000, 1000]],
      ['offset', [-100000, 100000]],
    ]))
      if (spec[k] !== undefined && !(Number.isFinite(spec[k]) && spec[k] >= lo && spec[k] <= hi))
        return `${at} ${k} must be a number in ${lo}–${hi}`
    out.push([field, from.slice(0, dot), from.slice(dot + 1)])
  }
  return out
}

/**
 * A page's linked values that cannot play (custom-motion-extras.md 12.10): `elements` are the
 * page's elements, `effects(el)` their steps; one level only, no link to the element itself
 * or to an element not on the page
 */
export function linkProblems(elements, effects) {
  const steps = elements.map((el) => ({
    id: el.id,
    links: effects(el).flatMap((a) => {
      const l = a?.effect === 'keyframes' ? keyframesLinks(a.params?.link) : []
      return Array.isArray(l) ? l : []
    }),
  }))
  const ids = new Set(steps.map((s) => s.id))
  const linked = new Set(steps.filter((s) => s.links.length).map((s) => s.id))
  const out = []
  for (const { id, links } of steps)
    for (const [field, from] of links)
      if (from === id) out.push(`${id}: params.link ${field} reads its own element`)
      else if (!ids.has(from))
        out.push(`${id}: params.link ${field} reads "${from}", which is not on the page`)
      else if (linked.has(from))
        out.push(
          `${id}: params.link ${field} reads "${from}", itself linked; links go one level deep`,
        )
  return out
}

/** what is wrong with a text stream's parameters, or null (also for any other effect; motion.md 9.37) */
export function textStreamProblem(a, type) {
  if (a.effect !== 'text-stream') return null
  const p = a.params ?? {}
  const inRange = (v, lo, hi) => v === undefined || (Number.isFinite(v) && v >= lo && v <= hi)
  if (type !== 'text') return 'text-stream is for text boxes'
  if (!inRange(p.size, 0, 40)) return 'text-stream params.size must be px in 0–40'
  if (!inRange(p.pause, 0, 2000)) return 'text-stream params.pause must be ms in 0–2000'
  if (p.color !== undefined && typeof p.color !== 'string')
    return 'text-stream params.color must be a CSS colour'
  return null
}

/** what is wrong with a motion path's orient params, or null (custom-motion-extras.md 12.4) */
export function pathExtrasProblem(params = {}) {
  if (params.orient !== undefined && typeof params.orient !== 'boolean')
    return 'params.orient must be true or false'
  return outOfRange(params, 'facing', [-360, 360])
}

// a video's film settings (FILM_RANGES in packages/artboard/src/video/film.ts;
// docs/spec/motion/film-post.md, 11.1)
const FILM_RANGES = {
  shutter: [1, 360],
  samples: [2, 16],
  brightness: [0.5, 1.5],
  contrast: [0.5, 1.5],
  saturation: [0, 2],
  temperature: [-1, 1],
  grain: [0, 1],
  vignette: [0, 1],
  // the mix's loudness target, LUFS (LOUDNESS_MIN/MAX in video/duck.ts; video.md, 4)
  loudness: [-24, -10],
}

/** what is wrong with a document's or template's `film` (none when absent) */
export function filmProblems(film) {
  if (film === undefined) return []
  if (!film || typeof film !== 'object' || Array.isArray(film))
    return ['film must be an object of film settings (docs/spec/motion/film-post.md)']
  const out = []
  for (const [key, v] of Object.entries(film)) {
    const range = FILM_RANGES[key]
    if (key === 'motionBlur') {
      if (typeof v !== 'boolean') out.push('film.motionBlur must be true or false')
    } else if (key === 'bloom') out.push(...bloomProblems(v))
    else if (!range) out.push(`film: unknown field "${key}"`)
    else if (
      !(Number.isFinite(v) && v >= range[0] && v <= range[1]) ||
      (key === 'samples' && !Number.isInteger(v))
    )
      out.push(`film.${key} must be a number in ${range[0]}–${range[1]}`)
  }
  return out
}

// a film's bloom (BLOOM_RANGES and BLOOM_KEYS in packages/artboard/src/video/film.ts;
// docs/spec/motion/film-post.md, 11.8)
const BLOOM_RANGES = { threshold: [0, 0.95], radius: [2, 48], gain: [0, 2] }
const BLOOM_KEYS = 64

/** what is wrong with a film's `bloom` */
function bloomProblems(bloom) {
  if (!bloom || typeof bloom !== 'object' || Array.isArray(bloom))
    return ['film.bloom must be an object {threshold?, radius?, gain?, keys?}']
  const out = []
  for (const [key, v] of Object.entries(bloom)) {
    const range = BLOOM_RANGES[key]
    if (key === 'keys') {
      if (!Array.isArray(v) || v.length > BLOOM_KEYS) {
        out.push(`film.bloom.keys must be a list of at most ${BLOOM_KEYS} keys`)
        continue
      }
      v.forEach((k, i) => {
        const ok =
          k &&
          typeof k === 'object' &&
          Number.isFinite(k.at) &&
          k.at >= 0 &&
          Number.isFinite(k.value) &&
          k.value >= 0 &&
          k.value <= 2 &&
          (k.ease === undefined || typeof k.ease === 'string')
        if (!ok) out.push(`film.bloom.keys ${i} must be {at ≥ 0, value 0–2, ease?}`)
      })
    } else if (!range) out.push(`film.bloom: unknown field "${key}"`)
    else if (!(Number.isFinite(v) && v >= range[0] && v <= range[1]))
      out.push(`film.bloom.${key} must be a number in ${range[0]}–${range[1]}`)
  }
  return out
}
