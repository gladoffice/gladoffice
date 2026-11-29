// SPDX-License-Identifier: Apache-2.0
// Where a document's fly-through lives, its stops, and the edits every host and op makes to it
// (docs/spec/fly-through.md, 1 and 6). Pure functions on a draft document: the editor runs
// them inside `editor.mapDocument` (one undo step), the ops inside their batch.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import type { FlyThrough, FlyThroughStop, StripItem, StripFlyThrough } from '../types-fly-through'
import { resolveKind } from '../export/html/kind'
import type { FlyThroughStopRef } from './track'
import { slidesOf, type FlyThroughSlides } from './slides'

/** the page that holds a website's fly-through; a deck's fly-through is the document's */
export interface FlyThroughTarget {
  /** a website page's id; absent: the deck */
  page?: string
}

const isSite = (doc: ArtboardDocument) => resolveKind(doc) === 'site'

/**
 * a document that holds its own fly-through (`ArtboardDocument.fly-through`): a deck, its slides the stops,
 * or a video, its scenes the stops (docs/spec/fly-through.md, 1 and 2.7)
 */
export function docHoldsFlyThrough(doc: ArtboardDocument): boolean {
  const kind = resolveKind(doc)
  return kind === 'deck' || kind === 'video'
}

const targetPage = (doc: ArtboardDocument, target: FlyThroughTarget): Page | undefined =>
  target.page === undefined ? undefined : doc.pages.find((p) => p.id === target.page)

/** the fly-through of a deck or a video, or of a website page; undefined when it has none */
export function flyThroughOf(
  doc: ArtboardDocument,
  target: FlyThroughTarget = {},
): FlyThrough | undefined {
  if (isSite(doc)) return targetPage(doc, target)?.flyThrough
  return docHoldsFlyThrough(doc) ? doc.flyThrough : undefined
}

/** the fly-through of a kind this version does not know (fly-through.md, 1), where `flyThroughOf` looks */
export function unknownFlyThroughOf(
  doc: ArtboardDocument,
  target: FlyThroughTarget = {},
): Record<string, unknown> | undefined {
  if (isSite(doc)) return targetPage(doc, target)?.unknownFlyThrough
  return resolveKind(doc) === 'deck' ? doc.unknownFlyThrough : undefined
}

/** a website page's sections in order from the top: its stops */
export function sectionStops(page: Page): FlyThroughStopRef[] {
  return page.elements
    .filter((el) => el.role === 'section' && !el.hidden)
    .sort((a, b) => a.y - b.y)
    .map((el) => ({ id: el.id }))
}

/** the stops of a deck or a video (its slides or scenes that are not hidden) or of a website page (its sections) */
export function flyThroughStops(
  doc: ArtboardDocument,
  target: FlyThroughTarget = {},
): FlyThroughStopRef[] {
  if (isSite(doc)) {
    const page = targetPage(doc, target)
    return page ? sectionStops(page) : []
  }
  return doc.pages.filter((p) => !p.hidden).map((p) => ({ id: p.id }))
}

/** set, replace or (with null) remove the fly-through */
export function setFlyThrough(
  doc: ArtboardDocument,
  flyThrough: FlyThrough | null,
  target: FlyThroughTarget = {},
): void {
  const holder: { flyThrough?: FlyThrough; unknownFlyThrough?: unknown } | undefined = isSite(doc)
    ? targetPage(doc, target)
    : doc
  if (!holder) return
  if (flyThrough) holder.flyThrough = flyThrough
  else {
    delete holder.flyThrough
    // removing is the one edit a fly-through of an unknown kind takes (fly-through.md, 1)
    delete holder.unknownFlyThrough
  }
}

export function setFlyThroughSlides(
  doc: ArtboardDocument,
  mode: FlyThroughSlides,
  target: FlyThroughTarget = {},
): void {
  const flyThrough = flyThroughOf(doc, target)
  if (!flyThrough) return
  if (mode === 'scene') delete flyThrough.slides
  else flyThrough.slides = mode
}

/** merge `patch` into a stop's entry; a null field is cleared */
export function setFlyThroughStop(
  doc: ArtboardDocument,
  stop: string,
  patch: { [K in keyof FlyThroughStop]?: FlyThroughStop[K] | null },
  target: FlyThroughTarget = {},
): void {
  const flyThrough = flyThroughOf(doc, target)
  if (!flyThrough) return
  const entry: Record<string, unknown> = { ...(flyThrough.stops?.[stop] ?? {}) }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) delete entry[key]
    else entry[key] = value
  }
  flyThrough.stops = { ...(flyThrough.stops ?? {}), [stop]: entry as FlyThroughStop }
}

const strip = (doc: ArtboardDocument, target: FlyThroughTarget): StripFlyThrough | undefined => {
  const flyThrough = flyThroughOf(doc, target)
  return flyThrough?.kind === 'strip' ? flyThrough : undefined
}

/** at most this many strip items */
export const MAX_STRIP_ITEMS = 400

/** place a strip item; false when the fly-through is not a strip or is full */
export function addStripItem(
  doc: ArtboardDocument,
  item: StripItem,
  target: FlyThroughTarget = {},
): boolean {
  const flyThrough = strip(doc, target)
  if (!flyThrough || (flyThrough.items?.length ?? 0) >= MAX_STRIP_ITEMS) return false
  flyThrough.items = [...(flyThrough.items ?? []), item]
  return true
}

/** change a strip item's fields (a null field is cleared); false when there is no such item */
export function setStripItem(
  doc: ArtboardDocument,
  id: string,
  patch: { [K in keyof StripItem]?: StripItem[K] | null },
  target: FlyThroughTarget = {},
): boolean {
  const item = strip(doc, target)?.items?.find((i) => i.id === id)
  if (!item) return false
  const fields = item as unknown as Record<string, unknown>
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'id') continue
    if (value === null || value === undefined) delete fields[key]
    else fields[key] = value
  }
  return true
}

/** remove a strip item; false when there is no such item */
export function removeStripItem(
  doc: ArtboardDocument,
  id: string,
  target: FlyThroughTarget = {},
): boolean {
  const flyThrough = strip(doc, target)
  const before = flyThrough?.items?.length ?? 0
  if (!flyThrough?.items) return false
  flyThrough.items = flyThrough.items.filter((i) => i.id !== id)
  return flyThrough.items.length < before
}

/**
 * drop entries, strip items and space poses for deleted slides or sections
 * (docs/spec/fly-through.md, 1 and 9.1)
 */
export function pruneFlyThrough(flyThrough: FlyThrough, stops: readonly FlyThroughStopRef[]): void {
  const ids = new Set(stops.map((s) => s.id))
  if (flyThrough.stops) {
    for (const id of Object.keys(flyThrough.stops)) if (!ids.has(id)) delete flyThrough.stops[id]
  }
  if (flyThrough.kind === 'strip' && flyThrough.items)
    flyThrough.items = flyThrough.items.filter((i) => ids.has(i.stop))
  if (flyThrough.kind === 'space') {
    for (const object of flyThrough.objects ?? []) {
      if (!object.poses) continue
      for (const id of Object.keys(object.poses)) if (!ids.has(id)) delete object.poses[id]
    }
  }
  if (flyThrough.boards)
    for (const id of Object.keys(flyThrough.boards)) if (!ids.has(id)) delete flyThrough.boards[id]
  if (flyThrough.kind === 'fixed')
    for (const object of flyThrough.objects ?? []) {
      if (!object.states) continue
      for (const id of Object.keys(object.states)) if (!ids.has(id)) delete object.states[id]
    }
}

/**
 * A fly-through's own elements: a canvas's decorations (10.1), a fixed camera's scene objects (13.1);
 * with `keep`, validate dormant decorations too and drop rejected elements.
 */
export function flyThroughElements(
  flyThrough: FlyThrough | undefined,
  keep?: (el: CanvasElement) => boolean,
): CanvasElement[] {
  if (!flyThrough) return []
  if (keep) {
    if (flyThrough.decorations) {
      flyThrough.decorations = flyThrough.decorations.filter(({ element }) => keep(element))
      if (!flyThrough.decorations.length) delete flyThrough.decorations
    }
    if (flyThrough.kind === 'fixed' && flyThrough.objects) {
      flyThrough.objects = flyThrough.objects.filter(({ element }) => keep(element))
      if (!flyThrough.objects.length) delete flyThrough.objects
    }
  }
  const decorations =
    keep || flyThrough.kind === 'canvas' || slidesOf(flyThrough) === 'canvas'
      ? (flyThrough.decorations ?? [])
      : []
  const objects = flyThrough.kind === 'fixed' ? (flyThrough.objects ?? []) : []
  return [...decorations, ...objects].map(({ element }) => element)
}

/**
 * A canvas fly-through's decorations and a fixed camera's scene objects as pages (one per fly-through that
 * has any), so the exports collect their fonts with the pages' own (docs/spec/fly-through.md,
 * 10.4 and 13.1)
 */
export function decorationPages(doc: ArtboardDocument): Page[] {
  return [doc, ...doc.pages].flatMap((holder) => {
    const elements = flyThroughElements(holder.flyThrough)
    if (!elements.length) return []
    return [
      {
        id: 'canvas-decorations',
        background: 'transparent',
        elements,
      } as Page,
    ]
  })
}
