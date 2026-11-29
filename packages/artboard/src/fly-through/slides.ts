// SPDX-License-Identifier: Apache-2.0
// Two views of the same fly-through (docs/spec/fly-through.md, 14.1).
import type { CanvasFlyThrough, FlyThrough, FlyThroughKind } from '../types-fly-through'

export type FlyThroughSlides = 'scene' | 'canvas' | 'flat'

export function slidesOf(ft: { kind: string; slides?: string } | undefined): FlyThroughSlides {
  if (ft?.slides === 'flat') return 'flat'
  return ft?.slides === 'canvas' && ft.kind !== 'canvas' ? 'canvas' : 'scene'
}

export const sceneryOnly = (ft: FlyThrough): boolean => slidesOf(ft) !== 'scene'

const canvases = new WeakMap<FlyThrough, CanvasFlyThrough>()
const worldKinds = new WeakMap<CanvasFlyThrough, FlyThroughKind>()

/**
 * The existing canvas or the transparent foreground, with the world's stops.
 * Edits write the original fly-through, including successive ops on the same draft.
 */
export function canvasOf(ft: FlyThrough | undefined): CanvasFlyThrough | undefined {
  if (!ft || ft.kind === 'canvas') return ft
  if (slidesOf(ft) !== 'canvas') return undefined
  let canvas = canvases.get(ft)
  if (!canvas) {
    canvas = {
      kind: 'canvas',
      plane: 'transparent',
      get stops() {
        return ft.stops
      },
      get boards() {
        return ft.boards
      },
      get decorations() {
        return ft.decorations
      },
      get card() {
        return ft.card
      },
      get depth() {
        return ft.depth
      },
      get tiltAtRest() {
        return ft.tiltAtRest
      },
    }
    canvases.set(ft, canvas)
    worldKinds.set(canvas, ft.kind)
  }
  return canvas
}

export const canvasTiming = (ft: FlyThrough): FlyThroughKind | undefined =>
  ft.kind === 'canvas' ? worldKinds.get(ft) : undefined

/** Video compositions use the scene during Alpha. */
export const sceneFlyThrough = (ft: FlyThrough): FlyThrough =>
  sceneryOnly(ft) ? { ...ft, slides: undefined } : ft
