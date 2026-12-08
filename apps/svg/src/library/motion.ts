// SPDX-License-Identifier: Apache-2.0
// The motion library applied to a rigged asset (docs/spec/svg-asset-library.md, 10): the
// motion's keys are sampled with this character's own bone lengths (forward kinematics),
// feet on the ground stay planted, and the result is written as bone and IK-target tracks.
// Pure: project in, project out; `ApplyMotionCommand` wraps it as one undo step.
import { thinSamples, type BoneSample } from '../bones/bake'
import { boneWorldMatrices, IDENTITY, ikKeyBoneId, poseAt, setupPose, validIk } from '../bones/pose'
import type { Pose } from '../bones/types'
import { flattenPathData } from '../engine/region'
import { isConvertibleToPath, shapeToPathData } from '../engine/to-path'
import { applyMatrix, invertMatrix, matrixForTransform, multiplyMatrices } from '../model/geometry'
import type { Matrix } from '../model/geometry'
import type { AnimatableProperty, Keyframe, NodeId, Project, Vec2 } from '../model/types'
import type { Command } from '../store/commands'
import { isTrackOf, newTrack } from '../store/track-commands'
import { applyClip, clipsFor } from './clips'
import { cycleKeys, motionAt, type CycleKey } from '@gladoffice/artboard/rig'
import { MOTIONS, RIGS, type Motion, type PoseValues, type Rig } from './index'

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
 */
export function applyMotion(
  project: Project,
  motionId: string,
  atMs: number,
  newId: () => string,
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
  for (let t = start; t < end - 1e-6; t += step) times.push(t)
  times.push(end)

  const speed = motion.travel ? travelSpeed(c, keys, motion, names, feet) : 0
  const rootStart =
    c.root && motion.travel ? poseAt(project, start)[c.root].x - c.setup[c.root].x : 0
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
      const result = fixed.map((value, i) => {
        if (value) return value
        let before = i - 1
        while (before >= 0 && !fixed[before]) before -= 1
        let after = i + 1
        while (after < fixed.length && !fixed[after]) after += 1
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
    const extra = allTimes.map((time) =>
      Math.max(0, ...need.map((n, j) => n * (1 - Math.abs(allTimes[j] - time) / width))),
    )
    frames = frames.map((frame, i) =>
      extra[i] > 0 ? frameAt(frame.time, frame.drop + extra[i]) : frame,
    )
    corrections = plant()
  }

  // IK: each chain's target at its forward-kinematics tip (a planted foot's corrected).
  const targetsAt = (i: number) => {
    const frame = frames[i]
    const targets: Pose = {}
    for (const constraint of chains) {
      const tip = tipAt(i, constraint.boneIds[constraint.boneIds.length - 1], corrections)
      const parent = c.bones[constraint.targetId].parentId
      const local = parent
        ? applyMatrix(invertMatrix(frame.world.get(parent)!) ?? IDENTITY, tip)
        : tip
      targets[constraint.targetId] = { ...frame.pose[constraint.targetId], x: local.x, y: local.y }
    }
    return targets
  }

  // A chain plays the motion at full IK; one the motion bends the other way takes its bend.
  const ik = (project.ik ?? []).map((constraint) => {
    if (!chains.includes(constraint)) return constraint
    const { mix: _mix, ...full } = constraint
    if (constraint.boneIds.length < 2) return full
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
    return votes !== 0 ? { ...full, bend } : full
  })
  const solvedProject: Project = { ...project, ik }
  const driven = new Set(chains.flatMap((constraint) => constraint.boneIds))
  const targets = new Set(chains.map((constraint) => constraint.targetId))
  const dropped = carrier && frames.some((frame) => frame.drop > 0) ? [carrier] : []
  const lifted = new Set(
    c.rigBones.filter((id) => names.includes(`${id}.y`) || dropped.includes(id)),
  )
  const shifted = new Set(
    c.rigBones.filter(
      (id) => names.includes(`${id}.x`) || (dropped.includes(id) && Math.abs(down.x) > 1e-9),
    ),
  )
  const turned = c.rigBones.filter((id) => !driven.has(id) && id !== c.root)
  // A ball or wheel on the root turns by the travel over its radius (the pivot-to-tip length).
  const rolling = motion.travel
    ? Object.keys(c.bones).filter(
        (id) =>
          !c.rigBones.includes(id) &&
          c.bones[id].parentId === c.root &&
          c.bones[id].length > 0 &&
          ROLLS.test(id),
      )
    : []

  // Samples per bone; children of a chain keep the world angle forward kinematics gave them.
  const samples = new Map<string, BoneSample[]>()
  const push = (id: string, time: number, x: number, y: number, rotation: number) => {
    const list = samples.get(id) ?? []
    const previous = list.at(-1)?.rotation ?? rotation
    list.push({ timeMs: time, x, y, rotation: nearTurn(rotation, previous) })
    samples.set(id, list)
  }
  frames.forEach((frame, i) => {
    if (i < offset || i >= offset + times.length) return
    const patch = { ...frame.pose, ...targetsAt(i) }
    const solved = boneWorldMatrices(solvedProject, poseAt(solvedProject, null, patch))
    for (const id of turned) {
      const parent = c.bones[id].parentId
      const rotation =
        parent && driven.has(parent)
          ? degreesOf(frame.world.get(id)!) - degreesOf(solved.get(parent)!)
          : patch[id].rotation
      push(id, frame.time, patch[id].x, patch[id].y, nearTurn(rotation, patch[id].rotation))
    }
    for (const id of rolling) {
      const roll = ((speed * (frame.time - start)) / c.bones[id].length) * (180 / Math.PI)
      push(id, frame.time, patch[id].x, patch[id].y, patch[id].rotation + roll)
    }
    for (const id of new Set([
      ...targets,
      ...lifted,
      ...shifted,
      ...(motion.travel && c.root ? [c.root] : []),
    ]))
      if (!turned.includes(id)) push(id, frame.time, patch[id].x, patch[id].y, patch[id].rotation)
  })

  const written: [string, AnimatableProperty, number?][] = []
  for (const id of [...turned, ...rolling]) written.push([id, 'rotation'])
  for (const id of lifted) written.push([id, 'y'])
  for (const id of shifted) written.push([id, 'x'])
  for (const id of targets) written.push([id, 'x'], [id, 'y'])
  if (motion.travel && c.root) written.push([c.root, 'x'])
  // keyed Mix and Bend: full IK and the motion's bend inside the span, other keys stay
  for (const constraint of ik.filter((_, i) => chains.includes(project.ik![i])))
    for (const [property, value] of [
      ['ikMix', 1],
      ['ikBend', constraint.bend],
    ] as const)
      if (project.tracks.some((t) => isTrackOf(t, { boneId: ikKeyBoneId(constraint) }, property)))
        written.push([ikKeyBoneId(constraint), property, value])

  let tracks = project.tracks
  for (const [boneId, property, fixed] of written) {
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
export function ApplyMotionCommand(motionId: string, atMs: number): Command {
  const prefix = crypto.randomUUID()
  return {
    label: 'Apply motion',
    apply(project) {
      let count = 0
      return applyMotion(project, motionId, atMs, () => `${prefix}-${(count += 1)}`)
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}
