// SPDX-License-Identifier: Apache-2.0
// Construction rules from the asset-craft study, 2026-11-17 (docs/spec/svg-asset-library.md,
// 6, Construction): feet on the ground, contact feet in the poses, the bend side, leg fit,
// limb order, the joint disc, gradients of one bone, the prop grip, tone ramps, far-limb
// tone, and the range-of-motion sweep.

import { IDENTITY, applyMatrix, multiply, translate } from './geometry.mjs'
import { FOOT, LIMB, RING_ERROR, groundShift, inside, lowest, visibleRing } from './joints.mjs'
import { SWEEP, poseMatrices, poseValues } from './pose.mjs'
import { RIGS, boneTree } from './rig.mjs'
import { descendants } from './xml.mjs'
import { isSetStyle } from './styles.mjs'

/** Hand length ÷ head height (realistic 0.75–0.85; drawn hands measure smaller), cartoon. */
const HAND_RANGE = [0.4, 0.95]
const HAND_CARTOON = [0.45, 0.6]
/** Shaded-game heads carry helmets, hoods and hats, which inflate the measured head. */
const HAND_SHADED = [0.25, 0.95]
/** A hanging hand's gap from the body, as a share of the head's width (front views). */
const HAND_GAP = 0.15
/** Shoulder width in head widths (front views). */
const SHOULDERS = [1.8, 2.6]
const SHOULDERS_CHILD = [1.4, 2.3]
const SHOULDERS_CARTOON = [1.1, 2.0]
/** shaded-outline: a dark tone (L*), and how many strokes or underlays make a contour. */
const CONTOUR_DARK = 30
const CONTOUR_STROKES = 4
const CONTOUR_UNDERLAYS = 3
const CONTOUR_MARGIN = 12
/** cartoon-outline: a dark stroke (L*), the least covered share per part and overall, and the
 * fewest edge samples a part needs to be judged. */
const OUTLINE_DARK = 35
const OUTLINE_PART = 0.5
const OUTLINE_ALL = 0.9
const OUTLINE_MIN_EDGE = 20
const SOFT_PART =
  /(^|-)(light|glow|beam|steam|smoke|mist|fog|haze|shine|highlight|sparkle|liquid)(-|$)/
/** Shaded-game: the least L* between a material's lightest and darkest tone. */
const VALUE_SPREAD = 30
/** Shaded-game drawing rule 15 (owner, 2026-11-26): a figure has at most three of these
 * materials (swatch ids), and the base colours of those present differ by at least
 * MATERIAL_SPREAD L*. */
const MATERIALS = ['skin', 'cloth', 'leather', 'metal']
const MATERIAL_SPREAD = 30
/**
 * Figures drawn before rule 15 changed (2026-11-26) that keep all four material swatch ids,
 * one reused for another: `materials` warns for them until a redraw round renames the swatch
 * (docs/spec/svg-asset-library.md, Drawing rule 15).
 */
const MATERIALS_KNOWN = new Set(
  ['bard', 'blacksmith', 'duelist', 'dwarf-warrior', 'elder-king', 'frost-giant'].map(
    (name) => `people-${name}-shaded-game`,
  ),
)
/** How far a foot's lowest point may sit from the ground (setup and contact poses). */
const GROUND_SLACK = 3
/** A limb drawn bent less than this (degrees) is straight, whichever way it bends. */
const BEND_MIN = 10
/** The joint disc's radius as a share of the joint's half-width, and its sample count. */
const DISC_SHARE = 0.4
const DISC_SAMPLES = 12
/** The far limbs' fills are at least this much darker (CIE L*). */
const FAR_DARKER = 8
/** Leg fit tolerance: thigh + shin + ankle-to-sole against the hip's height. */
const LEG_FIT = 0.03

/** Limb chains, root first, by rig; `bend` is where the middle joint points (+1 forward). */
const CHAINS = {
  'humanoid-v1': ['l', 'r'].flatMap((s) => [
    { bones: [`upper-arm-${s}`, `forearm-${s}`, `hand-${s}`], bend: -1, strict: true },
    { bones: [`thigh-${s}`, `shin-${s}`, `foot-${s}`], bend: 1, strict: true },
  ]),
  'quadruped-v1': ['l', 'r'].flatMap((s) => [
    { bones: [`upper-front-${s}`, `lower-front-${s}`, `paw-front-${s}`], bend: -1 },
    { bones: [`upper-hind-${s}`, `lower-hind-${s}`, `paw-hind-${s}`], bend: 1 },
  ]),
}
/** Joints the disc rule measures besides the limb joints: the tail (the waist, neck and head
 * are left to review: nearly every drawing overlaps them loosely, P1 calibration). */
const TRUNK = /^(tail-[12])$/
/** The joints whose disc is an error: shoulder, elbow, hip, knee (and a quadruped's). */
const DISC_ERROR =
  /^(upper-arm|forearm|thigh|shin|upper-front|lower-front|upper-hind|lower-hind)-[lr]$/

const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
const sideView = (m) => m.view === 'side' || m.view === 'three-quarter'

/** A shape's paint, inherited from its groups. */
function paintOf(el, name) {
  for (let p = el; p; p = p.parent) if (p.attrs?.has(name)) return p.attrs.get(name)
  return undefined
}

/** CIE L* (0-100) of a #rrggbb colour: perceived lightness, so yellow reads lighter than red. */
export function lightness(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y
}

/** The absolute area of a sampled outline (shoelace). */
function area(points) {
  let a = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i++)
    a += points[j][0] * points[i][1] - points[i][0] * points[j][1]
  return Math.abs(a / 2)
}

/** Whether (x, y) is inside any of the filled shapes. */
const insideAny = (fills, x, y) => fills.some((s) => inside(s.points, x, y))

/** The shapes moved by each bone's matrix (pose geometry). */
function posedShapes(shapes, matrices) {
  return shapes.map((s) => {
    const m = s.bone && matrices[s.bone]
    if (!m) return s
    const points = s.points.map(([x, y]) => applyMatrix(m, x, y))
    points.starts = s.points.starts
    return { ...s, points }
  })
}

/**
 * The joints the disc and sweep rules measure: a drawn bone, the pivot it turns about
 * against its nearest drawn ancestor (through undrawn bones: the waist is the spine's pivot,
 * where the chest turns against the hips), and the drawn ancestors.
 */
function joints(m, shapes) {
  const tree = boneTree(m)
  const filled = new Set(shapes.filter((s) => s.filled && s.points.length > 2).map((s) => s.bone))
  const out = []
  for (const [id, b] of Object.entries(tree)) {
    if (!(LIMB.test(id) || TRUNK.test(id)) || !isPoint(b.pivot) || !filled.has(id)) continue
    let top = id
    while (tree[top]?.parent && !filled.has(tree[top].parent) && tree[tree[top].parent]?.parent)
      top = tree[top].parent
    const pivot = tree[top].pivot
    const ancestors = []
    for (let p = tree[top].parent; p; p = tree[p]?.parent) if (filled.has(p)) ancestors.push(p)
    if (!ancestors.length || !isPoint(pivot)) continue
    const end = b.next && isPoint(tree[b.next]?.pivot) ? tree[b.next].pivot : b.tip
    out.push({ id, pivot, end: isPoint(end) ? end : null, ancestors })
  }
  return out
}

/**
 * The joint disc (C3): a disc of 0.4 × the joint's half-width round the pivot is inside the
 * child's fill and inside its drawn ancestors' fill. The half-width is measured across the
 * child's bone at the pivot (rays both ways to the edge of the fill; the smaller of the
 * child's and the parent's). Returns the share of disc samples outside, and where.
 */
function jointDisc(joint, shapes, matrix = null) {
  const fillsOf = (bones) =>
    shapes.filter((s) => s.filled && s.points.length > 2 && bones.includes(s.bone))
  const child = fillsOf([joint.id])
  const parent = fillsOf(joint.ancestors)
  const at = (p) => (matrix ? applyMatrix(matrix, p[0], p[1]) : p)
  const [px, py] = at(joint.pivot)
  if (!insideAny(child, px, py))
    return { outside: 1, where: `the pivot is outside ${joint.id}'s fill` }
  let ux = 0
  let uy = 1
  if (joint.end) {
    const [ex, ey] = at(joint.end)
    const len = Math.hypot(ex - px, ey - py)
    if (len > 0) [ux, uy] = [(ex - px) / len, (ey - py) / len]
  }
  const reach = (fills, dx, dy) => {
    let d = 0
    while (d < 200 && insideAny(fills, px + dx * (d + 1), py + dy * (d + 1))) d++
    return d
  }
  const halfWidth = (fills) => (reach(fills, -uy, ux) + reach(fills, uy, -ux)) / 2
  const half = Math.min(halfWidth(child), insideAny(parent, px, py) ? halfWidth(parent) : Infinity)
  const r = DISC_SHARE * half
  let outChild = 0
  let outParent = 0
  for (let i = 0; i < DISC_SAMPLES; i++) {
    const t = (i / DISC_SAMPLES) * 2 * Math.PI
    const x = px + r * Math.cos(t)
    const y = py + r * Math.sin(t)
    if (!insideAny(child, x, y)) outChild++
    if (!insideAny(parent, x, y)) outParent++
  }
  if (!outChild && !outParent) return { outside: 0 }
  const where = outParent
    ? `${outParent} of ${DISC_SAMPLES} points of the disc (radius ${r.toFixed(0)}) are outside ${joint.ancestors[0]}'s fill`
    : `${outChild} of ${DISC_SAMPLES} points of the disc (radius ${r.toFixed(0)}) are outside ${joint.id}'s fill`
  return { outside: Math.max(outChild, outParent) / DISC_SAMPLES, where }
}

/** The lowest painted y of a bone's shapes with matrix `matrix` (null: no shapes). */
function boneLowest(shapes, bone, matrix) {
  let low = -Infinity
  for (const s of shapes)
    if (s.bone === bone && s.points.length) low = Math.max(low, lowest(s, matrix))
  return Number.isFinite(low) ? low : null
}

export function checkCraft({ m, shapes, error, warn, box }) {
  const rig = RIGS[m.rig]
  const chains = CHAINS[m.rig] ?? []
  const hasGround = typeof m.ground === 'number'
  const bones = m.bones ?? {}

  // foot-ground (C13): every foot and paw stands on the ground in the setup pose.
  if (rig && hasGround)
    for (const id of Object.keys(bones)) {
      if (!FOOT.test(id)) continue
      const low = boneLowest(shapes, id, IDENTITY)
      if (low !== null && Math.abs(low - m.ground) > GROUND_SLACK)
        error(
          'foot-ground',
          `${id}'s lowest point is at y ${low.toFixed(0)}, ${Math.abs(low - m.ground).toFixed(0)} units ${low < m.ground ? 'above' : 'below'} the ground (${m.ground}) in the setup pose; every foot and paw stands on it`,
        )
    }

  // contact (P3): in each shipped pose, the pose's contact feet stand on the ground.
  if (rig && hasGround)
    for (const poseId of Object.keys(m.poses ?? {})) {
      const contact = rig.poses?.[poseId]?.contact
      if (!contact) continue
      let matrices
      try {
        matrices = poseMatrices(m, poseValues(m, poseId))
      } catch {
        continue
      }
      const shift = groundShift(m, matrices, shapes)
      if (shift === null) continue
      for (const foot of contact) {
        if (!matrices[foot]) continue
        const low = boneLowest(shapes, foot, multiply(translate(0, shift), matrices[foot]))
        if (low !== null && m.ground - low > GROUND_SLACK)
          warn(
            'contact',
            `in ${poseId}, ${foot} is ${(m.ground - low).toFixed(0)} units above the ground; the pose has it on the ground. Give the asset pose values for its own leg lengths`,
          )
      }
    }

  // bend-side (C12, P6): a limb drawn bent bends the rig's way.
  if (sideView(m))
    for (const chain of chains) {
      const [a, b, c] = chain.bones.map((id) => bones[id]?.pivot)
      if (![a, b, c].every(isPoint)) continue
      const [ax, ay] = [b[0] - a[0], b[1] - a[1]]
      const [bx, by] = [c[0] - b[0], c[1] - b[1]]
      const bend = (Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) * 180) / Math.PI
      if (bend <= BEND_MIN) continue
      // The middle joint's offset from the line root → end, + forward (+x) for a limb down.
      const lx = c[0] - a[0]
      const ly = c[1] - a[1]
      const side = -(lx * (b[1] - a[1]) - ly * (b[0] - a[0])) * Math.sign(ly || 1)
      if (Math.sign(side) === chain.bend) continue
      const joint = chain.bones[1]
      const want = chain.bend > 0 ? 'forward' : 'back'
      const message = `${joint}'s joint is drawn bent ${bend.toFixed(0)}° the wrong way; ${m.rig} bends it ${want}. Draw the limb straight or bent ${want} (the IK keeps the drawn bend)`
      if (chain.strict) error('bend-side', message)
      else warn('bend-side', message)
    }

  // leg-fit (P5, humanoid): thigh + shin + ankle-to-sole = the hip's height above the ground.
  if (m.rig === 'humanoid-v1' && hasGround)
    for (const s of ['l', 'r']) {
      const [hip, knee, ankle] = [`thigh-${s}`, `shin-${s}`, `foot-${s}`].map(
        (id) => bones[id]?.pivot,
      )
      const sole = boneLowest(shapes, `foot-${s}`, IDENTITY)
      if (![hip, knee, ankle].every(isPoint) || sole === null) continue
      const leg =
        Math.hypot(knee[0] - hip[0], knee[1] - hip[1]) +
        Math.hypot(ankle[0] - knee[0], ankle[1] - knee[1]) +
        (sole - ankle[1])
      const height = m.ground - hip[1]
      if (height > 0 && Math.abs(leg - height) / height > LEG_FIT)
        warn(
          'leg-fit',
          `the ${s === 'l' ? 'left' : 'right'} leg (thigh + shin + ankle to sole) is ${leg.toFixed(0)} units, the hip stands ${height.toFixed(0)} above the ground: ${((100 * (leg - height)) / height).toFixed(0)} %`,
        )
    }

  // limb-order (C9): within a limb, the child's groups come before the parent's.
  const lastIndex = new Map()
  const firstIndex = new Map()
  shapes.forEach((s, i) => {
    if (!s.bone) return
    lastIndex.set(s.bone, i)
    if (!firstIndex.has(s.bone)) firstIndex.set(s.bone, i)
  })
  for (const chain of chains)
    for (let i = 0; i + 1 < chain.bones.length; i++) {
      const [parent, child] = [chain.bones[i], chain.bones[i + 1]]
      if (!firstIndex.has(parent) || !firstIndex.has(child)) continue
      if (firstIndex.get(child) > lastIndex.get(parent))
        warn(
          'limb-order',
          `${child} is drawn after ${parent}: draw the child first so the parent's end covers the joint`,
        )
    }

  // joint-disc (C3, C6, J4): the pivot's disc is inside the child's and the parent's fill.
  const measured = rig ? joints(m, shapes) : []
  for (const joint of measured) {
    const r = jointDisc(joint, shapes)
    if (r.outside > 0)
      (DISC_ERROR.test(joint.id) ? error : warn)(
        'joint-disc',
        `the ${joint.id} joint is not covered round its pivot: ${r.where}; reach both pieces past the pivot (round end on the pivot, parent over it)`,
      )
  }

  // gradient-scope (J7): a gradient shades the shapes of one bone.
  if (m.rig !== 'none') {
    const users = new Map()
    for (const s of shapes)
      for (const name of ['fill', 'stroke']) {
        const ref = /^url\(#([\w-]+)\)$/.exec(paintOf(s.el, name) ?? '')
        if (!ref) continue
        if (!users.has(ref[1])) users.set(ref[1], new Set())
        users.get(ref[1]).add(s.bone ?? '(no bone)')
      }
    for (const [id, used] of users)
      if (used.size > 1)
        error(
          'gradient-scope',
          `the gradient ${id} shades ${[...used].join(', ')}: one gradient per bone, so the shading turns with its part`,
        )
  }

  // prop-grip (C16): a held prop's pivot is inside the hand's fill.
  for (const [id, b] of Object.entries(bones)) {
    if (!id.startsWith('x-') || !/^hand-[lr]$/.test(b?.parent ?? '') || !isPoint(b.pivot)) continue
    const hand = shapes.filter((s) => s.bone === b.parent && s.filled && s.points.length > 2)
    if (hand.length && !insideAny(hand, ...b.pivot))
      warn('prop-grip', `${id}'s pivot (the grip) is not inside ${b.parent}'s fill`)
  }

  // tone-ramp (3): shade and deep darker, light lighter than the base.
  for (const s of Array.isArray(m.swatches) ? m.swatches : []) {
    if (!/^#[0-9a-f]{6}$/i.test(s?.color ?? '')) continue
    const base = lightness(s.color)
    for (const [tone, colour] of Object.entries(s.tones ?? {})) {
      if (!/^#[0-9a-f]{6}$/i.test(colour)) continue
      const l = lightness(colour)
      if ((tone === 'shade' || tone === 'deep') && l >= base)
        warn('tone-ramp', `${s.id}.${tone} (${colour}) is not darker than ${s.id} (${s.color})`)
      if (tone === 'light' && l <= base)
        warn('tone-ramp', `${s.id}.light (${colour}) is not lighter than ${s.id} (${s.color})`)
    }
  }

  // Shaded-game value spread (A/B review, 2026-11-17): a material's lightest and darkest tones
  // differ by at least VALUE_SPREAD L*. No outline is required: the owner prefers form read
  // through value and rim light over a hard contour.
  if (m.style === 'shaded-game') {
    for (const s of Array.isArray(m.swatches) ? m.swatches : []) {
      const tones = [s?.color, ...Object.values(s?.tones ?? {})].filter((c) =>
        /^#[0-9a-f]{6}$/i.test(c ?? ''),
      )
      if (tones.length < 2 || s.id === 'outline') continue
      const ls = tones.map(lightness)
      const spread = Math.max(...ls) - Math.min(...ls)
      if (spread < VALUE_SPREAD)
        warn(
          'value-spread',
          `${s.id}'s tones span ${spread.toFixed(0)} L*; shaded-game needs at least ${VALUE_SPREAD} between the light and the shade of a material`,
        )
    }

    // Drawing rule 15: at most three of skin, cloth, leather and metal (four 30 L* apart do
    // not fit the body-fill range L* 8-95), 30 L* apart between the base colours present.
    const present = (Array.isArray(m.swatches) ? m.swatches : []).filter((s) =>
      MATERIALS.includes(s?.id),
    )
    if (present.length === MATERIALS.length)
      (MATERIALS_KNOWN.has(m.id) ? warn : error)(
        'materials',
        `the figure has all four of ${MATERIALS.join(', ')}; a shaded-game figure has at most three of them (four cannot be ${MATERIAL_SPREAD} L* apart in the body-fill range); name the fourth for what it holds (horn, jerkin) or draw it in one of the others`,
      )
    const based = present.filter((s) => /^#[0-9a-f]{6}$/i.test(s.color ?? ''))
    for (const [i, a] of based.entries())
      for (const b of based.slice(i + 1)) {
        const gap = Math.abs(lightness(a.color) - lightness(b.color))
        if (gap < MATERIAL_SPREAD)
          warn(
            'material-spread',
            `${a.id} (${a.color}) and ${b.id} (${b.color}) are ${gap.toFixed(0)} L* apart; shaded-game needs at least ${MATERIAL_SPREAD} between the materials ${MATERIALS.join(', ')} on one figure`,
          )
      }
  }

  // Hands and shoulders (owner, 2026-11-17, the "looks long-armed" review): hand size against
  // the head, hands hanging close to the body and shoulder width in a front view.
  if (m.rig === 'humanoid-v1' && !/^character-/.test(m.size?.class ?? '') && !isSetStyle(m.style)) {
    const boneShapes = (re) => shapes.filter((x) => x.bone && re.test(x.bone) && x.points.length)
    const extent = (list) => {
      const ps = list.flatMap((x) => x.points)
      return ps.length
        ? {
            x0: Math.min(...ps.map((q) => q[0])),
            x1: Math.max(...ps.map((q) => q[0])),
            y0: Math.min(...ps.map((q) => q[1])),
            y1: Math.max(...ps.map((q) => q[1])),
          }
        : null
    }
    const head = extent(boneShapes(/^head$/))
    if (head) {
      const headH = head.y1 - head.y0
      const headW = head.x1 - head.x0
      const [lo, hi] =
        m.style === 'rounded-cartoon'
          ? HAND_CARTOON
          : m.style === 'shaded-game'
            ? HAND_SHADED
            : HAND_RANGE
      for (const side of ['l', 'r']) {
        const hand = m.bones?.[`hand-${side}`]
        const list = boneShapes(new RegExp(`^hand-${side}$`))
        if (!isPoint(hand?.pivot) || !isPoint(hand?.tip) || !list.length) continue
        const dx = hand.tip[0] - hand.pivot[0]
        const dy = hand.tip[1] - hand.pivot[1]
        const len = Math.hypot(dx, dy) || 1
        const along = list.flatMap((x) =>
          x.points.map((q) => ((q[0] - hand.pivot[0]) * dx + (q[1] - hand.pivot[1]) * dy) / len),
        )
        const handLength = Math.max(...along) - Math.max(0, Math.min(...along))
        const ratio = handLength / headH
        if (ratio < lo || ratio > hi)
          warn(
            'hand-size',
            `hand-${side} is ${ratio.toFixed(2)} × the head's height (wrist to fingertips); ${m.style} hands are ${lo}–${hi} (about 0.75–0.85 in realistic styles)`,
          )
      }
      if (m.view === 'front') {
        const body = extent(boneShapes(/^(chest|spine|hips|thigh-[lr])$/))
        for (const side of ['l', 'r']) {
          const hand = extent(boneShapes(new RegExp(`^hand-${side}$`)))
          if (!hand || !body) continue
          // In a front view the character's right hand is on the viewer's left.
          const gap = side === 'r' ? body.x0 - hand.x1 : hand.x0 - body.x1
          if (gap > HAND_GAP * headW)
            warn(
              'hand-hang',
              `hand-${side} hangs ${gap.toFixed(0)} units away from the body at rest; hands hang close to the body (within ${(HAND_GAP * headW).toFixed(0)} units, ${HAND_GAP} of the head's width)`,
            )
        }
        const shoulderY = m.bones?.['upper-arm-r']?.pivot?.[1]
        if (typeof shoulderY === 'number') {
          const band = boneShapes(/^(chest|upper-arm-[lr])$/)
            .flatMap((x) => x.points)
            .filter((q) => Math.abs(q[1] - shoulderY) < 0.3 * headH)
          if (band.length) {
            const width = Math.max(...band.map((q) => q[0])) - Math.min(...band.map((q) => q[0]))
            const child = /^person-(child|toddler)$/.test(m.size?.class ?? '')
            const [a, b] =
              m.style === 'rounded-cartoon'
                ? SHOULDERS_CARTOON
                : child
                  ? SHOULDERS_CHILD
                  : SHOULDERS
            const r = width / headW
            if (r < a || r > b)
              warn(
                'shoulder-width',
                `the shoulders are ${r.toFixed(2)} head widths wide; ${child ? 'a child' : m.style} is ${a}–${b} (adults about 2–2.5)`,
              )
          }
        }
      }
    }
  }

  // shaded-outline (owner, 2026-11-17: no hard contour in shaded-game): dark strokes along the
  // parts, or dark filled underlays just larger than a part's other shapes, read as an outline.
  if (m.style === 'shaded-game') {
    const paintOf = (el, name) => {
      for (let p = el; p; p = p.parent) if (p.attrs?.has(name)) return p.attrs.get(name)
      return undefined
    }
    const dark = (c) => /^#[0-9a-f]{6}$/i.test(c ?? '') && lightness(c) < CONTOUR_DARK
    const strokes = shapes.filter((x) => {
      if (!x.stroked || (x.bone ?? '').startsWith('x-')) return false
      const width = Number(paintOf(x.el, 'stroke-width') ?? 1)
      return width >= 2 && dark(paintOf(x.el, 'stroke'))
    })
    const box = (pts) => ({
      x0: Math.min(...pts.map((q) => q[0])),
      x1: Math.max(...pts.map((q) => q[0])),
      y0: Math.min(...pts.map((q) => q[1])),
      y1: Math.max(...pts.map((q) => q[1])),
    })
    let underlays = 0
    const byBone = new Map()
    for (const x of shapes)
      if (x.bone && x.filled && x.points.length > 2)
        byBone.set(x.bone, [...(byBone.get(x.bone) ?? []), x])
    for (const list of byBone.values()) {
      const [first, ...rest] = list
      if (!rest.length || !dark(paintOf(first.el, 'fill'))) continue
      const a = box(first.points)
      const b = box(rest.flatMap((x) => x.points))
      const margins = [b.x0 - a.x0, a.x1 - b.x1, b.y0 - a.y0, a.y1 - b.y1]
      if (margins.every((d) => d >= 0.5 && d <= CONTOUR_MARGIN)) underlays++
    }
    if (strokes.length >= CONTOUR_STROKES || underlays >= CONTOUR_UNDERLAYS)
      warn(
        'shaded-outline',
        `a hard contour: ${strokes.length} dark strokes and ${underlays} dark underlays round the parts; shaded-game has no outline (owner, 2026-11-17): form reads through value and rim light, with at most a soft darker edge tone inside the silhouette`,
      )
  }

  // cartoon-outline (owner, 2026-11-17: an elephant and three people with missing lines):
  // rounded-cartoon draws a thick dark outline along the silhouette and the part edges.
  if (m.style === 'rounded-cartoon') {
    const result = cartoonOutline(shapes, box)
    if (result && (result.worst.share < OUTLINE_PART || result.all < OUTLINE_ALL))
      warn(
        'cartoon-outline',
        `the dark outline covers ${(result.all * 100).toFixed(0)} % of the visible part edges (${result.worst.bone}: ${(result.worst.share * 100).toFixed(0)} %); rounded-cartoon outlines the silhouette and every part edge in the outline swatch (14–18 for the silhouette, 8–10 inside), not hidden under later fills`,
      )
  }

  // far-tone (C11): in a side view the far limbs are darker than the near ones; a set style
  // keeps its source's colours (lib/styles.mjs).
  if (rig && sideView(m) && !isSetStyle(m.style)) {
    const stops = gradientLightness(shapes)
    const mean = (side) => {
      let sum = 0
      let weight = 0
      for (const s of shapes) {
        if (!s.filled || !s.bone || !LIMB.test(s.bone) || !s.bone.endsWith(side)) continue
        const fill = paintOf(s.el, 'fill')
        const ref = /^url\(#([\w-]+)\)$/.exec(fill ?? '')
        const l = ref ? stops.get(ref[1]) : /^#[0-9a-f]{6}$/i.test(fill) ? lightness(fill) : null
        const w = area(s.points)
        if (l === undefined || l === null || !w) continue
        sum += l * w
        weight += w
      }
      return weight ? sum / weight : null
    }
    const far = mean('-l')
    const near = mean('-r')
    if (far !== null && near !== null && near - far < FAR_DARKER)
      warn(
        'far-tone',
        `the far limbs (-l) have a mean lightness of ${far.toFixed(0)}, the near limbs (-r) ${near.toFixed(0)} (CIE L*); make the far limbs at least ${FAR_DARKER} darker (the shade tone)`,
      )
  }

  // rom-sweep (J11, P2): the joint ring and the joint disc hold at the range extremes.
  if (rig && SWEEP[m.rig]) {
    let matrices
    try {
      matrices = poseMatrices(m, poseValues(m, 'sweep'))
    } catch {
      return
    }
    const posed = posedShapes(shapes, matrices)
    for (const [id, b] of Object.entries(bones)) {
      if (!LIMB.test(id) || !isPoint(b?.pivot) || !matrices[id]) continue
      if (visibleRing(b.pivot, shapes) >= RING_ERROR) continue // the joint rule reports it
      const ring = visibleRing(applyMatrix(matrices[id], ...b.pivot), posed)
      if (ring >= RING_ERROR)
        warn('rom-sweep', `in sweep, the outline shows ${ring}° round the ${id} joint`)
    }
    for (const joint of measured) {
      if (jointDisc(joint, shapes).outside > 0) continue // reported in the setup pose
      const r = jointDisc(joint, posed, matrices[joint.id])
      if (r.outside > 0) warn('rom-sweep', `in sweep, the ${joint.id} joint opens: ${r.where}`)
    }
  }
}

/** Each gradient's mean stop lightness, by id. */
function gradientLightness(shapes) {
  const out = new Map()
  let root = shapes[0]?.el
  while (root?.parent) root = root.parent
  if (!root) return out
  for (const el of descendants(root)) {
    if (el.name !== 'linearGradient' || !el.attrs.has('id')) continue
    const ls = el.children
      .map((c) => c.attrs.get('stop-color'))
      .filter((c) => /^#[0-9a-f]{6}$/i.test(c ?? ''))
      .map(lightness)
    if (ls.length) out.set(el.attrs.get('id'), ls.reduce((a, b) => a + b, 0) / ls.length)
  }
  return out
}

/** Densified outline points (about every `step` units) of a closed shape. */
function densify(points, step) {
  const out = []
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i]
    const [bx, by] = points[(i + 1) % points.length]
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step))
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n])
  }
  return out
}

/**
 * How much of each part's visible edge carries a visible dark stroke (cartoon-outline): the
 * edge is a part's fill boundary inside no other fill of the part and not hidden by a fill
 * drawn later; a stroke point counts when no later fill hides it. Null without fills.
 */
function cartoonOutline(shapes, box) {
  // P4 (layered scene sets): a fill edge lying on the viewBox border is where the picture is cut
  // off, not a part edge, so it needs no outline (a full-bleed sky, wall or floor band).
  const onBorder = (px, py) => !!box && (px <= 1 || py <= 1 || px >= box[0] - 1 || py >= box[1] - 1)
  const paintOf = (el, name) => {
    for (let p = el; p; p = p.parent) if (p.attrs?.has(name)) return p.attrs.get(name)
    return undefined
  }
  const list = shapes.filter((x) => x.points.length > 2)
  const order = new Map(list.map((x, i) => [x, i]))
  // Cast shadows on the ground carry no outline: shapes in a shadow or ground swatch, and flat
  // ellipses lying on the drawing's lowest edge (owner's sheet, 2026-11-17).
  const bottom = Math.max(...list.flatMap((x) => x.points.map((q) => q[1])))
  const isShadow = (x) => {
    const family = (x.swatch ?? '').split('.')[0]
    if (family === 'shadow' || family === 'ground') return true
    if (x.el.name !== 'ellipse') return false
    const rx = Number(x.el.attrs.get('rx') ?? 0)
    const ry = Number(x.el.attrs.get('ry') ?? 0)
    const low = Math.max(...x.points.map((q) => q[1]))
    return rx > 0 && ry < 0.25 * rx && low >= bottom - 40
  }
  // Soft edges carry no line: a part whose bone is named for light, steam, smoke, a shine or
  // a liquid seen through glass (light, glow, beam, steam, smoke, mist, fog, haze, shine,
  // highlight, sparkle, liquid) is drawn soft on purpose (owner, 2026-11-17).
  const isSoft = (x) => SOFT_PART.test(x.bone ?? '')
  const fills = list.filter((x) => x.filled && !isShadow(x) && !isSoft(x))
  if (!fills.length) return null
  const visible = []
  for (const x of list) {
    if (!x.stroked) continue
    const colour = paintOf(x.el, 'stroke')
    if (!/^#[0-9a-f]{6}$/i.test(colour ?? '') || lightness(colour) >= OUTLINE_DARK) continue
    const width = Number(paintOf(x.el, 'stroke-width') ?? 1)
    const later = fills.filter((o) => order.get(o) > order.get(x))
    for (const [px, py] of densify(x.points, 4))
      if (!later.some((o) => inside(o.points, px, py))) visible.push([px, py, width])
  }
  // A part filled in a dark outline colour (a tyre, an eye, a cord) is its own outline.
  const selfLined = (f) => {
    const colour = paintOf(f.el, 'fill')
    return /^#[0-9a-f]{6}$/i.test(colour ?? '') && lightness(colour) < OUTLINE_DARK
  }
  const groups = new Map()
  for (const f of fills) groups.set(f.bone ?? '-', [...(groups.get(f.bone ?? '-') ?? []), f])
  let total = 0
  let covered = 0
  let worst = { bone: '-', share: 1 }
  for (const [bone, part] of groups) {
    let tot = 0
    let cov = 0
    for (const f of part) {
      const later = fills.filter((o) => order.get(o) > order.get(f) && !part.includes(o))
      for (const [px, py] of densify(f.points, 6)) {
        if (part.some((o) => o !== f && inside(o.points, px, py))) continue
        if (later.some((o) => inside(o.points, px, py))) continue
        if (onBorder(px, py)) continue
        tot++
        if (selfLined(f)) cov++
        else if (visible.some(([vx, vy, w]) => Math.hypot(vx - px, vy - py) <= w / 2 + 5)) cov++
      }
    }
    if (tot < OUTLINE_MIN_EDGE) continue
    total += tot
    covered += cov
    if (cov / tot < worst.share) worst = { bone, share: cov / tot }
  }
  return total ? { all: covered / total, worst } : null
}
