// SPDX-License-Identifier: Apache-2.0
// Where a document's stage lives, its stops, and the edits every host and op makes to it
// (docs/spec/slides-stage.md, 1 and 6). Pure functions on a draft document: the editor runs
// them inside `editor.mapDocument` (one undo step), the ops inside their batch.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import type { Stage, StageStop, StripItem, StripStage } from '../types-stage'
import { resolveKind } from '../export/html/kind'
import type { StageStopRef } from './track'

/** the page that holds a website's stage; a deck's stage is the document's */
export interface StageTarget {
  /** a website page's id; absent: the deck */
  page?: string
}

const isSite = (doc: ArtboardDocument) => resolveKind(doc) === 'site'

/**
 * a document that holds its own stage (`ArtboardDocument.stage`): a deck, its slides the stops,
 * or a video, its scenes the stops (docs/spec/slides-stage.md, 1 and 2.7)
 */
export function docStaged(doc: ArtboardDocument): boolean {
  const kind = resolveKind(doc)
  return kind === 'deck' || kind === 'video'
}

const targetPage = (doc: ArtboardDocument, target: StageTarget): Page | undefined =>
  target.page === undefined ? undefined : doc.pages.find((p) => p.id === target.page)

/** the stage of a deck or a video, or of a website page; undefined when it has none */
export function stageOf(doc: ArtboardDocument, target: StageTarget = {}): Stage | undefined {
  if (isSite(doc)) return targetPage(doc, target)?.stage
  return docStaged(doc) ? doc.stage : undefined
}

/** the stage of a kind this version does not know (slides-stage.md, 1), where `stageOf` looks */
export function unknownStageOf(
  doc: ArtboardDocument,
  target: StageTarget = {},
): Record<string, unknown> | undefined {
  if (isSite(doc)) return targetPage(doc, target)?.unknownStage
  return resolveKind(doc) === 'deck' ? doc.unknownStage : undefined
}

/** a website page's sections in order from the top: its stops */
export function sectionStops(page: Page): StageStopRef[] {
  return page.elements
    .filter((el) => el.role === 'section' && !el.hidden)
    .sort((a, b) => a.y - b.y)
    .map((el) => ({ id: el.id }))
}

/** the stops of a deck or a video (its slides or scenes that are not hidden) or of a website page (its sections) */
export function stageStops(doc: ArtboardDocument, target: StageTarget = {}): StageStopRef[] {
  if (isSite(doc)) {
    const page = targetPage(doc, target)
    return page ? sectionStops(page) : []
  }
  return doc.pages.filter((p) => !p.hidden).map((p) => ({ id: p.id }))
}

/** set, replace or (with null) remove the stage */
export function setStage(
  doc: ArtboardDocument,
  stage: Stage | null,
  target: StageTarget = {},
): void {
  const holder: { stage?: Stage; unknownStage?: unknown } | undefined = isSite(doc)
    ? targetPage(doc, target)
    : doc
  if (!holder) return
  if (stage) holder.stage = stage
  else {
    delete holder.stage
    // removing is the one edit a stage of an unknown kind takes (slides-stage.md, 1)
    delete holder.unknownStage
  }
}

/** merge `patch` into a stop's entry; a null field is cleared */
export function setStageStop(
  doc: ArtboardDocument,
  stop: string,
  patch: { [K in keyof StageStop]?: StageStop[K] | null },
  target: StageTarget = {},
): void {
  const stage = stageOf(doc, target)
  if (!stage) return
  const entry: Record<string, unknown> = { ...(stage.stops?.[stop] ?? {}) }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) delete entry[key]
    else entry[key] = value
  }
  stage.stops = { ...(stage.stops ?? {}), [stop]: entry as StageStop }
}

const strip = (doc: ArtboardDocument, target: StageTarget): StripStage | undefined => {
  const stage = stageOf(doc, target)
  return stage?.kind === 'strip' ? stage : undefined
}

/** at most this many strip items */
export const MAX_STRIP_ITEMS = 400

/** place a strip item; false when the stage is not a strip or is full */
export function addStripItem(
  doc: ArtboardDocument,
  item: StripItem,
  target: StageTarget = {},
): boolean {
  const stage = strip(doc, target)
  if (!stage || (stage.items?.length ?? 0) >= MAX_STRIP_ITEMS) return false
  stage.items = [...(stage.items ?? []), item]
  return true
}

/** change a strip item's fields (a null field is cleared); false when there is no such item */
export function setStripItem(
  doc: ArtboardDocument,
  id: string,
  patch: { [K in keyof StripItem]?: StripItem[K] | null },
  target: StageTarget = {},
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
  target: StageTarget = {},
): boolean {
  const stage = strip(doc, target)
  const before = stage?.items?.length ?? 0
  if (!stage?.items) return false
  stage.items = stage.items.filter((i) => i.id !== id)
  return stage.items.length < before
}

/**
 * drop entries, strip items and space poses for deleted slides or sections
 * (docs/spec/slides-stage.md, 1 and 9.1)
 */
export function pruneStage(stage: Stage, stops: readonly StageStopRef[]): void {
  const ids = new Set(stops.map((s) => s.id))
  if (stage.stops) {
    for (const id of Object.keys(stage.stops)) if (!ids.has(id)) delete stage.stops[id]
  }
  if (stage.kind === 'strip' && stage.items)
    stage.items = stage.items.filter((i) => ids.has(i.stop))
  if (stage.kind === 'space') {
    for (const object of stage.objects ?? []) {
      if (!object.poses) continue
      for (const id of Object.keys(object.poses)) if (!ids.has(id)) delete object.poses[id]
    }
  }
  if (stage.kind === 'canvas' && stage.boards)
    for (const id of Object.keys(stage.boards)) if (!ids.has(id)) delete stage.boards[id]
  if (stage.kind === 'fixed')
    for (const object of stage.objects ?? []) {
      if (!object.states) continue
      for (const id of Object.keys(object.states)) if (!ids.has(id)) delete object.states[id]
    }
}

/**
 * A stage's own elements: a canvas's decorations (10.1), a fixed camera's scene objects (11.1);
 * with `keep`, the others are dropped from the stage first. None for the other kinds.
 */
export function stageElements(
  stage: Stage | undefined,
  keep?: (el: CanvasElement) => boolean,
): CanvasElement[] {
  const key = stage?.kind === 'canvas' ? 'decorations' : stage?.kind === 'fixed' ? 'objects' : null
  const holder = stage as unknown as Record<string, { element: CanvasElement }[] | undefined>
  const list = key ? holder[key] : undefined
  if (!key || !list) return []
  const kept = keep ? list.filter((d) => keep(d.element)) : list
  if (!kept.length) delete holder[key]
  else if (keep) holder[key] = kept
  return kept.map((d) => d.element)
}

/**
 * A canvas stage's decorations and a fixed camera's scene objects as pages (one per stage that
 * has any), so the exports collect their fonts with the pages' own (docs/spec/slides-stage.md,
 * 10.4 and 11.1)
 */
export function decorationPages(doc: ArtboardDocument): Page[] {
  return [doc, ...doc.pages].flatMap((holder) => {
    const elements = stageElements(holder.stage)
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
