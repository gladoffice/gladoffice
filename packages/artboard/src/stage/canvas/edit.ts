// SPDX-License-Identifier: Apache-2.0
// The canvas stage's edits (docs/spec/slides-stage.md, 10.7 and 10.8): pure functions on a
// draft document, run by the ops inside their batch and by Stage mode inside
// `editor.mapDocument` (one undo step each).
import type { ArtboardDocument, CanvasElement } from '../../types'
import type { CanvasBoard, CanvasDecoration, CanvasStage } from '../../types-stage'
import { stageOf, type StageTarget } from '../edit'
import { MAX_DECORATIONS } from './sanitize'

/** the target's canvas stage, or undefined */
export const canvasOf = (doc: ArtboardDocument, target: StageTarget = {}) => {
  const stage = stageOf(doc, target)
  return stage?.kind === 'canvas' ? stage : undefined
}

/** place a stop's board (null: back to its default place) */
export function setCanvasBoard(stage: CanvasStage, stop: string, board: CanvasBoard | null): void {
  const boards = { ...(stage.boards ?? {}) }
  if (board) boards[stop] = board
  else delete boards[stop]
  if (Object.keys(boards).length) stage.boards = boards
  else delete stage.boards
}

/** add a decoration; false when the stage is full or the id is taken */
export function addCanvasDecoration(stage: CanvasStage, decoration: CanvasDecoration): boolean {
  const list = stage.decorations ?? []
  if (list.length >= MAX_DECORATIONS) return false
  if (list.some((d) => d.element.id === decoration.element.id)) return false
  stage.decorations = [...list, decoration]
  return true
}

/** merge fields into a decoration's element and set its lift (null: on the plane); false when there is none */
export function setCanvasDecoration(
  stage: CanvasStage,
  id: string,
  patch: { element?: Partial<CanvasElement>; lift?: number | null },
): boolean {
  const d = stage.decorations?.find((x) => x.element.id === id)
  if (!d) return false
  if (patch.element) d.element = { ...d.element, ...patch.element, id } as CanvasElement
  if (patch.lift === null) delete d.lift
  else if (patch.lift !== undefined) d.lift = patch.lift
  return true
}

/** remove a decoration; false when there is none */
export function removeCanvasDecoration(stage: CanvasStage, id: string): boolean {
  const before = stage.decorations?.length ?? 0
  stage.decorations = (stage.decorations ?? []).filter((d) => d.element.id !== id)
  if (!stage.decorations.length) delete stage.decorations
  return (stage.decorations?.length ?? 0) < before
}
