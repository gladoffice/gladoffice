// SPDX-License-Identifier: Apache-2.0
// The 3D object fly-through kind (docs/spec/fly-through.md, 3.2): its layer, its stills (the
// stops' posters) and its planes (the slides cross-fade while the object moves).
import type { ModelFlyThrough } from '../../types-fly-through'
import { span, type PlaneShot, type FlyThroughKindModule } from '../kind'
import { mountModelLayer } from './layer'
import { poseAt, stopPoses } from './motion'
import { poseKey } from './pose'
import type { flyThroughPoster } from './poster'
import { layersPart } from '../layers/hook'
import { drawnLayers } from '../layers/fit'
import type { Track } from '../track'

/** a transparent 1 × 1 PNG */
const BLANK =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

/** the leaving slide fades out over this share of the move, the arriving one fades in over it */
const FADE = 0.4

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

/**
 * How a still draws the object where its stored poster is stale: the editor, Present and the
 * exports register `./poster` (`fly-through/load.ts`). The exported runtime (`js/fly-through-model.js`)
 * does not: the poster drawing reaches the glTF decoders, whose WebAssembly and module
 * addresses a self-contained runtime cannot hold (5), so it shows the stored posters.
 */
let drawPoster: typeof flyThroughPoster | null = null
export const setModelPoster = (draw: typeof flyThroughPoster) => void (drawPoster = draw)

/** the object at t: the stop's poster at rest while it is fresh, else drawn now */
async function objectStill(model: ModelFlyThrough, track: Track, t: number): Promise<string> {
  const i = Math.round(t)
  const stop = track.stops[i]
  const atRest = stop && Math.abs(t - i) < 1e-6
  if (
    atRest &&
    stop.stop.poster &&
    stop.stop.posterOf === poseKey(model, stopPoses(track)[i]!, track)
  )
    return stop.stop.poster
  try {
    if (!drawPoster) throw new Error('no poster drawing here')
    return (await drawPoster(model, poseAt(track, t, { light: true }), track)).poster
  } catch {
    // no WebGL here (the CLI without a browser): the stored poster, stale or not, or nothing
    return stop?.stop.poster ?? BLANK
  }
}

export const kind: FlyThroughKindModule = {
  // a phone shows each section's still, not a live object over the text (2.5, Phones)
  stillsOnPhone: true,
  mount: mountModelLayer,
  async still(flyThrough, track, t) {
    const model = flyThrough as ModelFlyThrough
    // the layers' code is there only for a fly-through with layers (12.3, the hook)
    const part = layersPart()
    // standing layers only (12.1)
    const placed = part ? part.standingLayers({ ...model, layers: drawnLayers(model) }, track) : []
    if (!part || !placed.length) return objectStill(model, track, t)
    return part.withStandingLayers(placed, await objectStill(model, track, t), track)
  },
  planes(track, t): PlaneShot[] {
    // a jump cross-fades the leaving slide into the arriving one (11.1)
    const { a, b, u: p } = span(track, t)
    if (p <= 0) return [{ index: a, transform: 'none', opacity: 1, z: 1 }]
    if (p >= 1) return [{ index: b, transform: 'none', opacity: 1, z: 1 }]
    return [
      { index: a, transform: 'none', opacity: clamp01(1 - p / FADE), z: 1 },
      { index: b, transform: 'none', opacity: clamp01((p - (1 - FADE)) / FADE), z: 2 },
    ]
  },
}
