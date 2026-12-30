// SPDX-License-Identifier: Apache-2.0
// A fly-through deck's camera in a Remotion project (docs/spec/video.md, 13, Fly-through): each
// scene's driver at every frame (its stop at rest, `moveT` in the moves it enters and leaves
// with, as the video export plays them), and from it the slide's plane on the shared canvas,
// the flat world's layer under the inverse camera and zoom reveal's shares, each written as
// `interpolate()` calls on the scene's frame. Pure: strings out.
import { moveT } from '../../fly-through/driver'
import type { PlaneShot } from '../../fly-through/kind'
import { revealAt } from '../../fly-through/reveal'
import { slidesOf } from '../../fly-through/slides'
import { planeMatrix, type VideoFlyThrough } from '../video/fly-through-frames'
import type { Mat } from '../video/scene'
import type { PlannedPage } from '../video/plan'
import { frames, seriesExpr } from './motion'

interface Sample {
  m: readonly number[]
  opacity: number
  z: number
}

const IDENTITY: Sample = { m: [1, 0, 0, 1, 0, 0], opacity: 1, z: 0 }

/** a stop out of view at this moment, hidden where it was or will be (`held`) */
const HIDDEN: Sample = { ...IDENTITY, opacity: 0 }

function sampleOf(vs: VideoFlyThrough, plane: PlaneShot | undefined): Sample {
  if (!plane) return HIDDEN
  return {
    m: planeMatrix(plane.transform, vs.track.width, vs.track.height),
    opacity: Math.min(1, Math.max(0, plane.opacity)),
    z: plane.z,
  }
}

const NUMBER = /^-?[\d.]+$/

/** a scene's samples as style expressions on its frame; undefined when it never leaves rest */
function styleOf(samples: Sample[], offset = 0): Record<string, string> | undefined {
  const at = (get: (s: Sample) => number) => seriesExpr(samples.map(get), offset)
  const m = IDENTITY.m.map((_, i) => at((s) => s.m[i]!))
  const opacity = at((s) => s.opacity)
  const z = at((s) => s.z)
  if (m.join() === IDENTITY.m.join() && opacity === '1' && z === '0') return undefined
  const part = (e: string) => (NUMBER.test(e) ? e : `\${${e}}`)
  return {
    transformOrigin: "'0 0'",
    transform: `\`matrix(${m.map(part).join(', ')})\``,
    ...(opacity !== '1' ? { opacity } : {}),
    ...(z !== '0' ? { zIndex: NUMBER.test(z) ? String(Math.round(+z)) : `Math.round(${z})` } : {}),
  }
}

/** frames the move a planned page enters with overlaps the page before (0: none) */
export const moveOverlap = (p: PlannedPage) => (p.move ? frames(p.move.duration) : 0)

/** the driver at one frame of a scene: `u` the share of the move it enters with played */
interface Drive {
  t: number
  u: number
  moving: boolean
}

/** a run of a scene's frames inside one move */
type Run = [from: number, to: number]

/** each scene's driver at every frame, and its runs of frames in a move */
export interface Drives {
  frames: Drive[][]
  runs: Run[][]
}

/**
 * Each planned page's driver over its `lengths[k]` frames: its stop at rest, the move it
 * enters with over its first `overlaps[k]` frames and the one the next page enters with over
 * its last, as `flyThroughDrive` plays them
 */
export function sceneDrives(
  vs: VideoFlyThrough,
  pages: readonly PlannedPage[],
  lengths: readonly number[],
  overlaps: readonly number[],
): Drives {
  const out: Drive[][] = pages.map((p, k) =>
    Array.from({ length: lengths[k]! + 1 }, () => ({ t: p.stop ?? 0, u: 1, moving: false })),
  )
  const runs: Run[][] = pages.map(() => [])
  pages.forEach((p, k) => {
    const move = p.move
    const before = out[k - 1]
    const n = overlaps[k] ?? 0
    if (!move || !before || n < 1) return
    const start = before.length - 1 - n
    for (let f = 0; f <= n; f++) {
      const t = moveT(vs.track, move.from, move.to, (f / n) * move.full)
      if (f < out[k]!.length) out[k]![f] = { t, u: f / n, moving: true }
      if (start + f >= 0) before[start + f] = { t, u: 1, moving: true }
    }
    runs[k]!.push([0, Math.min(n, out[k]!.length - 1)])
    runs[k - 1]!.push([Math.max(0, start), before.length - 1])
  })
  return { frames: out, runs }
}

/**
 * Each scene's style on the shared canvas: its plane at rest (on a 2D canvas, `slides:
 * 'canvas'`; else the full frame) and in its moves the plane of its stop at each frame's driver
 */
export function planeStyles(
  vs: VideoFlyThrough,
  planes: (t: number) => PlaneShot[],
  pages: readonly PlannedPage[],
  drives: Drives,
): (Record<string, string> | undefined)[] {
  const canvas = slidesOf(vs.flyThrough) === 'canvas'
  return pages.map((p, k) => {
    const stop = p.stop
    const at = (t: number) =>
      stop === undefined ? undefined : planes(t).find((s) => s.index === stop)
    // at rest, a stop without a board (a camera stop's overview) fills the frame, as the
    // video export draws it
    const plane = canvas ? at(stop ?? 0) : undefined
    const rest = plane ? sampleOf(vs, plane) : IDENTITY
    const series = drives.frames[k]!.map(() => rest)
    for (const [from, to] of drives.runs[k]!) {
      const run = drives.frames[k]!.slice(from, to + 1).map((d) => sampleOf(vs, at(d.t)))
      // a stop with no board anywhere in the move keeps its rest
      if (run.some((s) => s !== HIDDEN)) run.forEach((s, f) => (series[from + f] = s))
    }
    return styleOf(held(series))
  })
}

/** hidden frames keep the nearest shown frame's place, so the plane never jumps through the frame */
function held(series: Sample[]): Sample[] {
  const shown = series.findIndex((s) => s !== HIDDEN)
  if (shown < 0) return series
  let last = series[shown]!
  return series.map((s) => {
    if (s !== HIDDEN) return (last = s)
    return { ...last, opacity: 0 }
  })
}

const mul = (a: Mat, b: Mat): Mat => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
]

function inverse([a, b, c, d, e, f]: Mat): Mat {
  const det = a * d - b * c || 1e-9
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

/**
 * The flat world's layer of each scene: its stop's still under the camera at each frame,
 * `camera(t)` the world's matrix to the frame, so the still taken at the stop moves as the
 * world does (camera(t) · camera(stop)⁻¹); the arriving still fades in over the move, over the
 * leaving one, as the video export draws the fills
 */
export function worldStyles(
  camera: (t: number) => Mat,
  pages: readonly PlannedPage[],
  drives: Drives,
  /** each scene's first frame on the composition's clock: the styles read its frame */
  starts: readonly number[],
): Record<string, string>[] {
  return pages.map((p, k) => {
    const back = inverse(camera(p.stop ?? 0))
    const style = styleOf(
      drives.frames[k]!.map((d) => ({ m: mul(camera(d.t), back), opacity: d.u, z: 0 })),
      starts[k],
    )
    return style ?? {}
  })
}

/**
 * Zoom reveal (fly-through.md, 11.3): each scene's revealing elements' opacity share at each
 * frame's driver (`revealAt`), by element id, as the video export multiplies their layers
 */
export function revealStyles(
  vs: VideoFlyThrough,
  pages: readonly PlannedPage[],
  drives: Drives,
): Map<string, string>[] {
  return pages.map((p, k) => {
    const out = new Map<string, string>()
    const ids = p.stop === undefined ? undefined : vs.reveal?.[p.stop]
    if (!ids) return out
    const expr = seriesExpr(drives.frames[k]!.map((d) => revealAt(vs.track, d.t, p.stop!)))
    if (expr !== '1') for (const id of ids) out.set(id, expr)
    return out
  })
}
