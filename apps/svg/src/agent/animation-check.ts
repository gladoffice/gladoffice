// SPDX-License-Identifier: Apache-2.0
/**
 * What is likely wrong with an animation, for the agent (docs/spec/svg-bones.md, Checks for
 * agents): a wrap-around spin between two rotation keys, an IK target out of reach, a foot
 * sliding on the ground (standard rigs), keys that change nothing. Warnings only; pure.
 */
import { boneWorldMatrices, ikBoneIds, poseAt, stretchOf, validIk } from '../bones/pose'
import { sampleTrack } from '../engine/sample'
import { footSlides } from '../library/motion'
import type { Matrix } from '../model/geometry'
import type { AnimTrack, Easing, Keyframe, Project } from '../model/types'

export type AnimationCheckCode = 'bone_spin' | 'ik_out_of_reach' | 'foot_slide' | 'redundant_keys'

export interface AnimationCheck {
  code: AnimationCheckCode
  message: string
  bone?: string
  node?: string
  property?: string
  ik?: string
  /** the time span (ms) it covers */
  from?: number
  to?: number
  /** one op for svg_apply that resolves it, as JSON text */
  fix?: string
}

/** At most this many frames are sampled over the duration. */
const MAX_SAMPLES = 600
/** The most checks the outline lists. */
export const CHECKS_LISTED = 20

const r = (value: number) => {
  const rounded = Math.round(value * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

/** Each frame at the document's fps (at most MAX_SAMPLES), plus `extra` times inside it. */
function sampleTimes(project: Project, extra: number[] = []): number[] {
  const duration = Math.max(0, project.duration)
  const fps = project.fps > 0 ? project.fps : 30
  const step = Math.max(1000 / fps, duration / MAX_SAMPLES)
  // by multiplication, never by adding a step: a frame is `i · 1000 / fps` exactly
  const at = (i: number) => (step === 1000 / fps ? (i * 1000) / fps : i * step)
  const times = new Set<number>()
  // exact times, never rounded: a key between a frame and its rounded time is not redundant
  for (let i = 0; at(i) < duration - 1e-6; i += 1) times.add(at(i))
  times.add(duration)
  for (const t of extra) if (t >= 0 && t <= duration) times.add(t)
  return [...times].sort((a, b) => a - b)
}

/** An easing as the key ops write it; undefined for linear (svg_read's keys use it too). */
export function easingOp(easing: Easing): unknown {
  switch (easing.kind) {
    case 'linear':
      return undefined
    case 'hold':
      return 'hold'
    case 'preset':
      return easing.name
    case 'bezier':
      return [r(easing.p1.x), r(easing.p1.y), r(easing.p2.x), r(easing.p2.y)]
  }
}

const sorted = (keys: Keyframe[]) => [...keys].sort((a, b) => a.time - b.time)

/** The id fields a key op names a track by. */
const trackTarget = (track: AnimTrack) =>
  track.boneId === undefined ? { node: track.nodeId } : { bone: track.boneId }

function spins(project: Project): AnimationCheck[] {
  const driven = ikBoneIds(project)
  const out: AnimationCheck[] = []
  for (const track of project.tracks) {
    const bone = track.boneId
    if (bone === undefined || track.property !== 'rotation' || driven.has(bone)) continue
    if (!project.bones?.[bone]) continue
    const keys = sorted(track.keyframes)
    for (let i = 1; i < keys.length; i += 1) {
      const [a, b] = [keys[i - 1], keys[i]]
      if (typeof a.value !== 'number' || typeof b.value !== 'number') continue
      const turn = b.value - a.value
      // a full turn or more is a deliberate spin (a wheel); between half and a full turn
      // is most often a value written the long way round
      if (Math.abs(turn) <= 180 || Math.abs(turn) >= 360) continue
      const shift = 360 * Math.round((a.value - b.value) / 360)
      const short = b.value + shift
      // the keys from there on move by the same whole turns, so the next step stays as it was
      const later = keys.slice(i).flatMap((key) => {
        if (typeof key.value !== 'number') return []
        const easing = easingOp(key.easing)
        return [{ time: key.time, value: r(key.value + shift), ...(easing ? { easing } : {}) }]
      })
      out.push({
        code: 'bone_spin',
        bone,
        from: a.time,
        to: b.time,
        message: `"${bone}" turns ${r(turn)}° from ${r(a.time)} to ${r(b.time)} ms, more than half a turn between two keys: likely a wrap-around (${r(short)}° turns ${r(short - a.value)}°)`,
        fix: JSON.stringify({
          op: 'setKeys',
          bone,
          property: 'rotation',
          keys: later,
        }),
      })
      break
    }
  }
  return out
}

interface Frame {
  time: number
  world: Map<string, Matrix>
  pose: ReturnType<typeof poseAt>
}

function frames(project: Project): Frame[] {
  // the IK targets' key times (where a target is likeliest out of reach); other tracks,
  // however dense, change nothing here
  const targets = new Set(validIk(project).map((constraint) => constraint.targetId))
  const keyTimes = new Set(
    project.tracks
      .filter((track) => track.boneId !== undefined && targets.has(track.boneId))
      .flatMap((track) => track.keyframes.map((key) => key.time)),
  )
  // each frame poses every track, so targets keyed denser than the frames are seen at the
  // frames alone (work stays linear in the keys)
  const extra = keyTimes.size <= MAX_SAMPLES ? [...keyTimes] : []
  return sampleTimes(project, extra).map((time) => {
    const pose = poseAt(project, time)
    return { time, pose, world: boneWorldMatrices(project, pose) }
  })
}

/** Runs of frames where `test` holds, each with the largest value it returned. */
function spans(list: Frame[], test: (frame: Frame) => number | null) {
  const out: { from: number; to: number; worst: number }[] = []
  let open: { from: number; to: number; worst: number } | null = null
  for (const frame of list) {
    const value = test(frame)
    if (value === null) {
      open = null
      continue
    }
    if (!open) out.push((open = { from: frame.time, to: frame.time, worst: value }))
    else {
      open.to = frame.time
      open.worst = Math.max(open.worst, value)
    }
  }
  return out
}

function reach(project: Project, list: Frame[]): AnimationCheck[] {
  const out: AnimationCheck[] = []
  for (const constraint of validIk(project)) {
    if (constraint.boneIds.length !== 2) continue
    const [a, b] = constraint.boneIds
    const length = project.bones![b].length
    for (const span of spans(list, (frame) => {
      const l1 = Math.hypot(frame.pose[b].x * stretchOf(frame.pose[a]), frame.pose[b].y)
      const limb = l1 + Math.abs(length) * stretchOf(frame.pose[b])
      const pivot = frame.world.get(a)!
      const target = frame.world.get(constraint.targetId)!
      const gap = Math.hypot(target.e - pivot.e, target.f - pivot.f) - limb
      // a few px past a straight limb read as straight (the motion library's paws reach 2.4)
      return gap > Math.max(3, 0.02 * limb) ? gap : null
    }))
      out.push({
        code: 'ik_out_of_reach',
        ik: constraint.id,
        bone: constraint.targetId,
        from: span.from,
        to: span.to,
        message: `the IK "${constraint.id}" cannot reach its target "${constraint.targetId}" ${span.from === span.to ? `at ${r(span.from)} ms` : `from ${r(span.from)} to ${r(span.to)} ms`} (up to ${r(span.worst)} px beyond the limb): the limb straightens and points at it; key the target closer`,
      })
  }
  return out
}

function slides(project: Project, list: Frame[]): AnimationCheck[] {
  return footSlides(project, list).map((slide) => ({
    code: 'foot_slide',
    bone: slide.foot,
    from: slide.from,
    to: slide.to,
    message: `"${slide.foot}" slides ${r(slide.distance)} px along the ground from ${r(slide.from)} to ${r(slide.to)} ms while it stands on it: keep its IK target (or the bones above it) still on the ground there`,
  }))
}

/**
 * How far a sampled value may move before a key counts as needed: equal within rounding, so
 * the thinned keys a motion writes (kept for changes of 0.1) are never flagged.
 */
const TOLERANCE = 0.001
/** The most keys redundant_keys drops in a row. */
const RUN = 32

/**
 * Inner keys a track can lose together without any sampled value moving beyond the
 * tolerance. The first and last keys bound the animated span and are kept.
 */
function redundantKeys(track: AnimTrack, times: number[]): Keyframe[] {
  const keys = sorted(track.keyframes)
  if (keys.length < 3 || keys.some((key) => typeof key.value !== 'number')) return []
  const grid = [...new Set([...times, ...keys.map((key) => key.time)])].sort((a, b) => a - b)
  const original = sweep(track, keys, grid)
  // removeKeys names a key by its time, so a key that shares its time is never named
  const counts = new Map<number, number>()
  for (const key of keys) counts.set(key.time, (counts.get(key.time) ?? 0) + 1)
  const dropped: Keyframe[] = []
  // Keys are tried in order and the next key is still kept, so dropping one changes only the
  // span from the last kept key before it to the next key: one segment between those two.
  let previous = keys[0]!
  // the first grid time past `previous`: a cursor that only moves forward (one pass in all)
  let from = 0
  const passTo = (time: number) => {
    while (from < grid.length && grid[from]! <= time) from += 1
  }
  passTo(previous.time)
  let run = 0
  for (let i = 1; i < keys.length - 1; i += 1) {
    const [key, next] = [keys[i]!, keys[i + 1]!]
    // a run of dropped keys is rechecked from its start, so a run is kept short (work stays
    // linear); a key kept at the end of a run is one the agent is simply not told about
    let same = counts.get(key.time) === 1 && run < RUN
    const trial = { ...track, keyframes: [previous, next] }
    for (let g = from; same && g < grid.length && grid[g]! < next.time; g += 1)
      same = Math.abs((sampleTrack(trial, grid[g]!) as number) - original[g]!) <= TOLERANCE
    if (same) {
      dropped.push(key)
      run += 1
    } else {
      ;[previous, run] = [key, 0]
      passTo(key.time)
    }
  }
  return dropped
}

/** sampleTrack at every (sorted) grid time in one pass over the keys. */
function sweep(track: AnimTrack, keys: Keyframe[], grid: number[]): number[] {
  const [first, last] = [keys[0]!, keys.at(-1)!]
  let i = 0
  return grid.map((t) => {
    if (t <= first.time) return first.value as number
    if (t >= last.time) return last.value as number
    while (t > keys[i + 1]!.time) i += 1
    const [left, right] = [keys[i]!, keys[i + 1]!]
    if (t === right.time) return right.value as number
    return sampleTrack({ ...track, keyframes: [left, right] }, t) as number
  })
}

function redundancy(project: Project, list: Frame[]): AnimationCheck[] {
  const times = list.map((frame) => frame.time)
  const out: AnimationCheck[] = []
  for (const track of project.tracks) {
    // a bend holds each key, so interpolating its values says nothing (svg-bones.md, Model)
    if (track.property === 'ikBend') continue
    const extra = redundantKeys(track, times)
    if (extra.length === 0) continue
    const at = extra.map((key) => r(key.time))
    const target = trackTarget(track)
    const name = target.bone ?? target.node
    out.push({
      code: 'redundant_keys',
      ...target,
      property: track.property,
      message: `"${name}" ${track.property} has ${extra.length} key${extra.length === 1 ? '' : 's'} that change${extra.length === 1 ? 's' : ''} nothing (at ${at.join(', ')} ms): a straight line or the neighbouring keys already give ${extra.length === 1 ? 'its value' : 'their values'}`,
      // exact times: removeKeys finds a key by its time as stored
      fix: JSON.stringify({
        op: 'removeKeys',
        ...target,
        property: track.property,
        times: extra.map((key) => key.time),
      }),
    })
  }
  return out
}

/** Every check of the document (svg-bones.md, Checks for agents). */
export function checkAnimation(project: Project): AnimationCheck[] {
  const hasBones = Object.keys(project.bones ?? {}).length > 0
  if (!hasBones && project.tracks.length === 0) return []
  const list = hasBones ? frames(project) : sampleTimes(project).map((time) => ({ time }) as Frame)
  return [
    ...spins(project),
    ...(hasBones ? reach(project, list) : []),
    ...(hasBones ? slides(project, list) : []),
    ...redundancy(project, list),
  ]
}

/** What a check names, so the same issue before and after a batch compares equal. */
const checkKey = (check: AnimationCheck) =>
  [check.code, check.bone, check.node, check.property, check.ik].join('|')

/** The checks `after` has that `before` did not (svg_apply's result). */
export function newChecks(before: Project, after: Project): AnimationCheck[] {
  if (before.tracks === after.tracks && before.bones === after.bones && before.ik === after.ik)
    return []
  const known = new Set(checkAnimation(before).map(checkKey))
  return checkAnimation(after).filter((check) => !known.has(checkKey(check)))
}
