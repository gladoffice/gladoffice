// SPDX-License-Identifier: Apache-2.0
// A space's background layers (docs/spec/fly-through.md, 12.2 and 12.3), pure: they stand
// (12.1: the space engine's kinds take standing layers only), laid out over the frame and drawn
// with the identity at every t, whatever the camera does. The road is drawn through the same
// functions (its track remembers a space).
import type { SpaceFlyThrough } from '../../types-fly-through'
import { layersPart } from '../layers/hook'
import type { Mat, PlacedLayer } from '../layers/place'
import type { Track } from '../track'

const IDENTITY: Mat = [1, 0, 0, 1, 0, 0]

/** every layer's matrix at any t: the layers stand */
export const standingMatrices = (placed: readonly PlacedLayer[]): Mat[] =>
  placed.map(() => IDENTITY)

/**
 * The fly-through's layers laid out over the frame; none without the layers' code (a runtime of
 * a fly-through without layers, 12.3)
 */
export function spaceLayers(flyThrough: SpaceFlyThrough, track: Track): PlacedLayer[] {
  const part = layersPart()
  if (!flyThrough.layers?.length || !part) return []
  return part.standingLayers(flyThrough, { width: track.width, height: track.height })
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
