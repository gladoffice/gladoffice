// SPDX-License-Identifier: Apache-2.0
// Part positions of a `parts` asset (docs/spec/svg-asset-library.md, 2 and 9): parts moved
// along their hints, a vehicle's wheels planted on the ground; and the `start: "empty"`
// declaration of an asset whose animation starts from nothing; a grounded root that moves itself.

import { IDENTITY, multiply, rotateAbout, translate, applyMatrix } from './geometry.mjs'
import { withMatrices } from './pose.mjs'

/** Bones that stay planted in a vehicle's part position: wheels and landing gear. */
const PLANTED = /(^|-)(wheels?|gear)(-|$)/
/** A hint that takes a vehicle off the ground (section 6, Aircraft may leave the ground). */
const LIFT_OFF = /\b(retracts?|take-?off|flight|lift[- ]off)\b/i

/** Whether a part position that moves these bones may leave the ground. */
export function liftsOff(meta, moved = []) {
  if (meta?.category !== 'vehicles') return false
  return moved.some((id) => LIFT_OFF.test(meta.bones?.[id]?.hint ?? ''))
}

/** A root hint that moves the whole drawing: a translateY or rotate range (section 6). */
const SELF_MOVE = /^\s*(translateY|rotate)\s+-?\d+(?:\.\d+)?\s*\.\.\s*-?\d+(?:\.\d+)?/

/**
 * Whether a part position that moves these bones may leave or rock on the ground: one of them
 * is the root of a grounded, non-vehicle `parts` asset whose own hint is a translateY or
 * rotate range (section 6, A root that moves itself).
 */
export function movesItself(meta, moved = []) {
  if (meta?.rig !== 'parts' || meta.category === 'vehicles' || typeof meta.ground !== 'number')
    return false
  return moved.some((id) => {
    const bone = meta.bones?.[id]
    return Boolean(bone) && !bone.parent && SELF_MOVE.test(bone.hint ?? '')
  })
}

const KINDS = ['translateX', 'translateY', 'rotate', 'scale', 'scaleX', 'scaleY']

const scaleAbout = (sx, sy, px, py) => [sx, 0, 0, sy, px - sx * px, py - sy * py]

/** A bone's own move about its pivot. */
function own([kind, value], [px, py]) {
  if (kind === 'translateX') return translate(value, 0)
  if (kind === 'translateY') return translate(0, value)
  if (kind === 'rotate') return rotateAbout(value, px, py)
  if (kind === 'scale') return scaleAbout(value, value, px, py)
  if (kind === 'scaleX') return scaleAbout(value, 1, px, py)
  return scaleAbout(1, value, px, py)
}

/** `body=translateY:-12,wheel-front=rotate:90` → `{ body: ['translateY', -12], … }`. */
export function parsePartSpec(spec) {
  const moves = {}
  for (const item of spec.split(',')) {
    const m = /^\s*([a-z0-9-]+)=([A-Za-z]+):(-?\d+(?:\.\d+)?)\s*$/.exec(item)
    if (!m || !KINDS.includes(m[2]))
      throw new Error(`--part ${item}: <bone>=<kind>:<value>, kind one of ${KINDS.join(', ')}`)
    moves[m[1]] = [m[2], Number(m[3])]
  }
  return moves
}

/**
 * Each bone's matrix in a part position: D = D(parent) · its own move, down the bone tree;
 * a vehicle's wheel follows its ancestors along x only (wheels stay planted).
 */
export function partMatrices(meta, moves) {
  const bones = meta.bones ?? {}
  for (const id of Object.keys(moves))
    if (!bones[id]) throw new Error(`--part: ${id} is not a bone of ${meta.id}`)
  const vehicle = meta.category === 'vehicles'
  // A take-off or flight above a bone carries it off the ground instead of planting it.
  const airborne = (id) => {
    for (let p = bones[id].parent, n = 0; p && bones[p] && n < 64; p = bones[p].parent, n++)
      if (moves[p] && liftsOff(meta, [p])) return true
    return false
  }
  const out = {}
  const visit = (id) => {
    if (out[id]) return out[id]
    const b = bones[id]
    let m = b.parent && bones[b.parent] ? visit(b.parent) : IDENTITY
    if (vehicle && PLANTED.test(id) && Array.isArray(b.pivot) && !airborne(id)) {
      const [x] = applyMatrix(m, b.pivot[0], b.pivot[1])
      m = translate(x - b.pivot[0], 0)
    }
    if (moves[id]) m = multiply(m, own(moves[id], b.pivot))
    out[id] = m
    return m
  }
  for (const id of Object.keys(bones)) visit(id)
  return out
}

/** The asset's text in a part position: a transform on each bone group that moves. */
export function partSvg(text, meta, moves) {
  const moved = Object.entries(partMatrices(meta, moves)).filter(
    ([, m]) => !m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-9),
  )
  return withMatrices(text, Object.fromEntries(moved))
}

const RANGE = /\b(?:scale[XY]?|opacity|fade)\s+(-?\d+(?:\.\d+)?)\s*\.\.\s*(-?\d+(?:\.\d+)?)/i

/** Whether a hint opens its part from nothing: draw-on, fade in, or a range from 0. */
function opensFromNothing(hint) {
  if (typeof hint !== 'string') return false
  if (/\bdraw[- ]on\b|\bfade in\b/i.test(hint)) return true
  const m = RANGE.exec(hint)
  return Boolean(m) && (Number(m[1]) === 0 || Number(m[2]) === 0)
}

/** `start: "empty"`: only on a parts asset whose every painted shape opens from nothing. */
export function checkStart({ m, shapes, error }) {
  if (!('start' in m)) return
  if (m.start !== 'empty')
    return error('start', `start is "empty" or left out, not ${JSON.stringify(m.start)}`)
  if (m.rig !== 'parts') return error('start', 'start: "empty" is only for rig "parts"')
  const bones = m.bones ?? {}
  const opens = (id) => {
    for (let p = id, n = 0; p && bones[p] && n < 64; p = bones[p].parent, n++)
      if (opensFromNothing(bones[p].hint)) return true
    return false
  }
  const stays = new Set(
    shapes.filter((s) => !s.bone || !opens(s.bone)).map((s) => s.bone ?? 'no bone'),
  )
  if (stays.size)
    error(
      'start',
      `start: "empty", but shapes on ${[...stays].join(', ')} do not open from nothing (their hints: draw-on, fade in, or scale, opacity or fade from 0)`,
    )
}
