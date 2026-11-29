// SPDX-License-Identifier: Apache-2.0
// The canvas fly-through's edits (docs/spec/fly-through.md, 10.7 and 10.8): pure functions on a
// draft document, run by the ops inside their batch and by Fly-through mode inside
// `editor.mapDocument` (one undo step each).
import type { ArtboardDocument, CanvasElement } from '../../types'
import type { CanvasBoard, CanvasDecoration, CanvasForegroundFields } from '../../types-fly-through'
import { flyThroughOf, type FlyThroughTarget } from '../edit'
import { resolveKind } from '../../export/html/kind'
import { slidesOf } from '../slides'
import { MAX_DECORATIONS } from './sanitize'

/** The real fly-through whose canvas fields the editor can write. */
export const editableCanvas = (doc: ArtboardDocument, target: FlyThroughTarget = {}) => {
  const flyThrough = flyThroughOf(doc, target)
  if (
    flyThrough?.kind === 'canvas' ||
    (slidesOf(flyThrough) === 'canvas' && resolveKind(doc) !== 'video')
  )
    return flyThrough
}

/** place a stop's board (null: back to its default place) */
export function setCanvasBoard(
  flyThrough: CanvasForegroundFields,
  stop: string,
  board: CanvasBoard | null,
): void {
  const boards = { ...(flyThrough.boards ?? {}) }
  if (board) boards[stop] = board
  else delete boards[stop]
  if (Object.keys(boards).length) flyThrough.boards = boards
  else delete flyThrough.boards
}

/** add a decoration; false when the fly-through is full or the id is taken */
export function addCanvasDecoration(
  flyThrough: CanvasForegroundFields,
  decoration: CanvasDecoration,
): boolean {
  const list = flyThrough.decorations ?? []
  if (list.length >= MAX_DECORATIONS) return false
  if (list.some((d) => d.element.id === decoration.element.id)) return false
  flyThrough.decorations = [...list, decoration]
  return true
}

/** merge fields into a decoration's element and set its lift (null: on the plane); false when there is none */
export function setCanvasDecoration(
  flyThrough: CanvasForegroundFields,
  id: string,
  patch: { element?: Partial<CanvasElement>; lift?: number | null },
): boolean {
  const d = flyThrough.decorations?.find((x) => x.element.id === id)
  if (!d) return false
  if (patch.element) d.element = { ...d.element, ...patch.element, id } as CanvasElement
  if (patch.lift === null) delete d.lift
  else if (patch.lift !== undefined) d.lift = patch.lift
  return true
}

/** remove a decoration; false when there is none */
export function removeCanvasDecoration(flyThrough: CanvasForegroundFields, id: string): boolean {
  const before = flyThrough.decorations?.length ?? 0
  flyThrough.decorations = (flyThrough.decorations ?? []).filter((d) => d.element.id !== id)
  if (!flyThrough.decorations.length) delete flyThrough.decorations
  return (flyThrough.decorations?.length ?? 0) < before
}
