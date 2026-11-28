// SPDX-License-Identifier: Apache-2.0
// A space's background layers (docs/spec/slides-stage.md, 11.2 and 11.3), pure: laid out over
// what the track's cameras show of each, and their billboards' matrices at t. The road and the
// 3D object are drawn through the same functions (their tracks remember a space).
import type { SpaceStage } from '../../types-stage'
import { billboardMatrix } from '../layers/billboard'
import { coverageOf, IDENTITY, placeLayers, type Mat, type PlacedLayer } from '../layers/place'
import type { Track } from '../track'
import { spaceShot, spaceUnitPx } from './planes'

/** a matrix that draws nothing (a billboard behind the camera) */
const HIDDEN: Mat = [0, 0, 0, 0, 0, 0]

/** every layer's matrix at t; `still`: the stage's camera never moves (a 3D object) */
export function spaceLayerMatrices(
  stage: SpaceStage,
  track: Track,
  placed: readonly PlacedLayer[],
  t: number,
  { light = false, still = false }: { light?: boolean; still?: boolean } = {},
): Mat[] {
  if (light || still || !track.stops.length) return placed.map(() => IDENTITY)
  const cam = spaceShot(track, t, stage).camera
  const cam0 = spaceShot(track, 0, stage).camera
  const unit = spaceUnitPx(track)
  return placed.map((p) => billboardMatrix(cam, cam0, p.depth, track, unit) ?? HIDDEN)
}

/** the stage's layers laid out over every camera of the track */
export function spaceLayers(stage: SpaceStage, track: Track, still = false): PlacedLayer[] {
  if (!stage.layers?.length) return []
  const frame = { width: track.width, height: track.height }
  const ts: number[] = []
  for (let t = 0; t <= Math.max(0, track.stops.length - 1) + 1e-9; t += 0.25) ts.push(t)
  const cams = still ? [] : ts.map((t) => spaceShot(track, t, stage).camera)
  const cam0 = cams[0]
  const unit = spaceUnitPx(track)
  return placeLayers(stage.layers, stage.assets, { ...frame, seed: stage.seed }, (d) =>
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

/** a stage drawn under layers keeps no sky of its own: the layers are its sky (11.3) */
export const hasBackdrop = (stage: { layers?: { depth?: number }[] }) =>
  !!stage.layers?.some((l) => !l.depth)
