// SPDX-License-Identifier: Apache-2.0
// Sky layers (docs/spec/fly-through.md, 12.1): the road and the 3D object draw their own world, so
// their background layers may only be sky: standing, a gradient or a picture hung in the upper
// half of the frame. Pure and tiny: the kinds, the op, the panel and the templates' check read it.
import type { FlyThroughBackLayer } from '../../types-fly-through'

/** whether a kind takes sky layers only */
export const skyOnly = (kind: string | undefined): boolean => kind === 'road' || kind === 'model'

/** a sky layer: depth 0, no pieces, and colours or a picture whose bottom stays in the upper half */
export function isSkyLayer(layer: FlyThroughBackLayer): boolean {
  if ((layer.depth ?? 0) !== 0 || layer.pieces) return false
  if (layer.colors) return true
  if (!layer.src && !layer.asset) return false
  const repeat = layer.repeat ?? 'x'
  return (
    layer.align === 'top' &&
    (repeat === 'x' || repeat === 'none') &&
    (layer.height ?? 1) - (layer.lift ?? 0) <= 0.5
  )
}

/** the layers a fly-through draws: on a sky-only kind its sky layers, on the others all of them */
export const drawnLayers = (flyThrough: {
  kind: string
  layers?: FlyThroughBackLayer[]
}): FlyThroughBackLayer[] | undefined =>
  skyOnly(flyThrough.kind) ? flyThrough.layers?.filter(isSkyLayer) : flyThrough.layers

/** the indexes of a fly-through's layers it may not have (12.1); none on a kind that takes any */
export const notSkyLayers = (flyThrough: {
  kind: string
  layers?: FlyThroughBackLayer[]
}): number[] =>
  skyOnly(flyThrough.kind)
    ? (flyThrough.layers ?? []).flatMap((layer, i) => (isSkyLayer(layer) ? [] : [i]))
    : []

/** a picture layer as the panel adds it on `kind`: hung from the top over the upper half on a sky-only kind */
export const newPictureLayer = (
  kind: string | undefined,
  layer: FlyThroughBackLayer,
): FlyThroughBackLayer =>
  skyOnly(kind) ? { ...layer, depth: 0, align: 'top', height: 0.5 } : { ...layer, depth: 0.3 }
