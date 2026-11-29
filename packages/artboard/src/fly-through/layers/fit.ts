// SPDX-License-Identifier: Apache-2.0
// The layers a kind that draws its own world takes (docs/spec/fly-through.md, 12.1): a road only
// sky layers (standing, a gradient or a picture hung in the upper half of the frame), a 3D object
// and a 3D space only standing ones (any gradient or picture at depth 0, ground included). Pure
// and tiny: the kinds, the op, the panel and the templates' check read it.
import type { FlyThroughBackLayer } from '../../types-fly-through'

/** a standing layer: depth 0, no theme pieces, and colours or a picture */
export const isStandingLayer = (layer: FlyThroughBackLayer): boolean =>
  (layer.depth ?? 0) === 0 && !layer.pieces && !!(layer.colors || layer.src || layer.asset)

/** a sky layer: a standing layer that is colours or a picture whose bottom stays in the upper half */
export function isSkyLayer(layer: FlyThroughBackLayer): boolean {
  if (!isStandingLayer(layer)) return false
  if (layer.colors) return true
  const repeat = layer.repeat ?? 'x'
  return (
    layer.align === 'top' &&
    (repeat === 'x' || repeat === 'none') &&
    (layer.height ?? 1) - (layer.lift ?? 0) <= 0.5
  )
}

/** whether a layer of `kind` fits it: a road takes sky layers, a 3D object or space standing ones, the rest any */
export const layerFits = (kind: string | undefined, layer: FlyThroughBackLayer): boolean =>
  kind === 'road' ? isSkyLayer(layer) : standsOnly(kind) ? isStandingLayer(layer) : true

/** whether `kind` takes only standing layers (the space engine's kinds: a road, a 3D object, a 3D space) */
export const standsOnly = (kind: string | undefined): boolean =>
  kind === 'road' || kind === 'model' || kind === 'space'

type WithLayers = { kind: string; layers?: FlyThroughBackLayer[] }

/** the layers a fly-through draws: those that fit its kind */
export const drawnLayers = (flyThrough: WithLayers): FlyThroughBackLayer[] | undefined =>
  standsOnly(flyThrough.kind)
    ? flyThrough.layers?.filter((layer) => layerFits(flyThrough.kind, layer))
    : flyThrough.layers

/** the indexes of a fly-through's layers that do not fit its kind */
export const misfitLayers = (flyThrough: WithLayers): number[] =>
  (flyThrough.layers ?? []).flatMap((layer, i) => (layerFits(flyThrough.kind, layer) ? [] : [i]))

/** a picture layer as the panel adds it on `kind`: standing there, hung over the upper half on a road */
export function newPictureLayer(
  kind: string | undefined,
  layer: FlyThroughBackLayer,
): FlyThroughBackLayer {
  if (kind === 'road') return { ...layer, depth: 0, align: 'top', height: 0.5 }
  if (standsOnly(kind)) return { ...layer, depth: 0 }
  return { ...layer, depth: 0.3 }
}
