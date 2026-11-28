// SPDX-License-Identifier: Apache-2.0
/**
 * A canvas's background layers (docs/spec/slides-stage.md, 12.2), pure: a layer at depth d
 * pans by d of the camera's pan, turns by d of its turn and scales by its zoom to the power d,
 * all measured from the first stop's camera, about the frame's centre. Depth 1 moves exactly
 * with the plane; the lean is the layers' box's, as the plane's.
 */
import type { CanvasStage } from '../../types-stage'
import { layersPart } from '../layers/hook'
import type { Mat, PlacedLayer } from '../layers/place'
import type { Track } from '../track'
import { cameraAt, type Camera } from './camera'

const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

const RAD = Math.PI / 180
const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180

/** the matrix of a layer of depth `d` under `cam`, `cam0` the first stop's */
export function canvasLayerMatrix(
  cam: Camera,
  cam0: Camera,
  d: number,
  frame: { width: number; height: number },
): Mat {
  const s = (cam.zoom / cam0.zoom) ** d
  const theta = d * turn(cam.rotation, cam0.rotation) * RAD
  const cos = Math.cos(theta) * s
  const sin = Math.sin(theta) * s
  // the pan from the first stop's centre, onto the screen
  const dx = cam0.x - cam.x
  const dy = cam0.y - cam.y
  const r = -cam.rotation * RAD
  const k = d * cam.unit * cam0.zoom * s
  const tx = (dx * Math.cos(r) - dy * Math.sin(r)) * k
  const ty = (dx * Math.sin(r) + dy * Math.cos(r)) * k
  const cx = frame.width / 2
  const cy = frame.height / 2
  return [cos, sin, -sin, cos, cx - (cos * cx - sin * cy) + tx, cy - (sin * cx + cos * cy) + ty]
}

/**
 * The stage's layers laid out over what the track's cameras can show of each; none without
 * the layers' code (a runtime of a stage without layers)
 */
export function canvasLayers(stage: CanvasStage, track: Track): PlacedLayer[] {
  const part = layersPart()
  if (!stage.layers?.length || !part) return []
  const { coverageOf, placeLayers } = part
  const frame = { width: track.width, height: track.height }
  const cam0 = cameraAt(stage, track, 0)
  const cams: Camera[] = []
  for (let t = 0; t <= Math.max(0, track.stops.length - 1) + 1e-9; t += 0.25)
    cams.push(cameraAt(stage, track, t))
  return placeLayers(stage.layers, stage.assets, { ...frame, seed: stage.seed }, (d) =>
    coverageOf(
      cams.map((cam) => canvasLayerMatrix(cam, cam0, d, frame)),
      frame,
      stage.depth ? 0.35 : 0.1,
    ),
  )
}

/** every layer's matrix at t (light: they stand) */
export function canvasLayerMatrices(
  stage: CanvasStage,
  track: Track,
  placed: readonly PlacedLayer[],
  t: number,
  light = false,
): Mat[] {
  if (light) return placed.map(() => IDENTITY)
  const frame = { width: track.width, height: track.height }
  const cam = cameraAt(stage, track, t)
  const cam0 = cameraAt(stage, track, 0)
  return placed.map((p) => canvasLayerMatrix(cam, cam0, p.depth, frame))
}

/** the CSS lean of the layers' box at t (none when flat or in the light mode) */
export function canvasLayerLean(cam: Camera): string {
  if (!cam.perspective || (!cam.tiltX && !cam.tiltY)) return ''
  const r = (v: number) => Math.round(v * 1e4) / 1e4
  return `perspective(${r(cam.perspective)}px) rotateX(${r(cam.tiltX)}deg) rotateY(${r(cam.tiltY)}deg)`
}
