// SPDX-License-Identifier: Apache-2.0
// Static rules from the joint audit, 2026-11-19 (docs/spec/svg-asset-library.md, 6,
// Construction, the joint audit): a prop the hand holds but a body bone carries, a knee the
// IK keeps bent backward, a hem or a wide joint disc on a limb joint, and hair above a worn
// hat. Geometry only, no rendering.

import { applyMatrix, rotateAbout } from './geometry.mjs'
import { inside, mirror } from './joints.mjs'
import { poseMatrices, poseValues } from './pose.mjs'
import { RIGS, boneTree } from './rig.mjs'

/** Sampling step (viewBox units) for areas and contacts. */
const STEP = 2
/** Held prop: the least shared area with the hand at rest (units²), and the contact slack. */
const HELD_AREA = 24
const CONTACT_PAD = 2
/** Worn pieces a hanging hand may touch: never a held prop (joint audit, final rule). */
const WORN =
  /^x-(cape|cloak|scarf|bag|bags|pack|backpack|satchel|tote|purse|apron|veil|hair|bun|braid|ponytail|tail|wing|belt|quiver|sheath|scabbard|skirt|tie|collar|hood|hat|cap|helmet|crown|tiara|circlet|beard|ear|mane|robe|coat|jacket|lanyard|badge|strap|headphones|headset|glasses|mask|towel|sash|shawl|poncho|kilt|tabard|pouch|sweater|cardigan|shirt|blanket|vest)/
/** A weapon, coil or instrument hung on the torso is worn too (sheathed sword, slung guitar). */
const SLUNG =
  /^x-(sword|dagger|knife|axe|mace|hammer|club|rope|lasso|whip|quiver|bow|shield|guitar|lute|horn|sheath|scabbard)/
const TORSO = new Set(['root', 'hips', 'spine', 'chest', 'neck', 'body'])
const ARM = /^(hand|forearm|upper-arm)-[lr]$/
/** The editor treats a limb as straight below this sine (asset-import.ts, isStraight). */
const STRAIGHT_SINE = 0.02
/** bend-side reports bends above this many degrees; this rule takes the ones below. */
const BEND_MIN = 10
/** Hair above the crown: the least visible area (units²). */
const HAIR_AREA = 100
const HAT = /^x-(hat|cap|helmet|hood|beanie|turban|bandana|beret|cowl|hardhat|hard-hat)(-|\d|$)/
const HAIR_BONE = /^x-(hair|bun|ponytail|braid|pigtail|fringe|locks|mane)/
const NOT_HAIR = /^(skin|outline|light|eye|pupil|blush|glint)/

const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
const sideView = (m) => m.view === 'side' || m.view === 'three-quarter'
const base = (s) => (s.swatch ?? '').split('.')[0]

/** The bounding box of points. */
function boxOf(points) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of points) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

/** Distance from (x, y) to the segment a–b. */
function segmentDistance(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax
  const dy = by - ay
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}

/** The drawn segments of a sampled outline (no edge across a move between subpaths). */
function* segments(shape) {
  const pts = shape.points
  const jumps = new Set(pts.starts ?? [])
  for (let i = 0; i + 1 < pts.length; i++) if (!jumps.has(i + 1)) yield [pts[i], pts[i + 1]]
  if (shape.filled && pts.length > 2) yield [pts[pts.length - 1], pts[0]]
}

/** Whether (x, y) is painted by the shape: inside its fill or on its stroke (plus `pad`). */
function paints(shape, x, y, pad = 0) {
  if (shape.filled && shape.points.length > 2 && inside(shape.points, x, y)) return true
  const reach = (shape.stroked ? shape.pad : 0) + pad
  if (reach <= 0) return false
  for (const [a, b] of segments(shape)) if (segmentDistance(x, y, a, b) <= reach) return true
  return false
}

/** The shape's points moved by matrix `mx` (null: unmoved). */
function moved(shape, mx) {
  if (!mx) return shape
  const points = shape.points.map(([x, y]) => applyMatrix(mx, x, y))
  points.starts = shape.points.starts
  return { ...shape, points, mx }
}

/**
 * The area (units², sampled every STEP) of `a`'s paint that lies on `b`'s paint or within
 * `pad` of it. `stop` returns as soon as anything touches.
 */
function sharedArea(a, b, pad, stop = false) {
  if (!a.length || !b.length) return 0
  const bb = boxOf(b.flatMap((s) => s.points))
  const reach = pad + Math.max(0, ...b.map((s) => (s.stroked ? s.pad : 0)))
  let area = 0
  for (const s of a) {
    if (!s.points.length) continue
    const sb = boxOf(s.points)
    const grow = s.stroked ? s.pad : 0
    const x0 = Math.max(sb[0] - grow, bb[0] - reach)
    const x1 = Math.min(sb[2] + grow, bb[2] + reach)
    const y0 = Math.max(sb[1] - grow, bb[1] - reach)
    const y1 = Math.min(sb[3] + grow, bb[3] + reach)
    for (let y = y0; y <= y1; y += STEP)
      for (let x = x0; x <= x1; x += STEP) {
        if (!paints(s, x, y)) continue
        if (b.some((o) => paints(o, x, y, pad))) {
          area += STEP * STEP
          if (stop) return area
        }
      }
  }
  return area
}

/** The bone's ancestors, nearest first. */
function ancestors(tree, id) {
  const out = []
  for (let p = tree[id]?.parent; p && !out.includes(p); p = tree[p]?.parent) out.push(p)
  return out
}

/**
 * held-prop-on-body: a prop (an extra bone, not a worn piece) whose paint shares at least
 * HELD_AREA units² with a hand at rest but hangs from a body bone, not the hand or its arm,
 * so the hand leaves it in every motion. An error when it loses the hand in a shipped pose.
 */
function heldPropOnBody({ m, shapes, error, warn }) {
  if (m.rig !== 'humanoid-v1') return
  const tree = boneTree(m)
  const hands = ['hand-l', 'hand-r'].filter((h) => shapes.some((s) => s.bone === h))
  for (const id of Object.keys(m.bones ?? {})) {
    if (!id.startsWith('x-') || WORN.test(id)) continue
    const chain = ancestors(tree, id)
    if (chain.some((b) => ARM.test(b))) continue
    if (SLUNG.test(id) && TORSO.has(chain[0])) continue
    const prop = shapes.filter((s) => s.bone === id && s.points.length)
    if (!prop.length) continue
    const held = hands.filter(
      (h) =>
        sharedArea(
          prop,
          shapes.filter((s) => s.bone === h && s.points.length),
          CONTACT_PAD,
        ) >= HELD_AREA,
    )
    if (!held.length) continue
    const lost = []
    const poses = Object.keys(m.poses ?? {}).flatMap((p) =>
      p.startsWith('walk')
        ? [
            [p, false],
            [p, true],
          ]
        : [[p, false]],
    )
    for (const [pose, mirrored] of poses) {
      let matrices
      try {
        const values = poseValues(m, pose)
        matrices = poseMatrices(m, mirrored ? mirror(values) : values)
      } catch {
        continue // an unknown pose is reported by the rig rules
      }
      const posedProp = prop.map((s) => moved(s, matrices[id]))
      const touches = held.some(
        (h) =>
          sharedArea(
            posedProp,
            shapes.filter((s) => s.bone === h && s.points.length).map((s) => moved(s, matrices[h])),
            CONTACT_PAD,
            true,
          ) > 0,
      )
      if (!touches) lost.push(`${pose}${mirrored ? ' (mirrored)' : ''}`)
    }
    const where = `${id} lies in ${held.join(' and ')} at rest but hangs from ${chain[0] ?? 'nothing'}`
    if (lost.length)
      error(
        'held-prop-on-body',
        `${where}, and the hand leaves it in ${lost.join(', ')}. Parent it to the hand that holds it (grip pivot in the hand), or sling or sheathe it away from the hand`,
      )
    else
      warn(
        'held-prop-on-body',
        `${where}: every motion that moves the arm takes the hand off it. Parent it to the hand that holds it (grip pivot in the hand), or sling or sheathe it away from the hand`,
      )
  }
}

/**
 * knee-bent-backward: a humanoid knee drawn bent backward in a side or three-quarter view
 * by more than the editor's straight tolerance. The import keeps a drawn bend, so the IK
 * bends the knee backward in every motion and grows it (13° in idle from 3° drawn).
 * Bends over BEND_MIN are bend-side's.
 */
function kneeBentBackward({ m, error }) {
  if (m.rig !== 'humanoid-v1' || !sideView(m)) return
  for (const s of ['l', 'r']) {
    const [a, b, c] = [`thigh-${s}`, `shin-${s}`, `foot-${s}`].map((id) => m.bones?.[id]?.pivot)
    if (![a, b, c].every(isPoint)) continue
    // as asset-import.ts isStraight: hip → ankle against hip → knee
    const cross = (c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])
    const size = Math.hypot(c[0] - a[0], c[1] - a[1]) * Math.hypot(b[0] - a[0], b[1] - a[1])
    if (!size || Math.abs(cross) / size <= STRAIGHT_SINE) continue
    const [ax, ay] = [b[0] - a[0], b[1] - a[1]]
    const [bx, by] = [c[0] - b[0], c[1] - b[1]]
    const bend = (Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) * 180) / Math.PI
    if (bend > BEND_MIN) continue
    // the knee's side of the hip–ankle line: + forward (+x) for a leg hanging down
    if (-cross * Math.sign(c[1] - a[1] || 1) >= 0) continue
    const behind = Math.abs(cross) / Math.hypot(c[0] - a[0], c[1] - a[1])
    error(
      'knee-bent-backward',
      `shin-${s}'s knee is drawn ${behind.toFixed(1)} units behind the hip–ankle line (${bend.toFixed(1)}°): the editor keeps a drawn bend, so every motion bends this knee backward and the IK grows it. Put the knee on the line (within ${STRAIGHT_SINE * 100} % of the leg) or ahead of it`,
    )
  }
}

/** The limb's half-width at `p` across direction (ux, uy), in the given fills. */
function halfWidth(fills, [px, py], ux, uy) {
  const reach = (dx, dy) => {
    let d = 0
    while (d < 200 && fills.some((s) => inside(s.points, px + dx * (d + 1), py + dy * (d + 1)))) d++
    return d
  }
  return (reach(-uy, ux) + reach(uy, -ux)) / 2
}

/** A round circle or ellipse element's centre and radius, or null. */
function roundDisc(s) {
  if (!s.filled || (s.el.name !== 'circle' && s.el.name !== 'ellipse')) return null
  const num = (n) => Number(s.el.attrs.get(n))
  const rx = s.el.name === 'circle' ? num('r') : num('rx')
  const ry = s.el.name === 'circle' ? num('r') : num('ry')
  if (![rx, ry, num('cx'), num('cy')].every(Number.isFinite)) return null
  if (Math.abs(rx - ry) > 0.15 * Math.max(rx, ry)) return null
  return { c: [num('cx'), num('cy')], r: Math.max(rx, ry) }
}

/** Test bends of each joint within its range (degrees; svg-asset-library.md 6, Range of motion). */
const BENDS = {
  forearm: [-30, -60, -90],
  shin: [30, 60, 90],
  foot: [-30, 20],
  'lower-front': [30, 60],
  'lower-hind': [30, 60],
  'paw-front': [-30, 26],
  'paw-hind': [-30, 26],
}
/** The joint audit's ring: 10° bins of visible outline 13–39 units round the pivot; a ring
 * when bent goes past RING_BENT and grows by RING_GROWS over the setup, or was RING_BENT
 * already (made by fills, which the stroke-only `joint` rule does not count). Exactly 320°
 * bent is not a ring: the audit cleared such a joint (person surprised, forearm-r). */
const RING_RADII = [13, 39]
/** Ring sampling step (viewBox units). */
const RING_STEP = 2
const RING_BENT = 320
const RING_GROWS = 40

/** The bones at and below `id`. */
function subtree(tree, id) {
  const below = new Set([id])
  for (let grew = true; grew;) {
    grew = false
    for (const [k, v] of Object.entries(tree))
      if (!below.has(k) && below.has(v.parent)) {
        below.add(k)
        grew = true
      }
  }
  return below
}

/**
 * Degrees (10° bins) round `pivot` where the topmost paint, 13–39 units out, is outline (a
 * stroke, or a fill in the outline swatch) of one of `bones` — the joint audit's ring, on
 * geometry instead of pixels. Each shape carries its box (`box`) for a quick reject.
 */
function outlineRing(list, [qx, qy], bones) {
  const [r0, r1] = RING_RADII
  const zone = [qx - r1, qy - r1, qx + r1, qy + r1]
  const near = []
  for (const s of list) {
    const g = s.reach
    if (
      s.box[0] - g > zone[2] ||
      s.box[2] + g < zone[0] ||
      s.box[1] - g > zone[3] ||
      s.box[3] + g < zone[1]
    )
      continue
    // the stroke's segments that come near the annulus
    const segs = []
    if (s.stroked)
      for (const [a, c] of segments(s))
        if (
          Math.min(a[0], c[0]) - g <= zone[2] &&
          Math.max(a[0], c[0]) + g >= zone[0] &&
          Math.min(a[1], c[1]) - g <= zone[3] &&
          Math.max(a[1], c[1]) + g >= zone[1]
        )
          segs.push([a, c])
    near.push({ s, segs, fill: s.filled && s.points.length > 2, mine: bones.has(s.bone) })
  }
  const bins = new Set()
  for (let r = r0; r <= r1; r += RING_STEP) {
    const steps = Math.ceil((2 * Math.PI * r) / RING_STEP)
    for (let k = 0; k < steps; k++) {
      const t = (k / steps) * 2 * Math.PI
      const bin = Math.floor((t * 180) / Math.PI / 10) % 36
      if (bins.has(bin)) continue
      const x = qx + r * Math.cos(t)
      const y = qy + r * Math.sin(t)
      for (let i = near.length - 1; i >= 0; i--) {
        const { s, segs, fill, mine } = near[i]
        const onStroke = segs.some(([a, c]) => segmentDistance(x, y, a, c) <= s.pad)
        if (!onStroke) {
          if (!fill || x < s.box[0] || x > s.box[2] || y < s.box[1] || y > s.box[3]) continue
          if (!inside(s.points, x, y)) continue
        }
        if (mine && (onStroke || base(s) === 'outline')) bins.add(bin)
        break
      }
    }
  }
  return bins.size * 10
}

/**
 * hem-on-joint and wide-joint-disc: at a humanoid elbow, knee or ankle (a quadruped's
 * elbow, knee and paw), the joint bent within its range shows a ring of outline round it
 * that the setup does not (the joint audit's ring, 330° or more and 60° more than at rest).
 * The cause named: an outline disc on the pivot wider than the limb (wide-joint-disc), or
 * else an outline across the limb at the joint: a sleeve or trouser hem, a boot top, a cuff
 * (hem-on-joint).
 */
function hemAndDisc({ m, shapes, warn }) {
  if (!RIGS[m.rig]) return
  const tree = boneTree(m)
  const boxed = shapes.map((s) => ({
    ...s,
    box: boxOf(s.points.length ? s.points : [[0, 0]]),
    reach: s.stroked ? s.pad : 0,
  }))
  const fills = (bone) =>
    shapes.filter((s) => s.bone === bone && s.filled && s.points.length > 2 && !roundDisc(s))
  for (const [id, b] of Object.entries(tree)) {
    const bends = BENDS[id.replace(/-[lr]$/, '')]
    if (!bends || !isPoint(b.pivot) || !b.parent || !isPoint(tree[b.parent]?.pivot)) continue
    const p = b.pivot
    const pair = new Set([id, b.parent])
    const below = subtree(tree, id)
    let worst = null
    let rest = null
    for (const deg of bends) {
      const mx = rotateAbout(deg, p[0], p[1])
      const posed = boxed.map((s) => {
        if (!below.has(s.bone)) return s
        const t = moved(s, mx)
        return { ...t, box: boxOf(t.points.length ? t.points : [[0, 0]]) }
      })
      const ring = outlineRing(posed, p, pair)
      if (ring <= RING_BENT) continue
      rest ??= outlineRing(boxed, p, pair)
      if (ring - rest >= RING_GROWS || rest >= RING_BENT) {
        worst = { ring, deg }
        break
      }
    }
    if (!worst) continue
    // the cause: an outline disc on the pivot wider than the limb's half-width
    const end = b.next && isPoint(tree[b.next]?.pivot) ? tree[b.next].pivot : b.tip
    const len = isPoint(end) ? Math.hypot(end[0] - p[0], end[1] - p[1]) : 0
    const [ux, uy] = len ? [(end[0] - p[0]) / len, (end[1] - p[1]) / len] : [0, 1]
    const child = fills(id)
    const hw = child.length ? halfWidth(child, p, ux, uy) : 0
    const disc = shapes
      .filter((s) => pair.has(s.bone) && base(s) === 'outline')
      .map(roundDisc)
      .find((d) => d && Math.hypot(d.c[0] - p[0], d.c[1] - p[1]) <= Math.max(4, 0.3 * d.r))
    const bent = `bent ${worst.deg}°, the outline rings ${worst.ring}° round the ${id} joint (${rest}° at rest)`
    if (disc && hw > 0 && disc.r > hw + 1)
      warn(
        'wide-joint-disc',
        `${bent}: the outline disc on the pivot (radius ${disc.r.toFixed(1)}) is wider than the limb (half-width ${hw.toFixed(0)}) and shows as a dark crescent. Shrink it to the half-width`,
      )
    else
      warn(
        'hem-on-joint',
        `${bent}: a hem, cuff or boot top outline sits on the joint. Move it at least 0.2 × the segment from the pivot, or draw the end open`,
      )
  }
}

/**
 * hair-above-hat: with a worn hat (an extra bone named hat, cap, helmet, hood… that covers
 * the top of the face), hair (the hair swatch, a hair bone, or another head fill reaching
 * above the face) shows above the hat's crown in the setup pose.
 */
function hairAboveHat({ m, shapes, error }) {
  if (m.rig !== 'humanoid-v1') return
  const tree = boneTree(m)
  const headLike = (bone) =>
    bone === 'head' ||
    (bone?.startsWith('x-') &&
      (tree[bone]?.parent === 'head' || HAIR_BONE.test(bone) || HAT.test(bone)))
  const filled = shapes.filter((s) => s.filled && s.points.length > 2)
  let face = filled.filter((s) => s.bone === 'head' && /^skin/.test(s.swatch ?? ''))
  if (!face.length) return
  const fb = boxOf(face.flatMap((s) => s.points))
  const fh = fb[3] - fb[1]
  const worn = (s) => {
    const sb = boxOf(s.points)
    return sb[0] < fb[2] && sb[2] > fb[0] && sb[3] > fb[1] - 0.1 * fh && sb[1] < fb[1] + 0.5 * fh
  }
  const hats = filled.filter((s) => HAT.test(s.bone ?? '') && worn(s))
  if (!hats.length) return
  const hair = filled.filter(
    (s) =>
      headLike(s.bone) &&
      !HAT.test(s.bone) &&
      (base(s) === 'hair' ||
        HAIR_BONE.test(s.bone) ||
        (!NOT_HAIR.test(base(s)) && boxOf(s.points)[1] < fb[1] + 0.05 * fh)),
  )
  if (!hair.length) return
  // the hat's crown: the top of its fills in each column
  const hb = boxOf(hats.flatMap((s) => s.points))
  const crown = new Map()
  for (let x = Math.floor(hb[0]); x <= hb[2]; x += STEP)
    for (let y = Math.floor(hb[1]); y <= hb[3]; y += 1)
      if (hats.some((s) => inside(s.points, x, y))) {
        crown.set(x, y)
        break
      }
  // a point counts once: the topmost fill there is hair, above the crown's column top
  const top = Math.min(...hair.map((s) => boxOf(s.points)[1]))
  const boxes = filled.map((s) => boxOf(s.points))
  let area = 0
  for (const [x, crownY] of crown)
    for (let y = Math.ceil(top); y < crownY - STEP; y += STEP) {
      let over = null
      for (let i = filled.length - 1; i >= 0 && !over; i--) {
        const b = boxes[i]
        if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inside(filled[i].points, x, y))
          over = filled[i]
      }
      if (over && hair.includes(over)) area += STEP * STEP
    }
  if (area >= HAIR_AREA)
    error(
      'hair-above-hat',
      `${area} units² of hair show above the crown of ${[...new Set(hats.map((s) => s.bone))].join(', ')}: a worn hat covers the hair. Trim the hair under the hat, or draw the hat over it`,
    )
}

/**
 * Library drawings that already fail knee-bent-backward or hair-above-hat and wait for their
 * redraw in the R4 Dot fix package (tmp/svg-assets-lib/joint-audit/R4-candidates.tsv): those
 * two errors warn for these ids only, so the library check passes until the redraws land.
 * Remove each id when its redraw is imported; never add a new drawing here.
 */
export const PENDING_REDRAW = new Set([
  'people-elder-king-shaded-game',
  'people-fire-mage-shaded-game',
  'people-beekeeper-rounded-cartoon',
  'people-coach-rounded-cartoon',
  'people-farmer-flat-cut',
  'people-food-courier-rounded-cartoon',
  'people-friendly-witch-rounded-cartoon',
  'people-ice-cream-vendor-rounded-cartoon',
  'people-older-man-with-flat-cap-rounded-cartoon',
  'people-person-in-winter-coat-rounded-cartoon',
  'people-postal-carrier-rounded-cartoon',
  'people-tourist-rounded-cartoon',
])
const PENDING_RULES = new Set(['knee-bent-backward', 'hair-above-hat'])

export function checkJointAudit({ m, shapes, error, warn }) {
  const fail = PENDING_REDRAW.has(m.id)
    ? (rule, message) =>
        PENDING_RULES.has(rule)
          ? warn(rule, `${message} (pending redraw, R4 Dot fix package)`)
          : error(rule, message)
    : error
  heldPropOnBody({ m, shapes, error: fail, warn })
  kneeBentBackward({ m, error: fail })
  hemAndDisc({ m, shapes, warn })
  hairAboveHat({ m, shapes, error: fail })
}
