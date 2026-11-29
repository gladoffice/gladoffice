// SPDX-License-Identifier: Apache-2.0
/**
 * The space's camera at t and the planes the host lays the slides out by (docs/spec/
 * fly-through.md, 9.3). Pure and Node-safe. Each plane carries its own CSS perspective
 * (the camera's focal length at t, which changes with the fov), so the host's box needs none.
 */
import type { SpaceFlyThrough } from '../../types-fly-through'
import type { PlaneShot } from '../kind'
import { span } from '../kind'
import { baseTrack, trackFlyThrough, type Track } from '../track'
import { focalPx, placeMatrix, planeCss, viewMatrix, type Mat4 } from '../view'
import { billboardShot, UNIT_HEIGHT } from '../road/camera'
import { pathLengths, spaceCameraAt, spaceJumpCamera, type SpaceCamera } from './path'
import { OBJECT_SIZE, objectPoseAt } from './motion'
import { resolveSpace, type GlobeAt, type ResolvedStop } from './resolve'

/** a board farther than this (units) has faded out; it fades over the last fifth */
const SHOW_FAR = 40000
/** a board nearer the camera than this (units) does not show (it would cross the eye) */
const NEAR = 50
/** `fade`: the leaving slide fades out over this share of the move, the arriving one in */
const FADE = 0.4

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** CSS px of the frame per world unit */
export const spaceUnitPx = (track: Pick<Track, 'height'>) => track.height / UNIT_HEIGHT

/** the space a track was made for or remembered with */
function spaceOf(track: Track): SpaceFlyThrough | undefined {
  const made = flyThroughs.get(baseTrack(track)) ?? trackFlyThrough(track)
  return made?.kind === 'space' ? made : undefined
}

/**
 * `planes` gets only the track: the layer and the still remember each track's fly-through, and the
 * places of its stops along the way when they are not the eyes' distances (a road's gaps, 9.8)
 */
const flyThroughs = new WeakMap<Track, SpaceFlyThrough>()
const places = new WeakMap<Track, number[]>()
export function rememberSpace(track: Track, flyThrough: SpaceFlyThrough, at?: number[]): void {
  flyThroughs.set(track, flyThrough)
  if (at) places.set(track, at)
}

/** the stops' places along the way: a remembered one, else the summed distance between eyes */
const stopPlaces = (track: Track, stops: readonly ResolvedStop[]): number[] =>
  places.get(baseTrack(track)) ?? pathLengths(stops)

/** the way travelled at t over the stops' places */
function travelAt(at: readonly number[], t: number): number {
  const last = at.length - 1
  if (last < 0) return 0
  const c = Math.min(last, Math.max(0, t))
  const i = Math.floor(c)
  const a = at[i]!
  return a + ((at[Math.min(i + 1, last)]! - a) * (c - i) || 0)
}

export interface SpaceShot {
  stops: ResolvedStop[]
  camera: SpaceCamera
  view: Mat4
  /** the way travelled at t, and each stop's place along it */
  travel: number
  at: number[]
}

/** the first Earth's place at each stop, for city stops (9.5) */
function globeAt(track: Track, flyThrough: SpaceFlyThrough | undefined) {
  const earth = flyThrough?.objects?.find((o) => o.body === 'earth')
  if (!earth) return undefined
  return (i: number): GlobeAt => {
    const pose = objectPoseAt(earth, track, i)
    return { center: pose.at, radius: (OBJECT_SIZE * pose.scale) / 2, quat: pose.quat }
  }
}

/** the resolved stops and the camera at t */
export function spaceShot(track: Track, t: number, flyThrough = spaceOf(track)): SpaceShot {
  const stops = resolveSpace(
    track.stops.map((s) => s.stop),
    globeAt(track, flyThrough),
  )
  const at = stopPlaces(track, stops)
  // a direct jump flies straight between its two stops (11.1)
  const jump = track.jump && stops.length ? span(track, t) : null
  const camera = jump
    ? spaceJumpCamera(stops[jump.a]!, stops[jump.b]!, jump.u)
    : spaceCameraAt(stops, at, t, flyThrough?.follow ?? 0)
  return {
    stops,
    camera,
    view: viewMatrix(camera.eye, camera.target, camera.up, camera.roll),
    travel: jump ? at[jump.a]! + (at[jump.b]! - at[jump.a]!) * jump.u : travelAt(at, t),
    at,
  }
}

const r2 = (v: number) => Math.round(v * 100) / 100 || 0

/** whether the board's face (its +z) looks towards the eye */
function facing(plane: Mat4, eye: readonly number[]): boolean {
  const [x, y, z] = [plane[12]!, plane[13]!, plane[14]!]
  return plane[8]! * (eye[0]! - x) + plane[9]! * (eye[1]! - y) + plane[10]! * (eye[2]! - z) > 0
}

export function spacePlanes(track: Track, t: number, flyThrough = spaceOf(track)): PlaneShot[] {
  if (track.scenery || !track.stops.length) return []
  const { stops, camera, view, travel, at } = spaceShot(track, t, flyThrough)
  const k = spaceUnitPx(track)
  const perspective = `perspective(${r2(focalPx(track.height, camera.fov))}px) `
  const { a, b, u } = span(track, t)
  const show = flyThrough?.show === 'fade' || flyThrough?.show === 'ahead' ? flyThrough.show : 'all'
  const shots: (PlaneShot & { depth: number })[] = []
  stops.forEach((stop, i) => {
    // a camera stop has no board (11.2)
    if (stop.camera) return
    let opacity: number
    if (show === 'fade') {
      if (i !== a && i !== b) return
      opacity =
        u <= 0
          ? i === a
            ? 1
            : 0
          : i === a
            ? clamp01(1 - u / FADE)
            : clamp01((u - (1 - FADE)) / FADE)
    } else if (show === 'ahead') opacity = billboardShot(at, t, i, travel).opacity
    else opacity = 1
    const plane = placeMatrix(stop.board)
    const css = planeCss(view, plane, track, camera.fov, k)
    if (css.depth < NEAR || !facing(plane, camera.eye)) return
    if (show === 'all' && i !== a && i !== b)
      opacity = clamp01((SHOW_FAR - css.depth) / (0.2 * SHOW_FAR))
    if (opacity <= 0) return
    shots.push({
      index: i,
      transform: perspective + (css.transform === 'none' ? 'translateZ(0px)' : css.transform),
      opacity: Math.round(opacity * 1e4) / 1e4,
      z: 0,
      depth: css.depth,
    })
  })
  // nearer in front
  shots.sort((p, q) => q.depth - p.depth)
  return shots.map(({ depth: _, ...shot }, n) => ({ ...shot, z: n + 1 }))
}
