// SPDX-License-Identifier: Apache-2.0
// What a host hands PageRenderer to draw the fly-through behind a page (docs/spec/fly-through.md,
// 2.3). Small and pure: the canvas, the thumbnails and the exports import it on their first
// open; everything that draws loads with `import()` only when a shot is given.
import type { ArtboardDocument, DocKind, Page, Template } from '../types'
import type { FlyThrough } from '../types-fly-through'
import { resolveKind } from '../export/html/kind'
import { flyThroughOf, flyThroughStops } from './edit'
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
  /** a road (or space) on the canvas: a stop's slide as a picture, for the billboards ahead (setFlyThroughFaces) */
  faces?: (index: number) => Promise<string | null>
}

/** a road deck's slide pictures, one function per pages array, so a re-render does not ask anew */
const roadFaces = new WeakMap<Page[], NonNullable<FlyThroughShot['faces']>>()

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
  const site = resolveKind(doc) === 'site'
  const flyThrough = flyThroughOf(doc, site ? { page: page.id } : {})
  if (!flyThrough) return undefined
  const stops = flyThroughStops(doc, site ? { page: page.id } : {})
  if (!stops.length) return undefined
  let t = 0
  if (!site) {
    const ids = new Set(stops.map((s) => s.id))
    const at = doc.pages.findIndex((p) => p.id === page.id)
    if (at < 0) return undefined // a master or layout page has no stop
    t = Math.max(0, doc.pages.slice(0, at + 1).filter((p) => ids.has(p.id)).length - 1)
  }
  return {
    flyThrough,
    stops,
    t,
    mode,
    ...(light ? { light } : {}),
    ...(mode === 'edit' &&
    !site &&
    (flyThrough.kind === 'road' || flyThrough.kind === 'space' || flyThrough.kind === 'canvas')
      ? { faces: facesOf(doc, stops) }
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
): NonNullable<FlyThroughShot['faces']> {
  let faces = roadFaces.get(doc.pages)
  if (!faces) {
    faces = (i) => import('./slide-faces').then((m) => m.slideFace(doc, stops[i]?.id))
    roadFaces.set(doc.pages, faces)
  }
  return faces
}
