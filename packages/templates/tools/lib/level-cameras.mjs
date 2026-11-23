// SPDX-License-Identifier: MIT
// Every camera starts level (docs/spec/motion/checker.md, Cameras start level; owner,
// 2026-11-22): the old video generators opened many scenes with the camera group turned
// about 1.5 degrees and easing to level, so counters and buildings looked slanted at the
// start. A camera is a group whose id ends in `cam` with an optional number (`cam1`,
// `a-cam`, `p2-cam`); its keyframes' opening turn (every keyframe before the first level
// one, all of them when none is level) is set to 0, and nothing else moves. A turn of SPIN
// degrees or more is a spin, a deliberate move, and is kept. Plain JavaScript without
// imports, so the generators outside the repository can use it as it is.

/** a turn at least this large (degrees) is a spin, not a tilt */
export const SPIN = 20
const CAM = /(^|[-_])cam\d*$/

/** whether an element is a scene's camera */
export const isCamera = (el) => el?.type === 'group' && typeof el.id === 'string' && CAM.test(el.id)

/** the element's keyframes motions: [motion, its keyframes list] */
function keyframed(el) {
  const out = []
  for (const a of [el.animation, ...(Array.isArray(el.animations) ? el.animations : [])]) {
    if (!a || a.effect !== 'keyframes' || !a.params?.kf) continue
    let kf = a.params.kf
    if (typeof kf === 'string') {
      try {
        kf = JSON.parse(kf)
      } catch {
        continue
      }
    }
    if (Array.isArray(kf)) out.push([a, kf])
  }
  return out
}

const turn = (k) => (typeof k.rotate === 'number' ? k.rotate : 0)

/** the keyframes with the opening tilt removed, or null when they open level or with a spin */
export function levelled(kf) {
  const first = kf.findIndex((k) => typeof k.rotate === 'number')
  if (first < 0 || kf[first].offset > 0.001 || !turn(kf[first])) return null
  let end = kf.findIndex((k, i) => i > first && typeof k.rotate === 'number' && !turn(k))
  if (end < 0) end = kf.length
  const opening = kf.slice(0, end)
  if (opening.some((k) => Math.abs(turn(k)) >= SPIN)) return null
  return kf.map((k, i) => (i < end && typeof k.rotate === 'number' ? { ...k, rotate: 0 } : k))
}

/** each camera whose motion opens tilted: [camera, motion, levelled keyframes] */
export function tiltedCameras(t) {
  const out = []
  const visit = (v) => {
    if (Array.isArray(v)) return v.forEach(visit)
    if (!v || typeof v !== 'object') return
    if (isCamera(v))
      for (const [a, kf] of keyframed(v)) {
        const fixed = levelled(kf)
        if (fixed) out.push([v, a, fixed])
      }
    for (const x of Object.values(v)) if (x && typeof x === 'object') visit(x)
  }
  visit(t)
  return out
}

/** the validator's message for each camera that opens tilted */
export const cameraProblems = (t) =>
  tiltedCameras(t).map(
    ([cam]) =>
      `camera ${cam.id}: its motion opens turned (a tilt under ${SPIN} degrees); every camera starts level (node tools/level-cameras.mjs --write ${t.id})`,
  )

/** every camera of a template (parsed) levelled in place; how many motions changed */
export function levelCameras(t) {
  const hits = tiltedCameras(t)
  for (const [, a, fixed] of hits)
    a.params.kf = typeof a.params.kf === 'string' ? JSON.stringify(fixed) : fixed
  return hits.length
}
