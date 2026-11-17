// SPDX-License-Identifier: Apache-2.0
// Joints and poses of a rigged asset (docs/spec/svg-asset-library.md, 6, Joints and
// Poses): no exposed joint caps, and in every pose the asset ships, nothing but a foot or
// paw goes below the ground once the lowest foot stands on it.

import { applyMatrix } from './geometry.mjs'
import { poseMatrices, poseValues } from './pose.mjs'

export const LIMB =
  /^(upper-arm|forearm|hand|thigh|shin|foot|upper-front|lower-front|paw-front|upper-hind|lower-hind|paw-hind)-[lr]$/
export const FOOT = /^(foot|paw-front|paw-hind)-[lr]$/
/** Joint rings are measured in this annulus round each limb joint's pivot (viewBox units). */
const RING_INNER = 12
const RING_OUTER = 40
/** Visible outline round a joint, in degrees: an error from here, a warning from RING_WARN. */
export const RING_ERROR = 300
const RING_WARN = 270

/** How far a non-foot part may dip below the ground in a pose (anti-aliasing slack). */
const SLACK = 3

const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)

/** The lowest y of a shape drawn with matrix `m` (its stroke included). */
export function lowest(shape, m) {
  let low = -Infinity
  for (const [x, y] of shape.points) low = Math.max(low, applyMatrix(m, x, y)[1])
  return low + shape.pad
}

/**
 * How far to move a pose down (positive) or up so its lowest foot or paw stands on the
 * ground; null when the asset has no ground or no drawn feet.
 */
export function groundShift(meta, matrices, shapes) {
  if (typeof meta.ground !== 'number') return null
  let low = -Infinity
  for (const s of shapes) {
    if (!s.bone || !FOOT.test(s.bone) || !s.points.length) continue
    low = Math.max(low, lowest(s, matrices[s.bone]))
  }
  return Number.isFinite(low) ? meta.ground - low : null
}

/** Even-odd point-in-polygon on a shape's sampled outline. */
export function inside(points, x, y) {
  let c = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}

/**
 * How many degrees round `pivot` a stroked outline shows (not covered by a filled shape
 * drawn later), counted in 10° steps within the joint's annulus. A segment drawn as a
 * closed outlined shape whose round end shows at the joint rings it (the mannequin look);
 * the two side lines of a well-tucked joint cover about 120–180°.
 */
export function visibleRing(pivot, shapes) {
  const bins = new Set()
  shapes.forEach((s, index) => {
    if (!s.stroked || !s.bone || s.points.length < 2) return
    const cover = shapes.slice(index + 1).filter((o) => o.filled && o.points.length > 2)
    const pts = s.points
    const jumps = new Set(pts.starts ?? [])
    for (let i = 0; i < pts.length - 1; i++) {
      if (jumps.has(i + 1)) continue // a move between subpaths draws nothing
      const [ax, ay] = pts[i]
      const [bx, by] = pts[i + 1]
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 3))
      for (let k = 0; k < steps; k++) {
        const x = ax + ((bx - ax) * k) / steps
        const y = ay + ((by - ay) * k) / steps
        const d = Math.hypot(x - pivot[0], y - pivot[1])
        if (d < RING_INNER || d > RING_OUTER) continue
        const bin = Math.floor(
          (((Math.atan2(y - pivot[1], x - pivot[0]) * 180) / Math.PI + 360) % 360) / 10,
        )
        if (bins.has(bin)) continue
        if (cover.some((o) => inside(o.points, x, y))) continue
        bins.add(bin)
      }
    }
  })
  return bins.size * 10
}

export function checkJointsAndPoses({ m, shapes, error, warn }) {
  for (const [id, b] of Object.entries(m.bones ?? {})) {
    if (!LIMB.test(id) || !isPoint(b?.pivot)) continue
    const ring = visibleRing(b.pivot, shapes)
    const message = `the outline shows ${ring}° round the ${id} joint: an exposed joint cap (the mannequin look). Tuck the child segment's rounded end under the parent's fill and stroke only the outer sides, or draw the limb's outline as open side lines`
    if (ring >= RING_ERROR) error('joint', message)
    else if (ring >= RING_WARN) warn('joint', message)
  }
  // A long prop held in a hand swings with the arm in walk and run (P1 review: the knight's
  // sword pointed forward like a lance).
  for (const [id, b] of Object.entries(m.bones ?? {})) {
    if (m.view === 'front') break // front views have no walk or run
    if (!id.startsWith('x-') || !/^hand-[lr]$/.test(b?.parent ?? '')) continue
    const fore = m.bones[`forearm-${b.parent.slice(-1)}`]
    if (!isPoint(b.pivot) || !isPoint(b.tip) || !isPoint(fore?.pivot)) continue
    const prop = Math.hypot(b.tip[0] - b.pivot[0], b.tip[1] - b.pivot[1])
    const forearm = Math.hypot(
      m.bones[b.parent].pivot[0] - fore.pivot[0],
      m.bones[b.parent].pivot[1] - fore.pivot[1],
    )
    if (forearm > 0 && prop > 1.5 * forearm)
      warn(
        'held-prop',
        `${id} is ${(prop / forearm).toFixed(1)} forearms long and held in ${b.parent}: it swings with the arm in walk and run. Sheathe or sling it (parent chest or hips) for a walking character, or ship walk overrides that keep it pointing down`,
      )
  }
  if (typeof m.ground !== 'number') return
  for (const poseId of Object.keys(m.poses ?? {})) {
    let matrices
    try {
      matrices = poseMatrices(m, poseValues(m, poseId))
    } catch {
      continue // an unknown pose is reported by the rig rules
    }
    const shift = groundShift(m, matrices, shapes)
    if (shift === null) continue
    const below = new Map()
    for (const s of shapes) {
      if (!s.bone || FOOT.test(s.bone) || !s.points.length || !matrices[s.bone]) continue
      const depth = lowest(s, matrices[s.bone]) + shift - m.ground
      if (depth > SLACK) below.set(s.bone, Math.max(below.get(s.bone) ?? 0, depth))
    }
    for (const [bone, depth] of below)
      error(
        'pose-ground',
        `in ${poseId}, ${bone} goes ${depth.toFixed(0)} units below the ground while the lowest foot stands on it; change the drawing or give the pose an override`,
      )
  }
}
