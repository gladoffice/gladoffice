// SPDX-License-Identifier: Apache-2.0
/**
 * The space's camera at t and the planes the host lays the slides out by (docs/spec/
 * slides-stage.md, 9.3). Pure and Node-safe. Each plane carries its own CSS perspective
 * (the camera's focal length at t, which changes with the fov), so the host's box needs none.
 */
import type { SpaceStage } from '../../types-stage'
import type { PlaneShot } from '../kind'
import { between } from '../kind'
import type { Track } from '../track'
import { focalPx, placeMatrix, planeCss, viewMatrix, type Mat4 } from '../view'
import { UNIT_HEIGHT } from '../road/camera'
import { pathLengths, spaceCameraAt, type SpaceCamera } from './path'
import { OBJECT_SIZE, objectPoseAt } from './motion'
import { resolveSpace, type GlobeAt, type ResolvedStop } from './resolve'

/** a board farther than this (units) has faded out; it fades over the last fifth */
export const SHOW_FAR = 40000
/** a board nearer the camera than this (units) does not show (it would cross the eye) */
const NEAR = 50
/** `fade`: the leaving slide fades out over this share of the move, the arriving one in */
const FADE = 0.4

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/** CSS px of the frame per world unit */
export const spaceUnitPx = (track: Pick<Track, 'height'>) => track.height / UNIT_HEIGHT

/** `planes` gets only the track: the layer and the still remember each track's stage */
const stages = new WeakMap<Track, SpaceStage>()
export function rememberSpace(track: Track, stage: SpaceStage): void {
  stages.set(track, stage)
}

export interface SpaceShot {
  stops: ResolvedStop[]
  camera: SpaceCamera
  view: Mat4
}

/** the first Earth's place at each stop, for city stops (9.5) */
function globeAt(track: Track, stage: SpaceStage | undefined) {
  const earth = stage?.objects?.find((o) => o.body === 'earth')
  if (!earth) return undefined
  return (i: number): GlobeAt => {
    const pose = objectPoseAt(earth, track, i)
    return { center: pose.at, radius: (OBJECT_SIZE * pose.scale) / 2, quat: pose.quat }
  }
}

/** the resolved stops and the camera at t */
export function spaceShot(track: Track, t: number, stage = stages.get(track)): SpaceShot {
  const stops = resolveSpace(
    track.stops.map((s) => s.stop),
    globeAt(track, stage),
  )
  const camera = spaceCameraAt(stops, pathLengths(stops), t)
  return { stops, camera, view: viewMatrix(camera.eye, camera.target, camera.up, camera.roll) }
}

const r2 = (v: number) => Math.round(v * 100) / 100 || 0

/** whether the board's face (its +z) looks towards the eye */
function facing(plane: Mat4, eye: readonly number[]): boolean {
  const [x, y, z] = [plane[12]!, plane[13]!, plane[14]!]
  return plane[8]! * (eye[0]! - x) + plane[9]! * (eye[1]! - y) + plane[10]! * (eye[2]! - z) > 0
}

export function spacePlanes(track: Track, t: number, stage = stages.get(track)): PlaneShot[] {
  if (!track.stops.length) return []
  const { stops, camera, view } = spaceShot(track, t, stage)
  const k = spaceUnitPx(track)
  const perspective = `perspective(${r2(focalPx(track.height, camera.fov))}px) `
  const [a, b] = between(track, t)
  const u = a === b ? 0 : clamp01(t - a)
  const show = stage?.show === 'fade' ? 'fade' : 'all'
  const shots: (PlaneShot & { depth: number })[] = []
  stops.forEach((stop, i) => {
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
    } else opacity = 1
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
