// SPDX-License-Identifier: Apache-2.0
// The motion checker's jump check (docs/spec/motion/checker.md, `jump`): an element that
// changes place, size or opacity by a lot within one frame at a seam of its steps, much more
// than in the frames around it, with no cut and no deliberate snap. Measured on the film,
// not on pixels.
import { cornerMove, type Film, type FilmFrame, type FilmScene } from './motion-film'
import { MOTION_LIMITS as L, type MotionFinding } from './motion-limits'

/** effects whose abruptness is the point (a stop-motion, a shake, a blink, a glitch) */
const ABRUPT: ReadonlySet<string> = new Set([
  'stop-motion',
  'jitter',
  'shake',
  'blink',
  'glitch-in',
])

/** a leaf's box on screen (its four corners at `j`): width and height of its bounds */
function extent(c: Float64Array, j: number): [number, number] {
  const xs = [c[j * 8]!, c[j * 8 + 2]!, c[j * 8 + 4]!, c[j * 8 + 6]!]
  const ys = [c[j * 8 + 1]!, c[j * 8 + 3]!, c[j * 8 + 5]!, c[j * 8 + 7]!]
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]
}

/** whether any of a leaf's box is seen in a frame: on screen and not all cut away by its clips */
function seen(f: FilmFrame, j: number, width: number, height: number): boolean {
  const c = f.corners
  const xs = [c[j * 8]!, c[j * 8 + 2]!, c[j * 8 + 4]!, c[j * 8 + 6]!]
  const ys = [c[j * 8 + 1]!, c[j * 8 + 3]!, c[j * 8 + 5]!, c[j * 8 + 7]!]
  const x0 = Math.max(0, f.clip[j * 4]!, Math.min(...xs))
  const y0 = Math.max(0, f.clip[j * 4 + 1]!, Math.min(...ys))
  const x1 = Math.min(width, f.clip[j * 4 + 2]!, Math.max(...xs))
  const y1 = Math.min(height, f.clip[j * 4 + 3]!, Math.max(...ys))
  // a horizontal or vertical line has a box with no height or width
  return x1 >= x0 && y1 >= y0
}

/**
 * Per leaf, per pair of frames (k-1, k): how far past the jump thresholds the change goes
 * (1 = at a threshold), 0 where it is not measured: a transition playing, the element hidden,
 * off screen, cut away by its clips or motion-blurred in either frame, or as large as the
 * frame (scenery wrapping or a layer snapping reads as a cut). A fade from or to under `jumpSeen` opacity is an
 * appearance, and a size from or to under `jumpMinSize` of the diagonal a growth from
 * nothing: neither counts.
 */
function scores(film: Film, scene: FilmScene, j: number): number[] {
  const diagonal = Math.hypot(film.width, film.height)
  const grow = 1 - 1 / L.jumpScale
  const large = (c: Float64Array) => {
    const [w, h] = extent(c, j)
    return w >= film.width || h >= film.height
  }
  const out = [0]
  for (let k = 1; k < scene.frames.length; k++) {
    const a = scene.frames[k - 1]!
    const b = scene.frames[k]!
    const pa = a.alpha[j]!
    const pb = b.alpha[j]!
    if (
      a.transition ||
      b.transition ||
      pa <= 0.05 ||
      pb <= 0.05 ||
      a.blur[j]! >= L.motionBlur ||
      b.blur[j]! >= L.motionBlur ||
      !seen(a, j, film.width, film.height) ||
      !seen(b, j, film.width, film.height) ||
      large(a.corners) ||
      large(b.corners)
    ) {
      out.push(0)
      continue
    }
    const size = (c: Float64Array) =>
      Math.hypot(c[j * 8 + 4]! - c[j * 8]!, c[j * 8 + 5]! - c[j * 8 + 1]!)
    const sa = size(a.corners)
    const sb = size(b.corners)
    // fading in or out while it moves or grows is an entrance or an exit, not a jump
    const sized = Math.min(sa, sb) >= L.jumpMinSize * diagonal && Math.abs(pb - pa) < L.jumpSteady
    out.push(
      Math.max(
        sized ? cornerMove(a.corners, b.corners, j * 8) / diagonal / L.jumpMove : 0,
        sized ? Math.abs(sb - sa) / Math.max(sa, sb) / grow : 0,
        Math.min(pa, pb) >= L.jumpSeen ? Math.abs(pb - pa) / L.jumpFade : 0,
      ),
    )
  }
  return out
}

/** a step that snaps on purpose: a stepped easing or an abrupt effect */
const snaps = (s: FilmScene['runs'][number]['s']) =>
  /^steps\(/.test(s.ease ?? '') || /^steps\(/.test(s.curve ?? '') || ABRUPT.has(s.effect)

type Runs = FilmScene['runs']

/** float noise in a frame's time (1000 / fps) */
const EPS = 1e-6

/**
 * Whether the frame at t (the frame before at `prev`) holds a seam of these steps (a step
 * starting or ending, a loop starting a period, an element's time) and no step snapping on
 * purpose plays there. A change inside one step's run is that step's keyframes as written (a
 * flipbook's frames, a pop): authored, not a jump.
 */
function atSeam(runs: Runs, prev: number, t: number, frame: number): boolean {
  let seam = false
  for (const { s, at } of runs) {
    const loop = s.kind === 'loop'
    const end = loop && !s.reps ? Infinity : at + s.duration * (s.reps ?? 1)
    if (t >= at - frame && t <= end + frame && snaps(s)) return false
    // after the frame before (which already shows a step starting on it), up to this one
    const near = (h: number) => h > prev + EPS && h <= t + EPS
    if (near(at) || near(end)) seam = true
    else if (loop && s.duration > 0 && t > at && t <= end) {
      const into = (t - at) % s.duration
      if (into < t - prev - EPS || into > s.duration - EPS) seam = true
    }
  }
  return seam
}

/** Every jump of a scene: one finding per frame, naming the elements that jump in it. */
export function jumpFindings(film: Film, scene: FilmScene): MotionFinding[] {
  const frame = 1000 / film.fps
  const byFrame = new Map<number, { ids: string[]; score: number }>()
  // each element's steps, read once (not the whole scene's per element that jumps)
  const byId = new Map<string, Runs>()
  for (const r of scene.runs) {
    const list = byId.get(r.s.id)
    if (list) list.push(r)
    else byId.set(r.s.id, [r])
  }
  scene.leaves.forEach((leaf, j) => {
    const sc = scores(film, scene, j)
    let runs: Runs | undefined
    for (let k = 1; k < sc.length; k++) {
      const v = sc[k]!
      const around = Math.max(sc[k - 1] ?? 0, sc[k + 1] ?? 0)
      if (v <= 1 || v <= L.jumpSpike * around) continue
      const t = scene.frames[k]!.t
      runs ??= [...new Set([...leaf.groups, leaf.id])].flatMap((id) => byId.get(id) ?? [])
      if (!atSeam(runs, scene.frames[k - 1]!.t, t, frame)) continue
      const hit = byFrame.get(k) ?? { ids: [], score: 0 }
      hit.ids.push(leaf.id)
      hit.score = Math.max(hit.score, v)
      byFrame.set(k, hit)
    }
  })
  return [...byFrame].map(([k, { ids }]) => {
    const t = scene.frames[k]!.t
    return {
      check: 'jump',
      level: 'warn',
      scene: scene.index,
      at: Math.round(t),
      time: Math.round(scene.start + t),
      ids: ids.slice(0, 8),
      message: `${ids.length === 1 ? `${ids[0]} jumps` : `${ids.length} elements jump`} within one frame in scene ${scene.index} at ${(t / 1000).toFixed(2)} s`,
      fix: 'ease the change over a few frames, or, if the snap is meant, give the step a stepped easing (steps(n)) or cut there',
    }
  })
}
