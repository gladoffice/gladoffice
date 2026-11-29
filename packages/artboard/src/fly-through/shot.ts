// SPDX-License-Identifier: Apache-2.0
// What a host hands PageRenderer to draw the fly-through behind a page (docs/spec/fly-through.md,
// 2.3). Small and pure: the canvas, the thumbnails and the exports import it on their first
// open; everything that draws loads with `import()` only when a shot is given.
import type { ArtboardDocument, DocKind, Page, Template } from '../types'
import type { FlyThrough } from '../types-fly-through'
import { resolveKind } from '../export/html/kind'
import { flyThroughOf, flyThroughStops } from './edit'
import { sceneFlyThrough, slidesOf } from './slides'
import type { FlyThroughStopRef } from './track'

export interface FlyThroughShot {
  flyThrough: FlyThrough
  /** the host's stops in order (the backdrop makes the track) */
  stops: FlyThroughStopRef[]
  /** the driver */
  t: number
  /** the driver is changing (a video's preview in a move): the hero walks */
  moving?: boolean
  mode: 'edit' | 'show' | 'still'
  /** thumbnails and phones (2.6) */
  light?: boolean
  /** the frame in page px (the design's size); absent: the rendered page's */
  frame?: { width: number; height: number }
  /** the picture at `t`, already made (`flyThroughStill`): shown at once, nothing loads */
  still?: string
  /** a stop's slide as a picture for edit-mode billboards and boards in stills */
  faces?: (index: number) => Promise<string | null>
}

type Faces = NonNullable<FlyThroughShot['faces']>
type FaceCache = { revealStops: FlyThrough['stops']; faces: Faces }
/** One function per pages array, so a re-render does not ask anew. */
const editFaces = new WeakMap<Page[], FaceCache>()
const stillFaces = new WeakMap<Page[], FaceCache>()

/**
 * The shot of a page of `doc` at rest: a deck's slide at its stop (a hidden slide shows the
 * stop before it), a website page at its first section with the viewport as the frame;
 * undefined without a fly-through
 */
export function pageShot(
  doc: ArtboardDocument,
  page: Page,
  mode: FlyThroughShot['mode'],
  light = false,
): FlyThroughShot | undefined {
  const kind = resolveKind(doc)
  const site = kind === 'site'
  const own = flyThroughOf(doc, site ? { page: page.id } : {})
  if (!own) return undefined
  const flyThrough = kind === 'video' ? sceneFlyThrough(own) : own
  const stops = flyThroughStops(doc, site ? { page: page.id } : {})
  if (!stops.length) return undefined
  let t = 0
  if (!site) {
    const ids = new Set(stops.map((s) => s.id))
    const at = doc.pages.findIndex((p) => p.id === page.id)
    if (at < 0) return undefined // a master or layout page has no stop
    t = Math.max(0, doc.pages.slice(0, at + 1).filter((p) => ids.has(p.id)).length - 1)
  }
  const slides = slidesOf(flyThrough)
  const editBoards =
    mode === 'edit' &&
    (slides === 'canvas' ||
      (slides === 'scene' &&
        (flyThrough.kind === 'road' ||
          flyThrough.kind === 'space' ||
          flyThrough.kind === 'canvas')))
  const stillBoards = mode === 'still' && typeof document !== 'undefined'
  return {
    flyThrough,
    stops,
    t,
    mode,
    ...(light ? { light } : {}),
    ...(!site && (editBoards || stillBoards)
      ? { faces: facesOf(doc, stops, flyThrough, stillBoards) }
      : {}),
    ...(site ? { frame: { width: doc.width, height: doc.height } } : {}),
  }
}

/**
 * A template's page at rest, as the template preview draws it: its fly-through's still at the
 * page's stop (a template is a document of its category's kind, `docKindFor`)
 */
export function templateShot(
  template: Template,
  kind: DocKind,
  page: Page,
  light = false,
): FlyThroughShot | undefined {
  return pageShot({ ...template, kind } as unknown as ArtboardDocument, page, 'still', light)
}

function facesOf(
  doc: ArtboardDocument,
  stops: FlyThroughStopRef[],
  flyThrough: FlyThrough,
  atRest: boolean,
): Faces {
  const cache = atRest ? stillFaces : editFaces
  const revealStops = atRest ? flyThrough.stops : undefined
  const cached = cache.get(doc.pages)
  if (cached && cached.revealStops === revealStops) return cached.faces
  const faces: Faces = async (i) => {
    const id = stops[i]?.id
    // At another stop, revealAt is zero for a revealing board.
    const reveal = id !== undefined && revealStops?.[id]?.reveal ? 0 : undefined
    const { slideFace } = await import('./slide-faces')
    return slideFace(doc, id, { reveal })
  }
  cache.set(doc.pages, { revealStops, faces })
  return faces
}
