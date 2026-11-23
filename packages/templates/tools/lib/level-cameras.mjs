// SPDX-License-Identifier: MIT
// Scenery stays level (docs/spec/motion/checker.md, Scenery stays level; owner, 2026-11-22
// and 2026-11-23): the old video generators turned many cameras and rooms a degree or two,
// at the start of a scene or later in it, so counters, maps and buildings looked slanted. A
// camera is a group whose id is `cam` after nothing, one letter or a `-`, `_` or digit, with
// an optional number (and a letter after it) or a capital letter (`cam1`, `ecam`, `a-cam`,
// `s4cam`, `camE`, `cam5a`); a scenery group is a group, no library figure, that holds a
// scene layer of the asset library or is one. Every turn in their keyframes is set to 0 and
// nothing else moves. A turn of SPIN degrees or more is a spin and a turn that changes
// direction SHAKE times or more is a shake: deliberate moves, kept, but one that ends turned a
// little (under SPIN) ends level (owner, 2026-11-23). Plain JavaScript without imports, so the
// generators outside the repository can use it as it is.

/** a turn at least this large (degrees) is a spin, not a tilt */
export const SPIN = 20
/** a turn that changes direction this many times is a shake, not a tilt */
export const SHAKE = 3
const CAM = /^(?:[a-z]?|.*[-_\d])cam(?:\d+[a-z]?|[A-Z])?$/
/** a scene layer of the asset library: a room, a street, a landscape */
const LAYER = /-layer-(back|mid|front)-/

/** whether an element is a scene's camera */
export const isCamera = (el) => el?.type === 'group' && typeof el.id === 'string' && CAM.test(el.id)

/** whether an element holds a scene layer of the asset library, or is one */
function holdsLayer(el) {
  if (!el || typeof el !== 'object') return false
  if (typeof el.assetId === 'string' && LAYER.test(el.assetId)) return true
  return Array.isArray(el.children) && el.children.some(holdsLayer)
}

/** whether an element is scenery that stays level: a camera, or a group with a scene layer */
export const isScenery = (el) =>
  isCamera(el) ||
  (el?.type === 'group' &&
    (typeof el.assetId !== 'string' || LAYER.test(el.assetId)) &&
    holdsLayer(el))

/** the element's keyframes motions: [motion, its keyframes list, the motion's path in the element] */
function keyframed(el) {
  const out = []
  const motions = [
    [el.animation, ['animation']],
    ...(Array.isArray(el.animations) ? el.animations.map((a, i) => [a, ['animations', i]]) : []),
  ]
  for (const [a, at] of motions) {
    if (!a || a.effect !== 'keyframes' || !a.params?.kf) continue
    let kf = a.params.kf
    if (typeof kf === 'string') {
      try {
        kf = JSON.parse(kf)
      } catch {
        continue
      }
    }
    if (Array.isArray(kf)) out.push([a, kf, at])
  }
  return out
}

const turn = (k) => (typeof k.rotate === 'number' ? k.rotate : 0)

/** the keyframes with every turn removed; for a spin or a shake that ends turned a little
 * (owner, 2026-11-23), only its last turn removed; null when nothing changes */
export function levelled(kf) {
  const turns = kf.filter((k) => typeof k.rotate === 'number').map(turn)
  if (!turns.some(Boolean)) return null
  let flips = 0
  let dir = 0
  for (let i = 1; i < turns.length; i++) {
    const d = Math.sign(turns[i] - turns[i - 1])
    if (d && dir && d !== dir) flips++
    if (d) dir = d
  }
  if (flips >= SHAKE || turns.some((r) => Math.abs(r) >= SPIN)) {
    const end = turns[turns.length - 1]
    if (!end || Math.abs(end) >= SPIN) return null
    const last = kf.findLastIndex((k) => typeof k.rotate === 'number')
    return kf.map((k, i) => (i === last ? { ...k, rotate: 0 } : k))
  }
  return kf.map((k) => (typeof k.rotate === 'number' ? { ...k, rotate: 0 } : k))
}

/**
 * each camera or scenery group whose motion turns a little: [group, motion, levelled
 * keyframes, the path of the motion's `kf` from the template's root]
 */
export function tiltedCameras(t) {
  const out = []
  const visit = (v, path) => {
    if (Array.isArray(v)) return v.forEach((x, i) => visit(x, [...path, i]))
    if (!v || typeof v !== 'object') return
    if (isScenery(v))
      for (const [a, kf, at] of keyframed(v)) {
        const fixed = levelled(kf)
        if (fixed) out.push([v, a, fixed, [...path, ...at, 'params', 'kf']])
      }
    for (const [k, x] of Object.entries(v)) if (x && typeof x === 'object') visit(x, [...path, k])
  }
  visit(t, [])
  return out
}

/** the validator's message for each camera or scenery group that turns a little */
export const cameraProblems = (t) =>
  tiltedCameras(t).map(
    ([el]) =>
      `${isCamera(el) ? 'camera' : 'scenery'} ${el.id}: its motion turns it a little, or a spin or shake ends turned (under ${SPIN} degrees); scenery stays level (node tools/level-cameras.mjs --write ${t.id})`,
  )

/** every camera and scenery group of a template (parsed) levelled in place; how many motions changed */
export function levelCameras(t) {
  const hits = tiltedCameras(t)
  for (const [, a, fixed] of hits)
    a.params.kf = typeof a.params.kf === 'string' ? JSON.stringify(fixed) : fixed
  return hits.length
}
