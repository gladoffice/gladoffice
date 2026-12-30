// SPDX-License-Identifier: Apache-2.0
// The motion library applied to a rigged asset (docs/spec/svg-asset-library.md, 10): the
// motion's keys are sampled with this character's own bone lengths (forward kinematics),
// feet on the ground stay planted, and the result is written as bone and IK-target tracks.
// Pure: project in, project out; `ApplyMotionCommand` wraps it as one undo step.
import { thinSamples, type BoneSample } from '../bones/bake'
import {
  boneWorldMatrices,
  IDENTITY,
  IK_PROPERTIES,
  ikKeyBoneId,
  poseAt,
  setupPose,
  stretchedMatrices,
  validIk,
} from '../bones/pose'
import type { Pose } from '../bones/types'
import { flattenPathData } from '../engine/region'
import { isConvertibleToPath, shapeToPathData } from '../engine/to-path'
import { applyMatrix, invertMatrix, matrixForTransform, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type {
  AnimatableProperty,
  IkConstraint,
  Keyframe,
  NodeId,
  Project,
  Vec2,
} from '../model/types'
import type { Command } from '../store/commands'
import { isTrackOf, newTrack } from '../store/track-commands'
import { applyClip, clipsFor } from './clips'
import { cycleKeys, motionAt, type CycleKey } from '@gladoffice/artboard/rig'
import { MOTIONS, RIGS, type Motion, type PoseValues, type Rig } from './index'
import {
  addLocal,
  blendLocal,
  blendWeight,
  lerp,
  maskedBones,
  rigFeet,
  type MotionBlend,
} from './motion-blend'

export interface MotionEntry {
  id: string
  /** a standard rig's motion; a pixel asset's clip has none */
  motion?: Motion
  /** a pixel asset's clip: its id as the asset names it (asset data, not translated) */
  label?: string
}

/**
 * The motions of the document's standard rig that support its view, in library order; a
 * pixel `frames` asset's clips in its own order (svg-asset-library.md, 15).
 */
export function motionsFor(project: Project): MotionEntry[] {
  const clips = clipsFor(project)
  if (clips.length) return clips.map((id) => ({ id, label: id }))
  const asset = project.asset
  if (!asset || !project.bones || !RIGS[asset.rig]) return []
  return Object.entries(MOTIONS[asset.rig]?.motions ?? {})
    .filter(([, motion]) => motion.views.includes(asset.view))
    .map(([id, motion]) => ({ id, motion }))
}

/**
 * How far a travelling motion has carried the character along x at `timeMs` since time 0:
 * the standard rig root's artboard x then minus at 0. Null when the document has no standard
 * rig or its root no `x` track. Shifting a frame by `-travel(t)` as a whole draws it in place
 * (the sprite sheet, svg-editor.md Export) with the IK targets moved along.
 */
export function rootTravel(project: Project): ((timeMs: number) => number) | null {
  const rig = project.asset && RIGS[project.asset.rig]
  const bones = project.bones
  if (!rig || !bones) return null
  const root = Object.keys(rig.bones).find((id) => rig.bones[id].parent === null && bones[id])
  if (!root || !project.tracks.some((track) => isTrackOf(track, { boneId: root }, 'x'))) return null
  const x = (timeMs: number) => boneWorldMatrices(project, poseAt(project, timeMs)).get(root)!.e
  const start = x(0)
  return (timeMs) => x(timeMs) - start
}

/**
 * The drawing on `boneId` in the setup pose: the outline points (artboard px, within half a
 * unit) of every visible shape attached to it or inside a group attached to it, and half the
 * widest stroke among them (a stroke reaches that far past its outline).
 */
export function drawnOutline(project: Project, boneId: string): { points: Vec2[]; pad: number } {
  const points: Vec2[] = []
  let pad = 0
  const visit = (id: NodeId, parent: Matrix, attached: boolean) => {
    const node = project.nodes[id]
    if (!node || !node.visible || (node.boneId && node.boneId !== boneId)) return
    const on = attached || node.boneId === boneId
    const matrix = multiplyMatrices(parent, matrixForTransform(node.transform))
    if (node.type === 'group') {
      for (const child of node.children) visit(child, matrix, on)
      return
    }
    if (!on) return
    const d = node.type === 'path' ? node.d : isConvertibleToPath(node) ? shapeToPathData(node) : ''
    for (const ring of flattenPathData(d, matrix, 0.5) ?? []) points.push(...ring)
    if (node.stroke && node.stroke.paint.kind !== 'none' && node.stroke.width > 0) {
      const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c))
      pad = Math.max(pad, (node.stroke.width * scale) / 2)
    }
  }
  for (const id of project.rootIds) visit(id, IDENTITY, false)
  return { points, pad }
}

const degreesOf = (m: Matrix) => (Math.atan2(m.b, m.a) * 180) / Math.PI
const nearTurn = (angle: number, near: number) => angle + 360 * Math.round((near - angle) / 360)

/** What the motion needs to know about the character, from its setup pose. */
function character(project: Project, rig: Rig) {
  const bones = project.bones!
  const setup = setupPose(project)
  const world = boneWorldMatrices(project, setup)
  const top = (id: string) => {
    let current = id
    const seen = new Set<string>()
    while (bones[current].parentId && bones[bones[current].parentId!] && !seen.has(current)) {
      seen.add(current)
      current = bones[current].parentId!
    }
    return current
  }
  const groundOf = (id: string) => world.get(top(id))!.f
  const rigBones = Object.keys(rig.bones).filter((id) => bones[id])
  const root = rigBones.find((id) => rig.bones[id].parent === null)
  return { project, bones, setup, world, groundOf, rigBones, root }
}

type Character = ReturnType<typeof character>

/** The forward-kinematics pose of `values`, the rig's root moved `travel` along x. */
function fkPose(c: Character, values: PoseValues, travel: number): Pose {
  const pose: Pose = { ...c.setup }
  for (const id of c.rigBones) {
    const turn = values[id]
    const shift = values[`${id}.x`]
    const lift = values[`${id}.y`]
    if (!turn && !shift && !lift) continue
    const leg = c.groundOf(id) - c.world.get(id)!.f
    pose[id] = {
      ...pose[id],
      rotation: pose[id].rotation + (turn ?? 0),
      x: pose[id].x + (shift ?? 0) * leg,
      y: pose[id].y + (lift ?? 0) * leg,
    }
  }
  if (travel && c.root) pose[c.root] = { ...pose[c.root], x: pose[c.root].x + travel }
  return pose
}

/**
 * A foot's sole in the setup pose, on the ground: its heel and toe are the back and front of
 * the drawn foot's bottom edge (a shoe reaches past the bone's tip); a foot with nothing
 * drawn on it has its toe under the tip and its heel behind the ankle by 0.3 of the ankle to
 * the tip. `floor` is the lowest the drawing may go: the ground, or its sole when drawn lower.
 */
function sole(c: Character, foot: string) {
  const setup = c.world.get(foot)!
  const ankle = applyMatrix(setup, { x: 0, y: 0 })
  const tip = applyMatrix(setup, { x: c.bones[foot].length, y: 0 })
  const ground = c.groundOf(foot)
  const { points, pad } = drawnOutline(c.project, foot)
  let heel = { x: ankle.x - 0.3 * (tip.x - ankle.x), y: ground }
  let toe = { x: tip.x, y: ground }
  let floor = ground
  if (points.length > 0) {
    // the back-most and front-most points of the bottom edge, the drawing set on the ground
    const forward = tip.x < ankle.x ? -1 : 1
    const bottom = Math.max(...points.map((point) => point.y))
    const band = Math.max(2, 0.1 * (bottom - Math.min(...points.map((point) => point.y))))
    const edge = points.filter((point) => point.y >= bottom - band)
    const end = (sign: number) =>
      edge.reduce((best, point) => (sign * forward * (point.x - best.x) > 0 ? point : best))
    heel = { x: end(-1).x, y: end(-1).y + ground - bottom }
    toe = { x: end(1).x, y: end(1).y + ground - bottom }
    floor = Math.max(ground, bottom + pad)
  }
  return {
    toe,
    heel,
    tip,
    ground,
    length: toe.x - heel.x,
    inverse: invertMatrix(setup) ?? IDENTITY,
    drawing: points,
    /** how far below the ground the drawing's lowest point is allowed, less the stroke */
    slack: floor - ground - pad,
  }
}

type Sole = ReturnType<typeof sole>

/**
 * Heel and toe of a posed foot, which of them is lower (on the ground first), and its lowest
 * point (sole, tip or drawing) measured as if the drawing stood on the ground in the setup.
 */
function soleNow(s: Sole, world: Matrix) {
  const delta = multiplyMatrices(world, s.inverse)
  const heel = applyMatrix(delta, s.heel)
  const toe = applyMatrix(delta, s.toe)
  const kind: 'heel' | 'toe' = heel.y >= toe.y - 1e-6 ? 'heel' : 'toe'
  // the bone's tip stands for a foot with nothing drawn on it
  let lowest = Math.max(
    heel.y,
    toe.y,
    s.drawing.length > 0 ? -Infinity : applyMatrix(delta, s.tip).y,
  )
  for (const point of s.drawing)
    lowest = Math.max(lowest, delta.b * point.x + delta.d * point.y + delta.f - s.slack)
  return { heel, toe, kind, point: kind === 'heel' ? heel : toe, lowest }
}

/** A foot's heel or toe moving along the ground while it stays on it. */
export interface FootSlide {
  foot: string
  from: number
  to: number
  /** how far the point moved along x in that stretch, artboard units */
  distance: number
}

/**
 * How close a foot's lowest point comes to the ground, and to the lowest it goes, to count as
 * standing (artboard units): a planted foot of the motion library sits within a few units.
 */
const GROUNDED = 5
/** The movement of the contact point over one stance that is a slide. */
const SLIDE = 4
/** The shortest time on the ground that counts as standing (ms). */
const MIN_STANCE = 150
/** Faster than this along the ground (units per ms) the foot is leaving, not standing. */
const LEAVING = 0.08

/**
 * The slides of a standard rig's feet (svg-bones.md, Checks for agents): over `frames` (times
 * and the bones' world matrices then), each stance (the foot's lowest point on its floor, the
 * motion library's sole, for 150 ms or more) in which the point touching the ground moves
 * along it by more than 2 units in all. A foot rolling over its heel or toe moves its contact
 * point by nothing; a planted foot dragged along does. The feet are the bones the rig's motions
 * list in `contact`. Empty for a document without a standard rig.
 */
export function footSlides(
  project: Project,
  frames: { time: number; world: Map<string, Matrix> }[],
): FootSlide[] {
  const asset = project.asset
  const rig = asset && RIGS[asset.rig]
  if (!rig || !project.bones) return []
  const listed = Object.values(MOTIONS[asset.rig]?.motions ?? {}).flatMap((motion) =>
    motion.keys.flatMap((key) => key.contact ?? []),
  )
  const feet = [...new Set(listed)].filter((id) => project.bones![id])
  if (feet.length === 0) return []
  const c = character(project, rig)
  const slides: FootSlide[] = []
  for (const foot of feet) {
    const s = sole(c, foot)
    // the drawing (or, with nothing drawn, its sole and tip), measured as soleNow does
    const points = s.drawing.length > 0 ? s.drawing : [s.heel, s.toe, s.tip]
    const slack = s.drawing.length > 0 ? s.slack : 0
    const placed = frames.map((frame) => {
      const delta = multiplyMatrices(frame.world.get(foot)!, s.inverse)
      let lowest = 0
      let depth = -Infinity
      points.forEach((point, index) => {
        const y = delta.b * point.x + delta.d * point.y + delta.f - slack
        if (y > depth) [depth, lowest] = [y, index]
      })
      return { delta, lowest, depth }
    })
    // on the ground: near the floor (not far below it: a foot sunk into the ground is not
    // standing on it) and near the lowest the foot goes in the animation
    const deepest = Math.max(...placed.map((at) => at.depth))
    const grounded = placed.map(
      (at) => at.depth >= deepest - GROUNDED && Math.abs(at.depth - s.ground) <= GROUNDED,
    )
    // each step's movement of the contact point; a fast one is the foot leaving (a toe drag
    // as it swings off), not a stance that slides
    const steps = frames.slice(1).map((frame, i) => {
      const point = points[placed[i].lowest]
      const move = applyMatrix(placed[i + 1].delta, point).x - applyMatrix(placed[i].delta, point).x
      const slow = Math.abs(move) <= LEAVING * (frame.time - frames[i].time)
      // while the contact passes from one point to another (rolling) it does not slide
      const same = placed[i].lowest === placed[i + 1].lowest
      return { move: same ? move : 0, standing: grounded[i] && grounded[i + 1] && slow }
    })
    for (const [first, last] of runs(steps.map((step) => step.standing))) {
      // a swinging foot that brushes the ground for a moment is no stance
      if (frames[last + 1].time - frames[first].time < MIN_STANCE) continue
      // the farthest the contact drifts from where it stood (small wobbles cancel out)
      let at = 0
      let [low, high] = [0, 0]
      for (const step of steps.slice(first, last + 1)) {
        at += step.move
        ;[low, high] = [Math.min(low, at), Math.max(high, at)]
      }
      const distance = high - low
      if (distance > SLIDE)
        slides.push({ foot, from: frames[first].time, to: frames[last + 1].time, distance })
    }
  }
  return slides
}

/** Planted stretches of a flag list: [first, last] index pairs. */
function runs(flags: boolean[]): [number, number][] {
  const result: [number, number][] = []
  for (let i = 0; i < flags.length; i += 1) {
    if (!flags[i] || (i > 0 && flags[i - 1])) continue
    let j = i
    while (j + 1 < flags.length && flags[j + 1]) j += 1
    result.push([i, j])
  }
  return result
}

/** The forward speed (units per ms) at which the planted feet do not slide. */
function travelSpeed(
  c: Character,
  keys: CycleKey[],
  motion: Motion,
  names: string[],
  feet: string[],
) {
  const span = motion.loop ? 2 * motion.duration : motion.duration
  const step = motion.duration / 100
  const times: number[] = []
  for (let t = 0; t <= span + 1e-9; t += step) times.push(t)
  const frames = times.map((t) => motionAt(keys, motion, names, t))
  let distance = 0
  let duration = 0
  for (const foot of feet) {
    const s = sole(c, foot)
    for (const [first, last] of runs(frames.map((f) => f.contact.has(foot)))) {
      if (first === 0 || last === times.length - 1 || first === last) continue
      const at = (i: number) =>
        soleNow(s, boneWorldMatrices(c.project, fkPose(c, frames[i].values, 0)).get(foot)!)
      const start = at(first)
      const end = at(last)
      const heel = start.kind === 'heel' ? start.heel.x : start.toe.x - s.length
      distance += heel + (end.kind === 'toe' ? s.length : 0) - end.point.x
      duration += times[last] - times[first]
    }
  }
  return duration > 0 ? distance / duration : 0
}

/**
 * Each frame's drop: the largest of the frames' `need`s, each fading to nothing `width` ms
 * away, never below 0. `times` are in order, so only the frames within the width are
 * weighed, a window moved along them: a long loop is not weighed against every frame at
 * every frame (Codex svg-blend2-r1, P2).
 */
export function spreadDrops(need: readonly number[], times: readonly number[], width: number) {
  let from = 0
  let to = 0
  return times.map((time) => {
    while (times[from] <= time - width) from += 1
    while (to < times.length && times[to] < time + width) to += 1
    let most = 0
    for (let j = from; j < to; j += 1)
      most = Math.max(most, need[j] * (1 - Math.abs(times[j] - time) / width))
    return most
  })
}

/** An extra bone on the root named for a ball or wheel rolls with the travel (spec, section 6). */
const ROLLS = /(^|-)(ball|wheels?)(-|$)/

const TOLERANCE = { rotation: 0.1, position: 0.1 }
/** The share of a leg's length a planted leg stretches to at most. */
const REACH = 0.99

/**
 * Writes the motion `motionId` at `atMs` (svg-asset-library.md, 10): one cycle or more for a
 * loop (to the document's end), the whole motion for a once; the document grows to fit. Bones
 * in an IK chain are moved through their targets, keyed at the forward-kinematics tips; a
 * chain the motion bends the other way has its bend flipped. `newId` names new tracks and keys.
 * `blend` limits it to a mask, crossfades it with the keys already there or adds it to them
 * as a layer (Blending), baked into the same keys.
 */
export function applyMotion(
  project: Project,
  motionId: string,
  atMs: number,
  newId: () => string,
  blend: MotionBlend = {},
): Project {
  if (clipsFor(project).length) return applyClip(project, motionId, atMs, newId)
  const asset = project.asset
  const rig = asset && RIGS[asset.rig]
  const motion = asset && MOTIONS[asset.rig]?.motions[motionId]
  if (!asset || !rig || !motion || !project.bones || !motion.views.includes(asset.view))
    return project
  const c = character(project, rig)
  const keys = cycleKeys(motion, rig, asset)
  const names = [...new Set(keys.flatMap((key) => Object.keys(key.values)))]
  const feet = [...new Set(keys.flatMap((key) => [...key.contact]))].filter((id) => c.bones[id])
  const soles = new Map(feet.map((foot) => [foot, sole(c, foot)]))
  const start = Math.max(0, atMs)
  const end = motion.loop
    ? Math.max(start + motion.duration, project.duration)
    : start + motion.duration
  const step = 1000 / (project.fps > 0 ? project.fps : 30)
  const times: number[] = []
  // each time from the start, not summed: a sum drifts below a key it should reach
  for (let k = 0; start + k * step < end - 1e-6; k += 1) times.push(start + k * step)
  times.push(end)

  const additive = blend.additive === true
  const owned = maskedBones(rig, project, blend.mask)
  const travels = !!motion.travel && !additive
  const weight = blendWeight(blend, start, end, !motion.loop && end < project.duration)
  const speed = travels ? travelSpeed(c, keys, motion, names, feet) : 0
  // a motion starts where the character is: a travel from the start, a stand where the
  // crossfade ends; an additive layer is offsets from the setup
  const baseRoot = (time: number) =>
    c.root ? poseAt(project, time)[c.root].x - c.setup[c.root].x : 0
  const rootStart = additive ? 0 : baseRoot(travels ? start : start + weight.window)
  const chains = validIk(project)
  const footOf = (boneId: string) => feet.find((foot) => c.bones[foot].parentId === boneId)
  // The bone the legs hang from (hips, body): lowered where a planted leg cannot reach.
  const legs = chains.filter((constraint) => footOf(constraint.boneIds.at(-1)!))
  let carrier = legs.length > 0 ? c.bones[legs[0].boneIds[0]].parentId : null
  while (carrier && c.bones[carrier]?.parentId && c.bones[carrier].parentId !== c.root)
    carrier = c.bones[carrier].parentId
  // the world's down in the carrier's parent space (its x and y move it)
  const holder = carrier && c.bones[carrier].parentId
  const down = applyMatrix(
    { ...((holder && invertMatrix(c.world.get(holder)!)) || IDENTITY), e: 0, f: 0 },
    { x: 0, y: 1 },
  )
  const frameAt = (time: number, drop: number) => {
    const at = motionAt(keys, motion, names, time - start)
    const pose = fkPose(c, at.values, rootStart + speed * (time - start))
    if (drop && carrier)
      pose[carrier] = {
        ...pose[carrier],
        x: pose[carrier].x + down.x * drop,
        y: pose[carrier].y + down.y * drop,
      }
    return { time, ...at, pose, world: boneWorldMatrices(project, pose), drop }
  }
  // A loop is worked out with a cycle before and after its span, so its plants and fades
  // continue across the cycle's seam and its last frame meets its first.
  const lead = motion.loop ? times.filter((t) => t < start + motion.duration - 1e-6) : []
  const tail = motion.loop ? times.filter((t) => t > end - motion.duration + 1e-6) : []
  const allTimes = [
    ...lead.map((t) => t - motion.duration),
    ...times,
    ...tail.map((t) => t + motion.duration),
  ]
  const offset = lead.length
  let frames = allTimes.map((time) => frameAt(time, 0))

  // Planted feet: the heel or toe on the ground stays where it landed; between plants the
  // correction fades from one to the next, and no foot goes below the ground.
  const plant = () => {
    const corrections = new Map<string, Vec2[]>()
    for (const foot of feet) {
      const s = soles.get(foot)!
      const now = frames.map((frame) => soleNow(s, frame.world.get(foot)!))
      const fixed: (Vec2 | null)[] = frames.map(() => null)
      for (const [first, last] of runs(frames.map((frame) => frame.contact.has(foot)))) {
        const anchor = now[first]
        const heel = anchor.kind === 'heel' ? anchor.heel.x : anchor.toe.x - s.length
        for (let i = first; i <= last; i += 1) {
          const x = heel + (now[i].kind === 'toe' ? s.length : 0)
          fixed[i] = { x: x - now[i].point.x, y: s.ground - now[i].point.y }
        }
      }
      // the planted frames on either side of each frame, in two passes: a long stretch
      // without a plant is not searched again from every frame in it
      const next: number[] = []
      for (let i = fixed.length - 1, at = fixed.length; i >= 0; i -= 1) {
        next[i] = at
        if (fixed[i]) at = i
      }
      let before = -1
      const result = fixed.map((value, i) => {
        if (value) {
          before = i
          return value
        }
        const after = next[i]
        const a = before >= 0 ? fixed[before]! : null
        const b = after < fixed.length ? fixed[after]! : null
        if (!a || !b) return a ?? b ?? { x: 0, y: 0 }
        const u = (allTimes[i] - allTimes[before]) / (allTimes[after] - allTimes[before])
        return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }
      })
      corrections.set(
        foot,
        result.map((value, i) => {
          const lowest = now[i].lowest + value.y
          return lowest > s.ground ? { x: value.x, y: value.y - (lowest - s.ground) } : value
        }),
      )
    }
    return corrections
  }
  // A limb's tip as forward kinematics puts it, a planted foot's corrected.
  const tipAt = (i: number, last: string, corrections: Map<string, Vec2[]>) => {
    const tip = applyMatrix(frames[i].world.get(last)!, { x: c.bones[last].length, y: 0 })
    const foot = footOf(last)
    const shift = foot ? corrections.get(foot)![i] : { x: 0, y: 0 }
    return { x: tip.x + shift.x, y: tip.y + shift.y }
  }
  // How far the carrier must go down so each planted leg reaches its foot (a hair short of
  // straight, where the knee would snap).
  const shortfall = (i: number, corrections: Map<string, Vec2[]>) => {
    let need = 0
    for (const constraint of legs) {
      if (constraint.boneIds.length < 2) continue
      const [a, b] = constraint.boneIds as [string, string]
      if (!frames[i].contact.has(footOf(b)!)) continue
      const pivot = applyMatrix(frames[i].world.get(a)!, { x: 0, y: 0 })
      const tip = tipAt(i, b, corrections)
      const pose = frames[i].pose[b]
      const reach = REACH * (Math.hypot(pose.x, pose.y) + Math.abs(c.bones[b].length))
      const dx = tip.x - pivot.x
      if (Math.abs(dx) >= reach) continue
      need = Math.max(need, tip.y - pivot.y - Math.sqrt(reach * reach - dx * dx))
    }
    return need
  }
  let corrections = plant()
  for (let pass = 0; carrier && pass < 4; pass += 1) {
    const need = frames.map((_, i) => shortfall(i, corrections))
    if (Math.max(...need) < 0.25) break
    // spread to the neighbouring frames, so the body eases down and up again
    const width = Math.max(step, 0.15 * motion.duration)
    const extra = spreadDrops(need, allTimes, width)
    frames = frames.map((frame, i) =>
      extra[i] > 0 ? frameAt(frame.time, frame.drop + extra[i]) : frame,
    )
    corrections = plant()
  }

  // Which limbs the motion takes, and which are legs (a planted foot or paw below them).
  const legFeet = rigFeet(asset.rig)
  const isLeg = (constraint: IkConstraint) => {
    const last = constraint.boneIds.at(-1)!
    return Object.keys(c.bones).some((id) => legFeet.has(id) && c.bones[id].parentId === last)
  }
  const takes = (constraint: IkConstraint) => constraint.boneIds.some((id) => owned.has(id))
  const moves = (id: string) =>
    names.includes(id) || names.includes(`${id}.x`) || names.includes(`${id}.y`)

  // One rule for a chain's mix and bend (svg-bones.md, Model): a motion that takes it in full
  // from its start, with no earlier keys on its target (they were solved with the bend it has),
  // plays it at full IK and gives it the motion's bend; any other leaves them and their keys.
  const keyedTarget = (constraint: IkConstraint) =>
    project.tracks.some(
      (track) => track.boneId === constraint.targetId && track.keyframes.length > 0,
    )
  const full = new Set(
    chains.filter(
      (constraint) =>
        !additive && weight.at(start) >= 1 && takes(constraint) && !keyedTarget(constraint),
    ),
  )
  const ik = (project.ik ?? []).map((constraint) => {
    if (!full.has(constraint)) return constraint
    const { mix: _mix, ...whole } = constraint
    if (constraint.boneIds.length < 2) return whole
    let votes = 0
    for (const frame of frames) {
      const [a, b] = constraint.boneIds as [string, string]
      const pivot = applyMatrix(frame.world.get(a)!, { x: 0, y: 0 })
      const elbow = applyMatrix(frame.world.get(b)!, { x: 0, y: 0 })
      const tip = applyMatrix(frame.world.get(b)!, { x: c.bones[b].length, y: 0 })
      const cross =
        (tip.x - pivot.x) * (elbow.y - pivot.y) - (tip.y - pivot.y) * (elbow.x - pivot.x)
      const size =
        Math.hypot(tip.x - pivot.x, tip.y - pivot.y) *
        Math.hypot(elbow.x - pivot.x, elbow.y - pivot.y)
      if (size > 0 && Math.abs(cross) / size > 0.02) votes += cross < 0 ? -1 : 1
    }
    const bend: 1 | -1 = votes < 0 ? -1 : 1
    return votes !== 0 ? { ...whole, bend } : whole
  })
  // solved at each frame's time with the Mix and Bend keys that stay, as playback has them
  const fullEnds = new Set([...full].map(ikKeyBoneId))
  const solvedProject: Project = {
    ...project,
    ik,
    tracks: project.tracks.filter(
      (track) => IK_PROPERTIES.has(track.property) && !fullEnds.has(track.boneId!),
    ),
  }
  const driven = new Set(chains.flatMap((constraint) => constraint.boneIds))
  const dropped = carrier && frames.some((frame) => frame.drop > 0) ? [carrier] : []
  // An earlier motion's lifts and shifts are written over (to the setup) by a replace.
  const keyed = (id: string, property: AnimatableProperty) =>
    !additive &&
    !(id === c.root && property === 'x') &&
    project.tracks.some(
      (track) => isTrackOf(track, { boneId: id }, property) && track.keyframes.length,
    )
  const lifted = new Set(
    c.rigBones.filter(
      (id) =>
        owned.has(id) && (names.includes(`${id}.y`) || dropped.includes(id) || keyed(id, 'y')),
    ),
  )
  const shifted = new Set(
    c.rigBones.filter(
      (id) =>
        owned.has(id) &&
        (names.includes(`${id}.x`) ||
          (dropped.includes(id) && Math.abs(down.x) > 1e-9) ||
          keyed(id, 'x')),
    ),
  )
  const rootX =
    !additive &&
    !!c.root &&
    owned.has(c.root) &&
    (travels ||
      project.tracks.some(
        (track) => isTrackOf(track, { boneId: c.root! }, 'x') && track.keyframes.length,
      ))
  const turned = c.rigBones.filter(
    (id) => !driven.has(id) && id !== c.root && owned.has(id) && (!additive || names.includes(id)),
  )
  // A limb hangs from a written bone: an arm is re-keyed to follow it, a leg keeps its foot.
  const moved = new Set([...turned, ...lifted, ...shifted, ...(rootX ? [c.root!] : [])])
  const under = (constraint: IkConstraint) => {
    for (let id = c.bones[constraint.boneIds[0]].parentId; id; id = c.bones[id]?.parentId ?? null)
      if (moved.has(id)) return true
    return false
  }
  const written = chains.filter(
    (constraint) =>
      (takes(constraint) && (!additive || constraint.boneIds.some(moves))) ||
      (!isLeg(constraint) && under(constraint)),
  )
  const targets = new Set(written.map((constraint) => constraint.targetId))
  // A foot on a leg that keeps its target keeps its angle when the body above it moves.
  const planted = new Set(
    c.rigBones.filter((id) => {
      const parent = c.bones[id].parentId
      const chain = chains.find((constraint) => constraint.boneIds.at(-1) === parent)
      return !turned.includes(id) && !!chain && !written.includes(chain) && under(chain)
    }),
  )
  // A ball or wheel on the root turns by the root's travel over its radius (the pivot-to-tip
  // length), as written: it slows and stops with the root.
  const rolling = rootX
    ? Object.keys(c.bones).filter(
        (id) =>
          !c.rigBones.includes(id) &&
          c.bones[id].parentId === c.root &&
          c.bones[id].length > 0 &&
          ROLLS.test(id) &&
          (travels ||
            project.tracks.some(
              (track) => isTrackOf(track, { boneId: id }, 'rotation') && track.keyframes.length,
            )),
      )
    : []

  // Each frame: the base (the keys already there, IK solved) and the motion composed per bone,
  // then each written limb's target (a leg's in artboard space, any other at its tip).
  const restTips = new Map(
    chains.map((constraint) => {
      const last = constraint.boneIds.at(-1)!
      return [constraint, applyMatrix(c.world.get(last)!, { x: c.bones[last].length, y: 0 })]
    }),
  )
  const compose = (i: number) => {
    const frame = frames[i]
    const w = weight.at(frame.time)
    const base = poseAt(project, frame.time)
    const baseWorld = boneWorldMatrices(project, base)
    const pose: Pose = { ...base }
    for (const id of c.rigBones)
      if (owned.has(id))
        pose[id] = additive
          ? addLocal(base[id], frame.pose[id], c.setup[id], w)
          : blendLocal(base[id], frame.pose[id], w)
    // the root's rotation is never written (turned leaves it out), so it plays as the base's
    if (c.root) pose[c.root] = { ...pose[c.root], rotation: base[c.root].rotation }
    const world = boneWorldMatrices(project, pose)
    const stretched = stretchedMatrices(world, pose)
    for (const constraint of written) {
      const last = constraint.boneIds.at(-1)!
      let tip = applyMatrix(stretched.get(last)!, { x: c.bones[last].length, y: 0 })
      if (isLeg(constraint) && takes(constraint)) {
        let motionTip = tipAt(i, last, corrections)
        // a mask without the root: the leg moves from its hip where the body stands, not with
        // the motion's travel and drop
        if (!additive && c.root && !owned.has(c.root)) {
          const top = constraint.boneIds[0]
          const [at, from] = [world.get(top)!, frame.world.get(top)!]
          motionTip = { x: motionTip.x + at.e - from.e, y: motionTip.y + at.f - from.f }
        }
        const baseTip = applyMatrix(baseWorld.get(constraint.targetId)!, { x: 0, y: 0 })
        const rest = restTips.get(constraint)!
        tip = additive
          ? { x: baseTip.x + w * (motionTip.x - rest.x), y: baseTip.y + w * (motionTip.y - rest.y) }
          : { x: lerp(baseTip.x, motionTip.x, w), y: lerp(baseTip.y, motionTip.y, w) }
      }
      const parent = c.bones[constraint.targetId].parentId
      const local = parent
        ? applyMatrix(invertMatrix(stretched.get(parent)!) ?? IDENTITY, tip)
        : tip
      pose[constraint.targetId] = { ...pose[constraint.targetId], x: local.x, y: local.y }
    }
    return { base, pose, world, baseWorld }
  }

  // Samples per bone; children of a chain keep the world angle forward kinematics gave them.
  const samples = new Map<string, BoneSample[]>()
  const push = (id: string, time: number, x: number, y: number, rotation: number) => {
    const list = samples.get(id) ?? []
    const previous = list.at(-1)?.rotation ?? rotation
    list.push({ timeMs: time, x, y, rotation: nearTurn(rotation, previous) })
    samples.set(id, list)
  }
  const angled = [...turned, ...planted]
  frames.forEach((frame, i) => {
    if (i < offset || i >= offset + times.length) return
    const { base, pose: patch, world, baseWorld } = compose(i)
    const solved = boneWorldMatrices(solvedProject, poseAt(solvedProject, frame.time, patch))
    for (const id of angled) {
      const parent = c.bones[id].parentId
      const goal = (planted.has(id) ? baseWorld : world).get(id)!
      const rotation =
        parent && driven.has(parent)
          ? degreesOf(goal) - degreesOf(solved.get(parent)!)
          : patch[id].rotation
      push(id, frame.time, patch[id].x, patch[id].y, nearTurn(rotation, patch[id].rotation))
    }
    for (const id of rolling) {
      // the base's own turn, plus the travel the written root adds to the base's
      const roll = (patch[c.root!].x - base[c.root!].x) / c.bones[id].length
      const rotation = base[id].rotation + roll * (180 / Math.PI)
      // whole turns count: no nearTurn, which would take a fast wheel the shorter way back
      samples.set(id, [...(samples.get(id) ?? []), { timeMs: frame.time, ...patch[id], rotation }])
    }
    for (const id of new Set([...targets, ...lifted, ...shifted, ...(rootX ? [c.root!] : [])]))
      if (!angled.includes(id)) push(id, frame.time, patch[id].x, patch[id].y, patch[id].rotation)
  })

  const outputs: [string, AnimatableProperty, number?][] = []
  for (const id of [...angled, ...rolling]) outputs.push([id, 'rotation'])
  for (const id of lifted) outputs.push([id, 'y'])
  for (const id of shifted) outputs.push([id, 'x'])
  for (const id of targets) outputs.push([id, 'x'], [id, 'y'])
  if (rootX) outputs.push([c.root!, 'x'])
  // keyed Mix and Bend of a chain taken in full: full IK and its bend inside the span
  for (const constraint of ik.filter((_, i) => full.has(project.ik![i])))
    for (const [property, value] of [
      ['ikMix', 1],
      ['ikBend', constraint.bend],
    ] as const)
      if (project.tracks.some((t) => isTrackOf(t, { boneId: ikKeyBoneId(constraint) }, property)))
        outputs.push([ikKeyBoneId(constraint), property, value])

  let tracks = project.tracks
  for (const [boneId, property, fixed] of outputs) {
    // each track is thinned on its own value: a bone whose y moves keeps no rotation keys
    // for it (the redundant_keys check, svg-bones.md, found every frame kept)
    const key = property as 'x' | 'y' | 'rotation'
    const own = (samples.get(boneId) ?? []).map((sample) => ({
      timeMs: sample.timeMs,
      x: 0,
      y: 0,
      rotation: 0,
      [key]: sample[key],
    }))
    const kept =
      fixed === undefined
        ? thinSamples(own, TOLERANCE)
        : [start, end].map((timeMs) => ({ timeMs, x: 0, y: 0, rotation: 0, [key]: fixed }))
    const keyframes: Keyframe[] = kept.map((sample) => ({
      id: newId(),
      time: Math.round(sample.timeMs * 1000) / 1000,
      value: sample[key],
      easing: { kind: 'linear' },
    }))
    const index = tracks.findIndex((track) => isTrackOf(track, { boneId }, property))
    const old =
      index >= 0 ? tracks[index].keyframes.filter((k) => k.time < start || k.time > end) : []
    // a key the motion ends inside of that holds still holds after it
    const held = index >= 0 ? tracks[index].keyframes.filter((k) => k.time <= end).at(-1) : null
    if (held?.easing.kind === 'hold' && keyframes.length) keyframes.at(-1)!.easing = held.easing
    const track = {
      ...(index >= 0 ? tracks[index] : newTrack(newId(), { boneId }, property)),
      keyframes: [...old, ...keyframes].sort((a, b) => a.time - b.time),
    }
    tracks = index >= 0 ? tracks.map((t, j) => (j === index ? track : t)) : [...tracks, track]
  }
  return { ...project, ik, tracks, duration: Math.max(project.duration, end) }
}

/**
 * A motion of the asset's rig written at `atMs` (docs/spec/svg-asset-library.md, 10): bone
 * and IK-target keys as one undo step. Ids are fixed when the command is made, so a redo
 * writes the same keys. It lives here, not with the other bone commands, so the motion
 * library loads with the Bones panel's Motion menu, not at the editor's first open.
 */
export function ApplyMotionCommand(motionId: string, atMs: number, blend?: MotionBlend): Command {
  const prefix = crypto.randomUUID()
  return {
    label: 'Apply motion',
    apply(project) {
      let count = 0
      return applyMotion(project, motionId, atMs, () => `${prefix}-${(count += 1)}`, blend)
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
