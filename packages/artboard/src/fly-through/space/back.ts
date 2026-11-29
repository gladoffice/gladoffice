// SPDX-License-Identifier: Apache-2.0
// A space's background layers (docs/spec/fly-through.md, 12.2 and 12.3), pure: laid out over
// what the track's cameras show of each, and their billboards' matrices at t. The road and the
// 3D object are drawn through the same functions (their tracks remember a space).
import type { SpaceFlyThrough } from '../../types-fly-through'
import { billboardMatrix } from '../layers/billboard'
import { layersPart } from '../layers/hook'
import type { Mat, PlacedLayer } from '../layers/place'

const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]
import type { Track } from '../track'
import { spaceShot, spaceUnitPx } from './planes'

/** a matrix that draws nothing (a billboard behind the camera) */
const HIDDEN: Mat = [0, 0, 0, 0, 0, 0]

/** every layer's matrix at t; `still`: the fly-through's camera never moves (a 3D object) */
export function spaceLayerMatrices(
  flyThrough: SpaceFlyThrough,
  track: Track,
  placed: readonly PlacedLayer[],
  t: number,
  { light = false, still = false }: { light?: boolean; still?: boolean } = {},
): Mat[] {
  if (light || still || !track.stops.length) return placed.map(() => IDENTITY)
  const cam = spaceShot(track, t, flyThrough).camera
  const cam0 = spaceShot(track, 0, flyThrough).camera
  const unit = spaceUnitPx(track)
  return placed.map((p) => billboardMatrix(cam, cam0, p.depth, track, unit) ?? HIDDEN)
}

/**
 * The fly-through's layers laid out over every camera of the track; none without the layers' code
 * (a runtime of a fly-through without layers, 12.3)
 */
export function spaceLayers(
  flyThrough: SpaceFlyThrough,
  track: Track,
  still = false,
): PlacedLayer[] {
  const part = layersPart()
  if (!flyThrough.layers?.length || !part) return []
  const { coverageOf, placeLayers } = part
  const frame = { width: track.width, height: track.height }
  const ts: number[] = []
  for (let t = 0; t <= Math.max(0, track.stops.length - 1) + 1e-9; t += 0.25) ts.push(t)
  const cams = still ? [] : ts.map((t) => spaceShot(track, t, flyThrough).camera)
  const cam0 = cams[0]
  const unit = spaceUnitPx(track)
  return placeLayers(
    flyThrough.layers,
    flyThrough.assets,
    { ...frame, seed: flyThrough.seed },
    (d) =>
      coverageOf(
        cam0
          ? cams
              .map((cam) => billboardMatrix(cam, cam0, d, frame, unit))
              .filter((m): m is Mat => m !== null)
          : [IDENTITY],
        frame,
      ),
  )
}

/** a fly-through drawn under layers keeps no sky of its own: the layers are its sky (12.3) */
export const hasBackdrop = (flyThrough: { layers?: { depth?: number }[] }) =>
  !!flyThrough.layers?.some((l) => !l.depth)

/** a still's canvas of `px`: off the page where it can be */
export const stillCanvas = (px: { width: number; height: number }) =>
  typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(px.width, px.height)
    : Object.assign(document.createElement('canvas'), px)

/**
 * `paint` (a light field, which clears the canvas it draws on) over what a still's `ctx` of
 * `px` already shows: under a backdrop on a canvas of its own, laid over it (12.3)
 */
export function paintOverBackdrop<C>(
  ctx: C,
  px: { width: number; height: number },
  backdrop: boolean,
  paint: (ctx: C) => void,
): void {
  if (!backdrop) return paint(ctx)
  const own = stillCanvas(px)
  paint(own.getContext('2d') as C)
  ;(ctx as CanvasRenderingContext2D).drawImage(own, 0, 0)
}
