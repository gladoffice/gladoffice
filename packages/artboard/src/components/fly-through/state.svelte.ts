// SPDX-License-Identifier: Apache-2.0
// Fly-through mode's view state (docs/spec/fly-through.md, 4.1 and 4.5): which stop is on show,
// whether Preview transition is playing. Not undoable, never saved. Loaded with Fly-through mode.
import type { ArtboardDocument } from '../../types'
import { resolveKind } from '../../export/html/kind'
import { flyThroughStops, type FlyThroughTarget } from '../../fly-through/edit'
import type { FlyThroughStopRef } from '../../fly-through/track'
import type { FlyThroughKind } from '../../types-fly-through'
import type { SpaceView } from '../../types-fly-through-space'

class FlyThroughView {
  /** a website page's section on show (its stop); null: the page's first */
  section = $state<string | null>(null)
  /** Preview transition is playing over the canvas: Escape (or its end) stops it */
  previewing = $state.raw<AbortController | null>(null)
  /** The layer depth under the slider while it is being edited. */
  layerPreview = $state<{ index: number; depth: number } | null>(null)
  /**
   * a kind chosen in the chooser that sets no fly-through by itself (the 3D object waits for its
   * model): its panel shows until the fly-through exists
   */
  pending = $state<FlyThroughKind | null>(null)
  spaceView = $state<'orbit' | 'stop'>('orbit')
  /** Reads the orbit camera when the panel takes its view. null until the canvas is ready. */
  readOrbitCamera = $state.raw<(() => SpaceView) | null>(null)

  reset() {
    this.section = null
    this.previewing?.abort()
    this.previewing = null
    this.layerPreview = null
    this.pending = null
    this.spaceView = 'orbit'
    this.readOrbitCamera = null
  }
}

export const flyThroughView = new FlyThroughView()

/** where the fly-through of the open document lives: the deck, or the website page on show */
export function flyThroughTarget(doc: ArtboardDocument, pageId: string): FlyThroughTarget {
  return resolveKind(doc) === 'site' ? { page: pageId } : {}
}

/** the stops and the index of the one on show (a hidden slide shows the first stop) */
export function currentStop(
  doc: ArtboardDocument,
  pageId: string,
): { stops: FlyThroughStopRef[]; index: number } {
  const target = flyThroughTarget(doc, pageId)
  const stops = flyThroughStops(doc, target)
  const id = target.page === undefined ? pageId : flyThroughView.section
  return {
    stops,
    index: Math.max(
      0,
      stops.findIndex((s) => s.id === id),
    ),
  }
}

/** the frame a stop fills: a slide, or a website's viewport (its design height) */
export const flyThroughFrame = (doc: ArtboardDocument) => ({ width: doc.width, height: doc.height })
