// SPDX-License-Identifier: Apache-2.0
// The motion checker's camera and seams (docs/spec/motion/checker.md, Camera, Seams): the
// moves of each scene's camera layers as segments, their kinds, the uniform slow push, and
// what kind of cut each seam between scenes is.
import type { ElementAnimation } from '../types'
import { effectsOf } from '../animation/effects'
import { cornerMove, onScreen, type Film, type FilmScene } from './motion-film'
import { CROSSFADES, MOTION_LIMITS as L } from './motion-limits'

export type CameraKind = 'push' | 'pull' | 'lateral' | 'dive' | 'whip' | 'roll' | 'rack'

/** one move of one camera layer: a run of frames in which it moves */
export interface CameraMove {
  id: string
  /** ms on the scene's clock */
  from: number
  to: number
  /** scale at the end over the start; travel of its centre, px; turn, degrees; blur change, px */
  scale: number
  travel: number
  turn: number
  blur: number
  /** the fastest corner, px a second; how many times its speed rises and falls */
  speed: number
  humps: number
  kind?: CameraKind
}

const centre = (c: number[]) => [(c[0]! + c[4]!) / 2, (c[1]! + c[5]!) / 2]

/** every camera layer's moves in the scene, each with its kind (undefined: too small to count) */
export function cameraMoves(film: Film, scene: FilmScene): CameraMove[] {
  const out: CameraMove[] = []
  // a camera's slow, eased ends count as its move: a hundredth of the still speed
  const step = L.stillSpeed / 100 / film.fps
  const r = Math.max(1, Math.round(0.1 * film.fps))
  const gap = 2
  for (const id of scene.cameras) {
    const track = scene.frames.map((f) => f.own.get(id)?.cam)
    let from = -1
    let quiet = 0
    /** a move from frame `lo` to `hi`, split where its speed falls and rises again */
    const close = (start: number, end: number) => {
      // speeds over a tenth of a second each side (the rounding again)
      const speeds: number[] = []
      for (let i = start; i <= end; i++) {
        const lo = Math.max(start, i - r)
        const hi = Math.min(end, i + r)
        speeds.push(
          hi > lo ? (cornerMove(track[hi]!.corners, track[lo]!.corners) * film.fps) / (hi - lo) : 0,
        )
      }
      const curve = smooth(speeds, r)
      const cuts = [start, ...speedShape(curve).valleys.map((v) => start + v), end]
      for (let k = 1; k < cuts.length; k++) {
        const lo = cuts[k - 1]!
        const hi = cuts[k]!
        if (hi <= lo) continue
        const a = track[lo]!
        const b = track[hi]!
        const [ax, ay] = centre(a.corners)
        const [bx, by] = centre(b.corners)
        const part = curve.slice(lo - start, hi - start + 1)
        const move: CameraMove = {
          id,
          from: scene.frames[lo]!.t,
          to: scene.frames[hi]!.t,
          scale: b.scale / (a.scale || 1),
          travel: Math.hypot(bx! - ax!, by! - ay!),
          turn: b.rotate - a.rotate,
          blur: Math.max(...track.slice(lo, hi + 1).map((c) => c!.blur)) - Math.min(a.blur, b.blur),
          speed: Math.max(0, ...speeds.slice(lo - start, hi - start + 1)),
          humps: speedShape(part).humps,
        }
        const kind = kindOf(move, film.width)
        out.push(kind ? { ...move, kind } : move)
      }
    }
    for (let i = 1; i < track.length; i++) {
      // over a tenth of a second each side: compiled keyframes round their values, so a
      // slow move steps a pixel every few frames
      const a = track[Math.max(0, i - r)]
      const b = track[Math.min(track.length - 1, i + r - 1)]
      const moving =
        !!a &&
        !!b &&
        (cornerMove(a.corners, b.corners) >= step || Math.abs(a.blur - b.blur) >= 0.01)
      if (moving) {
        if (from < 0) from = i - 1
        quiet = 0
      } else if (from >= 0 && ++quiet > gap) {
        close(from, i - quiet)
        from = -1
        quiet = 0
      }
    }
    if (from >= 0) close(from, track.length - 1 - quiet)
  }
  return out
}

/** a centred moving average over `r` samples each side (sampled keyframes jitter frame to frame) */
function smooth(v: readonly number[], r: number): number[] {
  return v.map((_, i) => {
    const part = v.slice(Math.max(0, i - r), i + r + 1)
    return part.reduce((a, b) => a + b, 0) / part.length
  })
}

/**
 * How many times a speed curve rises to a peak and falls again, and the valleys between
 * them (indexes): a peak is at least twice the low before it and the valley at most half
 * the peak, above a floor of 3 % of the top (a whip, a push and a dive in one run of
 * keyframes are three, however different their speeds).
 */
export function speedShape(speeds: readonly number[]): { humps: number; valleys: number[] } {
  const top = Math.max(0, ...speeds)
  const valleys: number[] = []
  if (!top) return { humps: 0, valleys }
  const floor = 0.03 * top
  let humps = 0
  let state: 'start' | 'up' | 'down' = 'start'
  let low = speeds[0] ?? 0
  let lowAt = 0
  let high = 0
  speeds.forEach((v, i) => {
    if (state === 'up') {
      high = Math.max(high, v)
      if (v <= high / 2 && high - v >= floor) {
        state = 'down'
        low = v
        lowAt = i
      }
      return
    }
    if (v < low) {
      low = v
      lowAt = i
    }
    if (v >= 2 * low && v - low >= floor) {
      if (state === 'down') valleys.push(lowAt)
      state = 'up'
      high = v
      humps++
    }
  })
  return { humps, valleys }
}

/** a move's kind; a blur change is a rack only when the layer does not otherwise move */
function kindOf(m: CameraMove, width: number): CameraKind | undefined {
  if (m.speed >= L.camWhip * width && m.to - m.from <= 600) return 'whip'
  if (m.scale >= L.camDive) return 'dive'
  if (m.scale >= 1 + L.camScale) return 'push'
  if (m.scale <= 1 - L.camScale) return 'pull'
  if (m.travel >= L.camTravel * width) return 'lateral'
  if (Math.abs(m.turn) >= L.camTurn) return 'roll'
  if (m.blur >= L.camRack) return 'rack'
  return undefined
}

/** moves of different layers at the same time (each overlapping 80 % of the shorter) are one */
export function distinctMoves(moves: readonly CameraMove[]): CameraMove[][] {
  const groups: CameraMove[][] = []
  for (const m of [...moves].sort((a, b) => a.from - b.from)) {
    const hit = groups.find((g) =>
      g.some((o) => {
        const overlap = Math.min(o.to, m.to) - Math.max(o.from, m.from)
        return overlap >= 0.8 * Math.min(o.to - o.from, m.to - m.from)
      }),
    )
    if (hit) hit.push(m)
    else groups.push([m])
  }
  return groups
}

/** the scene's camera kinds, in order of their first move ('hold' when it never moves) */
export function sceneCamera(moves: readonly CameraMove[]): string[] {
  const kinds = [...moves].sort((a, b) => a.from - b.from).flatMap((m) => (m.kind ? [m.kind] : []))
  return kinds.length ? [...new Set(kinds)] : ['hold']
}

/**
 * The scene's uniform slow push (docs/spec/motion/checker.md, Fails): its camera's only move,
 * a push, pull or lateral glide over most of the scene with one rise and fall of speed and
 * a small scale and travel; undefined when the scene has none.
 */
export function slowPush(film: Film, scene: FilmScene, moves: readonly CameraMove[]) {
  const counted = moves.filter((m) => m.kind)
  const groups = distinctMoves(counted)
  if (groups.length !== 1) return undefined
  // the move of the layer that travels or scales the most stands for the group
  const m = [...groups[0]!].sort(
    (a, b) =>
      Math.abs(Math.log(b.scale)) +
      b.travel / film.width -
      (Math.abs(Math.log(a.scale)) + a.travel / film.width),
  )[0]!
  // its slow eased ends step a pixel now and then: the layer's moves too small to count are its tails
  const tails = moves.filter((o) => o.id === m.id && !o.kind)
  const from = Math.min(m.from, ...tails.map((o) => o.from))
  const to = Math.max(m.to, ...tails.map((o) => o.to))
  const uniform =
    (m.kind === 'push' || m.kind === 'pull' || m.kind === 'lateral') &&
    to - from >= L.pushSpan * scene.length &&
    m.scale <= L.pushScale &&
    m.scale >= 1 / L.pushScale &&
    m.travel <= L.pushTravel * film.width &&
    m.humps <= 1 &&
    !groups[0]!.some((g) => speedChanges(scene, g))
  return uniform
    ? { move: { ...m, from, to }, ids: [...new Set(groups[0]!.map((g) => g.id))] }
    : undefined
}

/** keyframe properties of a camera move */
const MOVE_PROPS = ['x', 'y', 'scale', 'rotate'] as const

/**
 * Whether a camera layer's keyframes in a move change speed or direction: two moving
 * segments whose speeds differ by more than twice, or that move a property the other way
 * (a written keyframe list of up to 12; a longer one is a sampled curve the humps judge).
 */
export function speedChanges(
  scene: FilmScene,
  m: { id: string; from: number; to: number },
): boolean {
  const el = scene.elements.get(m.id)?.el
  for (const { s, at } of scene.runs) {
    if (s.id !== m.id || at + s.duration < m.from || at > m.to) continue
    // the keyframes as written: per-keyframe easings compile into a sampled list
    const written =
      s.effect === 'keyframes' && el ? writtenKeyframes(effectsOf(el)[s.index ?? 0]) : undefined
    const kf = written ?? (s.kf && s.kf.length <= 12 ? s.kf : undefined)
    if (!kf || kf.length < 3) continue
    const value = (f: object, k: (typeof MOVE_PROPS)[number]) =>
      (f as Partial<Record<string, number>>)[k] ?? (k === 'scale' ? 1 : 0)
    const segs: { speed: number; dirs: number[] }[] = []
    for (let i = 1; i < kf.length; i++) {
      const a = kf[i - 1]!
      const b = kf[i]!
      const dt = (b.o - a.o) * s.duration
      if (dt <= 0) continue
      // scale as px at the frame's half width, so scale and travel compare
      const d = MOVE_PROPS.map((k) => (value(b, k) - value(a, k)) * (k === 'scale' ? 960 : 1))
      const size = Math.hypot(...d)
      if (size < 0.5) continue
      segs.push({ speed: size / dt, dirs: d.map(Math.sign) })
    }
    for (let i = 1; i < segs.length; i++) {
      const a = segs[i - 1]!
      const b = segs[i]!
      if (Math.max(a.speed, b.speed) > 2 * Math.min(a.speed, b.speed)) return true
      if (a.dirs.some((v, k) => v && b.dirs[k] && v !== b.dirs[k])) return true
    }
  }
  return false
}

/** a keyframes effect's list as written (`params.kf`), offsets as `o` */
function writtenKeyframes(a: ElementAnimation | undefined) {
  try {
    const list = JSON.parse(String(a?.params?.kf ?? '')) as Record<string, number>[]
    return Array.isArray(list) ? list.map((f) => ({ ...f, o: Number(f.offset) || 0 })) : undefined
  } catch {
    return undefined
  }
}

/**
 * The elements below the camera that act in the scene besides it: a playing clip, a motion
 * path, or a step (not a loop or an exit, nor a move that is the cut's: within the first or
 * last 800 ms and starting or ending with the scene) of an element that is not only text:
 * keyframes that travel 5 % of the frame's diagonal, scale by 10 % or turn 3°, or, for an
 * element that is not a picture or clip, that do more than fade (draw, fill, grow) for at
 * least 600 ms.
 */
export function ownMovers(film: Film, scene: FilmScene): string[] {
  const reach = L.ownMove * Math.hypot(film.width, film.height)
  const out = new Set<string>()
  if (scene.frames.some((f) => f.playing)) out.add('clip')
  // words moving are the words' own arrival, not the shot's action
  const texty = (id: string) => {
    const under = scene.leaves.filter((l) => l.id === id || l.groups.includes(id))
    return under.length > 0 && under.every((l) => l.text)
  }
  // a move in the scene's first or last 800 ms that starts or ends with it is the cut's
  const edge = Math.min(800, 0.3 * scene.length)
  for (const { s, at } of scene.runs) {
    if (
      s.win ||
      s.effect === 'time' ||
      s.kind === 'camera' ||
      s.kind === 'media' ||
      s.kind === 'loop'
    )
      continue
    if (s.kind === 'exit' || scene.cameras.has(s.id) || texty(s.id)) continue
    if (at >= scene.length - edge && at + s.duration >= scene.length - 50) continue
    if (at <= 50 && at + s.duration <= edge) continue
    const last = s.kf?.at(-1)
    if (last?.opacity === 0) continue
    const el = scene.elements.get(s.id)?.el
    const picture = el?.type === 'image' || el?.type === 'media'
    const far =
      s.kind === 'path' ||
      !!s.kf?.some(
        (f) =>
          Math.hypot(f.x ?? 0, f.y ?? 0) >= reach ||
          Math.abs((f.scale ?? 1) - 1) >= L.ownScale ||
          Math.abs(f.rotate ?? 0) >= L.camTurn,
      )
    // a drawing, a chart or a shape acts by drawing, filling or growing, not only by fading
    const draws =
      !picture &&
      s.duration >= L.ownDraw &&
      (!!s.parts?.length ||
        !!s.seg ||
        !!s.pieces?.length ||
        !!s.kf?.some((f) => Object.keys(f).some((k) => k !== 'o' && k !== 'opacity')))
    if (far || draws) out.add(s.id)
  }
  return [...out]
}

/** what kind of cut a seam is: its transition's id, or how the cut itself moves */
export type SeamKind = string

/**
 * The seam into scene `i` (i ≥ 1): its transition, else the move across the cut: a dive
 * (the camera scales by 15 % in the last 300 ms), a whip (something large crossing more than
 * 1.2 frame widths a second), a flood (an element grows to cover the frame), a match cut
 * (anything moving in the last or first 100 ms) or a plain cut.
 */
export function seamKind(film: Film, i: number): SeamKind {
  const into = film.scenes[i]!
  if (into.transition) return into.transition.effect
  const out = film.scenes[i - 1]!
  const window = Math.round(0.3 * film.fps)
  const tail = out.frames.slice(-window)
  const area = film.width * film.height
  if (tail.length >= 2) {
    const a = tail[0]!
    const b = tail.at(-1)!
    for (const id of out.cameras) {
      const ca = a.own.get(id)?.cam
      const cb = b.own.get(id)?.cam
      if (ca && cb && cb.scale / (ca.scale || 1) >= 1.15) return 'dive'
    }
    for (let k = 1; k < tail.length; k++)
      for (let j = 0; j < out.leaves.length; j++) {
        if (tail[k]!.alpha[j]! < 0.1) continue
        const size = boxArea(tail[k]!.corners, j * 8)
        if (size < 0.2 * area) continue
        const speed = cornerMove(tail[k]!.corners, tail[k - 1]!.corners, j * 8) * film.fps
        if (speed >= 1.2 * film.width) return 'whip'
      }
    for (let j = 0; j < out.leaves.length; j++)
      if (
        b.alpha[j]! > 0.5 &&
        boxArea(b.corners, j * 8) >= 0.9 * area &&
        boxArea(a.corners, j * 8) < 0.6 * area
      )
        return 'flood'
  }
  const edge = Math.max(2, Math.round(0.1 * film.fps))
  if (travels(film, out, out.frames.length - edge, out.frames.length)) return 'match-cut'
  if (travels(film, into, 1, edge + 1)) return 'match-cut'
  return 'cut'
}

/** whether something on screen moves (not only fades) between frames `from` and `to` of a scene */
function travels(film: Film, scene: FilmScene, from: number, to: number): boolean {
  const px = L.stillSpeed / film.fps
  for (let k = Math.max(1, from); k < Math.min(to, scene.frames.length); k++) {
    const a = scene.frames[k - 1]!
    const b = scene.frames[k]!
    for (let j = 0; j < scene.leaves.length; j++)
      if (
        b.alpha[j]! > 0.1 &&
        onScreen(b.corners, j * 8, film.width, film.height) &&
        cornerMove(a.corners, b.corners, j * 8) >= px
      )
        return true
  }
  return false
}

/** a box's area on screen (its axis-aligned bounds, clipped to nothing) */
function boxArea(c: ArrayLike<number>, at: number): number {
  const xs = [c[at]!, c[at + 2]!, c[at + 4]!, c[at + 6]!]
  const ys = [c[at + 1]!, c[at + 3]!, c[at + 5]!, c[at + 7]!]
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))
}

const CHANGES = new WeakMap<FilmScene, Map<number, boolean[]>>()

/**
 * Whether each frame of a scene differs from the frame before (frame 0: the cut, true):
 * a transition or a playing clip, or an element on screen whose box, opacity, blur or
 * anything else drawn changes faster than the still limits (times `scale`: the end hold's
 * check counts a slow drift at a tenth).
 */
export function frameChanges(film: Film, scene: FilmScene, scale = 1): boolean[] {
  const cache = CHANGES.get(scene) ?? new Map<number, boolean[]>()
  CHANGES.set(scene, cache)
  const hit = cache.get(scale)
  if (hit) return hit
  const px = (scale * L.stillSpeed) / film.fps
  const fade = (scale * L.stillFade) / film.fps
  const blur = (scale * L.stillBlur) / film.fps
  const out = scene.frames.map((f, k) => {
    if (k === 0 || f.transition || f.playing) return true
    const p = scene.frames[k - 1]!
    for (let j = 0; j < scene.leaves.length; j++) {
      if (f.alpha[j]! < 0.02 && p.alpha[j]! < 0.02) continue
      if (
        !onScreen(f.corners, j * 8, film.width, film.height) &&
        !onScreen(p.corners, j * 8, film.width, film.height)
      )
        continue
      if (
        cornerMove(f.corners, p.corners, j * 8) >= px ||
        Math.abs(f.alpha[j]! - p.alpha[j]!) >= fade ||
        Math.abs(f.blur[j]! - p.blur[j]!) >= blur ||
        f.rest[j] !== p.rest[j]
      )
        return true
    }
    return false
  })
  cache.set(scale, out)
  return out
}

/** whether a seam cross-fades */
export const isCrossfade = (kind: SeamKind) => CROSSFADES.has(kind)
