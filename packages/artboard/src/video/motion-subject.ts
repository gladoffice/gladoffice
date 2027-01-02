// SPDX-License-Identifier: Apache-2.0
// The motion checker's subject, turn and type measures (docs/spec/motion/checker.md, from the
// Remotion study): text stacked as a slide's block, shots with an actor or a turn, and how
// the travel moves are paced (landings against crossings).
import type { TextElement } from '../types'
import { easing } from '../animation/easing'
import { stepFrame } from '../animation/sample'
import type { Step } from '../animation/timeline'
import { frameChanges } from './motion-camera'
import type { Film, FilmScene } from './motion-film'
import { onScreen } from './motion-film'
import { MOTION_LIMITS as L, type MotionFinding } from './motion-limits'

type Box = [number, number, number, number]

/** a leaf's axis-aligned box on screen in frame `k` */
function boxAt(scene: FilmScene, k: number, j: number): Box {
  const c = scene.frames[k]!.corners
  const xs = [c[j * 8]!, c[j * 8 + 2]!, c[j * 8 + 4]!, c[j * 8 + 6]!]
  const ys = [c[j * 8 + 1]!, c[j * 8 + 3]!, c[j * 8 + 5]!, c[j * 8 + 7]!]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** two text boxes (with their sizes on screen) stand as one block: across together, one above the other */
function stacked(a: Box, sa: number, b: Box, sb: number): boolean {
  if (Math.max(sa, sb) < L.stackRatio * Math.min(sa, sb)) return false
  const overlap = Math.min(a[2], b[2]) - Math.max(a[0], b[0])
  const narrower = Math.min(a[2] - a[0], b[2] - b[0])
  const across = overlap >= 0.3 * narrower || Math.abs(a[0] - b[0]) <= 2 * Math.min(sa, sb)
  const [top, bottom] = a[1] <= b[1] ? [a, b] : [b, a]
  const gap = bottom[1] - top[3]
  return across && gap <= 1.5 * Math.max(sa, sb) && gap >= -0.5 * Math.min(sa, sb)
}

/**
 * Where a scene's leaves stand: the camera layers each moves with, and the pictures (leaf
 * indices) that share a group with it other than a camera layer.
 */
function places(scene: FilmScene) {
  const groups = scene.leaves.map((l) => l.groups.filter((g) => !scene.cameras.has(g)))
  const pictures = scene.leaves.flatMap((l, j) => (l.picture ? [j] : []))
  return scene.leaves.map((l, j) => ({
    camera: l.groups.filter((g) => scene.cameras.has(g)).join('/'),
    pictures: l.text ? pictures.filter((p) => groups[p]!.some((g) => groups[j]!.includes(g))) : [],
  }))
}

/** whether a text lies on a picture or within its own size of it; one that fills the frame is the ground */
function lettersOn(text: Box, size: number, picture: Box, film: Film): boolean {
  const [x0, y0, x1, y1] = picture
  if (x0 <= 0 && y0 <= 0 && x1 >= film.width && y1 >= film.height) return false
  return (
    text[0] <= x1 + size && text[2] >= x0 - size && text[1] <= y1 + size && text[3] >= y0 - size
  )
}

/**
 * The share of the film's time, its last scene (the end card) left out, in which two texts of
 * different sizes stand stacked in one block, and when it is first so.
 */
export function textStack(film: Film): {
  share: number
  scene?: number
  at?: number
  ids?: string[]
} {
  let frames = 0
  let hits = 0
  let first: { scene: number; at: number; ids: string[] } | undefined
  for (const scene of film.scenes.slice(0, -1)) {
    const at = places(scene)
    const texts = scene.leaves.flatMap((l, j) => (l.text ? [{ l, j }] : []))
    scene.frames.forEach((f, k) => {
      frames++
      const shown = texts.filter(
        ({ j }) => f.alpha[j]! >= 0.6 && onScreen(f.corners, j * 8, film.width, film.height),
      )
      const sized = shown.flatMap(({ l, j }) => {
        const box = boxAt(scene, k, j)
        const scale = (box[2] - box[0]) / Math.max(1, l.el.width)
        const size = ((l.el as TextElement).fontSize ?? 16) * scale
        const { camera, pictures } = at[j]!
        if (pictures.some((p) => lettersOn(box, size, boxAt(scene, k, p), film))) return []
        return [{ id: l.id, camera, box, size }]
      })
      for (let a = 0; a < sized.length; a++)
        for (let b = a + 1; b < sized.length; b++)
          if (
            sized[a]!.camera === sized[b]!.camera &&
            stacked(sized[a]!.box, sized[a]!.size, sized[b]!.box, sized[b]!.size)
          ) {
            hits++
            first ??= { scene: scene.index, at: f.t, ids: [sized[a]!.id, sized[b]!.id] }
            return
          }
    })
  }
  return { share: frames ? hits / frames : 0, ...(first ?? {}) }
}

/** the steps that play in the shot itself: not a clip's, an element time's or the cut's own move */
function shotSteps(scene: FilmScene) {
  const edge = Math.min(800, 0.3 * scene.length)
  return scene.runs.filter(({ s, at }) => {
    if (s.win || s.effect === 'time' || s.kind === 'media') return false
    if (at >= scene.length - edge && at + s.duration >= scene.length - 50) return false
    if (at <= 50 && at + s.duration <= edge) return false
    return true
  })
}

/** the furthest two keyframes of a step lie apart (px) and turn apart (degrees) */
function reach(s: Step): { travel: number; turn: number } {
  const kf = [...(s.kf ?? []), ...(s.seg?.kf ?? [])]
  let travel = 0
  const turns = kf.map((f) => f.rotate ?? 0)
  for (const a of kf)
    for (const b of kf)
      travel = Math.max(travel, Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.y ?? 0) - (b.y ?? 0)))
  return { travel, turn: turns.length ? Math.max(...turns) - Math.min(...turns) : 0 }
}

/** whether an element, or every drawn element in a group, is text */
const onlyText = (scene: FilmScene, id: string) => {
  const under = scene.leaves.filter((l) => l.id === id || l.groups.includes(id))
  return under.length > 0 && under.every((l) => l.text)
}

/**
 * The actors of a shot (or of `from`-`to` ms of it): elements that are not only text and
 * not camera layers whose keyframes travel 10 % of the diagonal or turn 8°, or motion paths
 * (loops count), with how far they go.
 */
export function actorSteps(film: Film, scene: FilmScene, from = 0, to = Infinity) {
  const diagonal = Math.hypot(film.width, film.height)
  return shotSteps(scene).flatMap(({ s, at }) => {
    if (at > to || at + s.duration < from) return []
    if (s.kind === 'camera' || scene.cameras.has(s.id) || onlyText(scene, s.id)) return []
    const r = reach(s)
    if (s.kind !== 'path' && r.travel < L.actorTravel * diagonal && r.turn < L.actorTurn) return []
    return [{ id: s.id, at, travel: r.travel / diagonal, turn: r.turn, path: s.kind === 'path' }]
  })
}

/** whether a shot has an actor (actorSteps) */
export const hasActor = (film: Film, scene: FilmScene): boolean =>
  actorSteps(film, scene).length > 0

/** whether something in a shot turns 3° or more: any element, the camera, letters */
export function hasTurn(scene: FilmScene): boolean {
  return scene.runs.some(({ s }) => !s.win && s.effect !== 'time' && reach(s).turn >= L.turnMin)
}

/** how a travel move is paced: where its speed peaks in its run, and how far it crosses */
function pace(s: Step, width: number, height: number) {
  const n = 20
  const at = (i: number) => stepFrame(s, (s.duration * i) / n)
  const speeds: number[] = []
  for (let i = 1; i <= n; i++) {
    const a = at(i - 1)
    const b = at(i)
    speeds.push(Math.hypot((b.x ?? 0) - (a.x ?? 0), (b.y ?? 0) - (a.y ?? 0)))
  }
  const top = Math.max(...speeds)
  const peak = (speeds.indexOf(top) + 0.5) / n
  const middle = speeds.slice(2, -2)
  const level = top > 0 && Math.min(...middle) >= 0.5 * top
  const xs = (s.kf ?? []).map((f) => f.x ?? 0)
  const ys = (s.kf ?? []).map((f) => f.y ?? 0)
  const across = Math.max(
    (Math.max(...xs) - Math.min(...xs)) / width,
    (Math.max(...ys) - Math.min(...ys)) / height,
  )
  return { landing: peak <= 0.3 && !level, even: level || (peak > 0.3 && peak < 0.7), across }
}

/** keyframe positions off the straight line from the first to the last by 2 % of the travel */
function curves(s: Step): boolean {
  if (s.kind === 'path') return true
  const kf = s.kf ?? []
  if (kf.length < 3) return false
  const a = kf[0]!
  const b = kf.at(-1)!
  const dx = (b.x ?? 0) - (a.x ?? 0)
  const dy = (b.y ?? 0) - (a.y ?? 0)
  const length = Math.hypot(dx, dy)
  if (!length) return false
  return kf.some(
    (f) =>
      Math.abs(((f.x ?? 0) - (a.x ?? 0)) * dy - ((f.y ?? 0) - (a.y ?? 0)) * dx) / length >
      0.02 * length,
  )
}

/** an easing that goes past its end (springs, overshoot) */
function springs(spec: string | undefined): boolean {
  if (!spec) return false
  const e = easing(spec)
  for (let p = 0.02; p < 1; p += 0.02) if (e(p) > 1.005) return true
  return false
}

/** the film's travel moves (keyframes moving 5 % of the diagonal): landings, crossings and the rest */
export function travelMoves(film: Film) {
  const diagonal = Math.hypot(film.width, film.height)
  let travel = 0
  let landing = 0
  let crossing = 0
  let curved = 0
  let turning = 0
  let spring = 0
  for (const scene of film.scenes)
    for (const { s } of scene.runs) {
      if (s.win || s.effect === 'time' || s.kind === 'media' || !s.kf?.length) continue
      const r = reach(s)
      if (r.turn >= L.turnMin) turning++
      if (r.travel < L.travelMin * diagonal) continue
      travel++
      const p = pace(s, film.width, film.height)
      if (p.landing) landing++
      if (p.even && p.across >= L.crossShare) crossing++
      if (curves(s)) curved++
      if (springs(s.ease) || springs(s.curve)) spring++
    }
  return { travel, landing, crossing, curved, turning, spring }
}

const pct = (v: number) => `${Math.round(v * 100)} %`

/** the longest stretch of the last scene from its last arrival with no change at a tenth of the still speeds, ms */
function endStill(film: Film, arrival: number): { ms: number; at: number } {
  const scene = film.scenes.at(-1)
  if (!scene) return { ms: 0, at: 0 }
  const changes = frameChanges(film, scene, 0.1)
  const frame = 1000 / film.fps
  let best = { ms: 0, at: 0 }
  let from = -1
  const close = (to: number) => {
    if (from < 0) return
    const ms = (to - from) * frame
    if (ms > best.ms) best = { ms, at: scene.frames[from]!.t }
  }
  scene.frames.forEach((f, k) => {
    if (f.t < arrival - 1.5 * frame) return
    if (changes[k] || from < 0) {
      close(k)
      from = k
    }
  })
  close(scene.frames.length)
  return best
}

/** the Remotion study's checks (docs/spec/motion/checker.md): text-stack, no-actor, no-turn, end-still, landing-only */
export function subjectChecks(film: Film, arrival: number) {
  const findings: MotionFinding[] = []
  const stack = textStack(film)
  if (stack.share > L.stackWarn)
    findings.push({
      check: 'text-stack',
      level: stack.share > L.stackFail ? 'fail' : 'warn',
      ...(stack.scene !== undefined
        ? {
            scene: stack.scene,
            at: Math.round(stack.at!),
            time: Math.round(film.scenes.find((s) => s.index === stack.scene)!.start + stack.at!),
          }
        : {}),
      ...(stack.ids ? { ids: stack.ids } : {}),
      message: `texts of different sizes stand stacked as a slide's block for ${pct(stack.share)} of the film before the end card`,
      fix: 'one phrase at one size on screen; supporting facts go into the picture (a label on the subject) or onto the end card',
    })
  const shots = film.scenes.length
  const actors = film.scenes.filter((s) => hasActor(film, s)).length
  const turns = film.scenes.filter(hasTurn).length
  if (shots >= 2 && actors / shots < L.actorShare)
    findings.push({
      check: 'no-actor',
      level: 'warn',
      message: `${actors} of ${shots} shots have an actor (something not text travelling 10 % of the frame or turning 8°)`,
      fix: 'film a subject, not a page: give each shot an object with a verb (fly, tip, fill, pour, stack, spin) and carry it across cuts',
    })
  if (shots >= 2 && turns / shots < L.turnShare)
    findings.push({
      check: 'no-turn',
      level: 'warn',
      message: `${turns} of ${shots} shots have something turning 3° or more`,
      fix: 'let something turn in at least half the shots: a tilted arrival (−8° to 0°), a tip, a spinning prop, a 2-4° camera roll',
    })
  const end = endStill(film, arrival)
  const last = film.scenes.at(-1)
  if (last && end.ms > L.endStill)
    findings.push({
      check: 'end-still',
      level: 'warn',
      scene: last.index,
      at: Math.round(end.at),
      time: Math.round(last.start + end.at),
      message: `the end card stands still for ${(end.ms / 1000).toFixed(2)} s (at most ${L.endStill / 1000} s)`,
      fix: 'keep the end card alive: the subject drifts 1-2 % or turns 1-3°, or the field behind it shifts',
    })
  const moves = travelMoves(film)
  if (moves.travel >= 3 && moves.landing / moves.travel > L.landingShare && !moves.crossing)
    findings.push({
      check: 'landing-only',
      level: 'info',
      message: `${moves.landing} of ${moves.travel} travel moves are ease-out landings and none crosses the frame at an even speed`,
      fix: 'cross, then land: glide or linear for travel across 30 % of the frame or more; settle and reveal for arrivals',
    })
  return {
    findings,
    measures: {
      textStack: Math.round(stack.share * 1000) / 1000,
      actorShots: shots ? Math.round((actors / shots) * 1000) / 1000 : 0,
      turnShots: shots ? Math.round((turns / shots) * 1000) / 1000 : 0,
      endStill: Math.round(end.ms),
      moves,
    },
  }
}
