// SPDX-License-Identifier: Apache-2.0
// The motion checker's step checks (docs/spec/motion/checker.md, Warnings): what the compiled
// steps show without sampling: entrance variety, one easing everywhere, exits as long as
// entrances, overshoot on text and opacity, loops on text, and cuts and hits off the beat.
import type { ArtboardDocument } from '../types'
import { easing } from '../animation/easing'
import type { Step } from '../animation/timeline'
import { beatGrid, msToBeats, beatsToMs, type Tempo } from './beats'
import type { Film, FilmScene } from './motion-film'
import { MOTION_LIMITS as L, type MotionFinding } from './motion-limits'

const s1 = (ms: number) => `${(ms / 1000).toFixed(2)} s`

/** the steps that move an element in the scene's sequence (not the camera, loops, clips or times) */
const played = (scene: FilmScene) =>
  scene.runs.filter(
    (r) =>
      !r.s.win &&
      r.s.effect !== 'time' &&
      r.s.kind !== 'camera' &&
      r.s.kind !== 'media' &&
      r.s.kind !== 'loop' &&
      !scene.cameras.has(r.s.id) &&
      !r.s.member &&
      !r.s.more &&
      !r.s.chartPart,
  )

const opacityAt = (s: Step, end: boolean) => {
  const f = end ? s.kf?.at(-1) : s.kf?.[0]
  return f?.opacity ?? 1
}

/** brings its element in: an entrance, or keyframes that start transparent and end shown */
export const entering = (s: Step) =>
  s.kind === 'entrance' || (s.kind !== 'exit' && opacityAt(s, false) === 0 && opacityAt(s, true) > 0)

/** takes its element out: an exit, or keyframes that end transparent */
export const leaving = (s: Step) =>
  s.kind === 'exit' || (s.kind !== 'entrance' && opacityAt(s, false) > 0 && opacityAt(s, true) === 0)

/** the properties a step's keyframes move */
const movedProps = (s: Step) => {
  const props = new Set<string>()
  const kf = s.kf ?? []
  for (const f of kf)
    for (const k of Object.keys(f)) if (k !== 'o' && JSON.stringify(f[k as never]) !== JSON.stringify(kf[0]?.[k as never])) props.add(k)
  return [...props].sort()
}

/** an easing that goes past its end or below its start (overshoot, springs) */
export function overshoots(spec: string | undefined): boolean {
  if (!spec) return false
  const ease = easing(spec)
  for (let p = 0; p <= 1.0001; p += 0.02) {
    const v = ease(Math.min(1, p))
    if (v > 1.005 || v < -0.005) return true
  }
  return false
}

/** keyframes whose scale or position passes its resting value and comes back */
function passesRest(s: Step): boolean {
  const kf = s.kf ?? []
  if (kf.length < 3) return false
  for (const [prop, tol] of [
    ['scale', 0.01],
    ['x', 2],
    ['y', 2],
  ] as const) {
    const values = kf.map((f) => f[prop] ?? (prop === 'scale' ? 1 : 0))
    const end = values.at(-1)!
    const side = Math.sign(values[0]! - end)
    if (!side) continue
    if (values.slice(1, -1).some((v) => Math.sign(v - end) === -side && Math.abs(v - end) > tol))
      return true
  }
  return false
}

/** whether an element, or every drawn element in a group, is text */
function isText(scene: FilmScene, id: string): boolean {
  const leaves = scene.leaves.filter((l) => l.id === id || l.groups.includes(id))
  return leaves.length > 0 && leaves.every((l) => l.text)
}

const holdsText = (scene: FilmScene, id: string) =>
  scene.leaves.some((l) => (l.id === id || l.groups.includes(id)) && l.text)

/** entrance variety, easing monotony, exit lengths, overshoot and loops on text */
export function stepFindings(film: Film): MotionFinding[] {
  const out: MotionFinding[] = []
  const entrances = new Map<string, { scene: number; id: string }[]>()
  const pairs = new Map<string, number>()
  let steps = 0
  for (const scene of film.scenes) {
    const runs = played(scene)
    const byElement = new Map<string, Step[]>()
    for (const { s, at } of runs) {
      byElement.set(s.id, [...(byElement.get(s.id) ?? []), s])
      steps++
      const pair = `${s.ease ?? 'own'}|${s.duration}`
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1)
      if (entering(s) && isText(scene, s.id)) {
        const key = s.effect === 'keyframes' ? `keyframes (${movedProps(s).join(', ')})` : s.effect
        entrances.set(key, [...(entrances.get(key) ?? []), { scene: scene.index, id: s.id }])
      }
      const text = isText(scene, s.id)
      const onlyOpacity = movedProps(s).every((p) => p === 'opacity')
      if ((text || onlyOpacity) && (overshoots(s.ease) || overshoots(s.curve) || (text && passesRest(s))))
        out.push({
          check: 'overshoot',
          level: 'warn',
          scene: scene.index,
          at: Math.round(at),
          time: Math.round(scene.start + at),
          ids: [s.id],
          message: `${s.effect} on ${text ? 'text' : 'opacity'} ${s.id} overshoots (spring or overshoot easing)`,
          fix: 'land text and fades with reveal or glide; keep overshoot for small objects',
        })
    }
    for (const [id, list] of byElement) {
      const enter = list.find(entering)
      const exit = list.find(leaving)
      if (enter && exit && exit !== enter && exit.duration >= enter.duration)
        out.push({
          check: 'exit-length',
          level: 'warn',
          scene: scene.index,
          ids: [id],
          message: `${id} leaves in ${exit.duration} ms but entered in ${enter.duration} ms`,
          fix: `make the exit 40-50 % shorter than the entrance (about ${Math.round(enter.duration * 0.55)} ms) with leave`,
        })
    }
    for (const { s, at } of scene.runs)
      if (s.kind === 'loop' && holdsText(scene, s.id))
        out.push({
          check: 'text-loop',
          level: 'warn',
          scene: scene.index,
          at: Math.round(at),
          time: Math.round(scene.start + at),
          ids: [s.id],
          message: `${s.effect} loops on text ${s.id}: a landed title stays still`,
          fix: 'remove the loop from the text; keep one in-world action moving instead',
        })
  }
  const texts = [...entrances.values()].reduce((n, l) => n + l.length, 0)
  const [top, list] = [...entrances].sort((a, b) => b[1].length - a[1].length)[0] ?? []
  if (texts >= 4 && list && list.length / texts > L.entranceShare)
    out.push({
      check: 'entrance-variety',
      level: 'warn',
      ids: list.slice(0, 8).map((e) => e.id),
      message: `${list.length} of ${texts} text entrances are ${top}`,
      fix: 'vary the reveal through the film: mask rise by line, per-word blur, per-letter for names, word swap, track-in',
    })
  const [pair, count] = [...pairs].sort((a, b) => b[1] - a[1])[0] ?? []
  if (steps >= 6 && count && count / steps > L.easingShare)
    out.push({
      check: 'easing-monotony',
      level: 'warn',
      message: `${count} of ${steps} steps share one easing and duration (${pair!.replace('|', ', ')} ms)`,
      fix: 'ease by role (reveal for arrivals, glide for travel, leave for exits) and vary durations by size',
    })
  return out
}

/**
 * Cuts and hits off the music's beat grid (docs/spec/motion/checker.md, Beat): each seam
 * (a transition counts on the beat at its start, middle or end), each step with a sound and
 * each sound effect clip, further than one frame from a beat.
 */
export function beatFindings(
  film: Film,
  doc: Pick<ArtboardDocument, 'audio'>,
  lookup?: (piece: string) => Tempo | null | undefined,
): MotionFinding[] {
  const grid = beatGrid(doc, lookup)
  if (!grid) return []
  const off = (ms: number) => Math.abs(ms - beatsToMs(grid, Math.round(msToBeats(grid, ms))))
  const out: MotionFinding[] = []
  for (const scene of film.scenes.slice(1)) {
    const tr = scene.transition
    const points = tr ? [0, tr.duration / 2, tr.duration] : [0]
    const miss = Math.min(...points.map((p) => off(scene.start + p)))
    if (miss > L.beatTolerance)
      out.push({
        check: 'off-beat',
        level: 'warn',
        scene: scene.index,
        at: 0,
        time: Math.round(scene.start),
        message: `the cut into scene ${scene.index} at ${s1(scene.start)} is ${Math.round(miss)} ms off the beat (${grid.bpm} bpm)`,
        fix: `move the cut onto a beat: scene lengths in whole beats of ${Math.round(grid.beat)} ms`,
      })
  }
  const hits: { time: number; scene?: number; id?: string }[] = []
  for (const scene of film.scenes)
    for (const { s, at } of scene.runs)
      if (s.sound) hits.push({ time: scene.start + at, scene: scene.index, id: s.id })
  for (const clip of doc.audio ?? []) if (clip.track === 'sfx') hits.push({ time: clip.start, id: clip.id })
  const late = hits.filter((h) => off(h.time) > L.beatTolerance)
  if (late.length)
    out.push({
      check: 'off-beat',
      level: 'warn',
      ...(late[0]!.scene !== undefined ? { scene: late[0]!.scene } : {}),
      time: Math.round(late[0]!.time),
      ids: late.flatMap((h) => (h.id ? [h.id] : [])).slice(0, 8),
      message: `${late.length} of ${hits.length} hits are more than a frame off the beat (first at ${s1(late[0]!.time)})`,
      fix: 'start each hit on a beat; moves that land on a hit start 40-190 ms before it',
    })
  return out
}
