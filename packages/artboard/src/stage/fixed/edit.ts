// SPDX-License-Identifier: Apache-2.0
// The fixed camera's edits (docs/spec/slides-stage.md, 11.7 and 11.8): pure functions on a draft
// document, run by the ops inside their batch and by Stage mode inside `editor.mapDocument`
// (one undo step each).
import type { ArtboardDocument, CanvasElement } from '../../types'
import type { FixedObject, FixedStage, FixedState } from '../../types-stage'
import { stageOf, type StageTarget } from '../edit'
import { MAX_FIXED_OBJECTS } from './sanitize'

/** the target's fixed camera stage, or undefined */
export const fixedOf = (doc: ArtboardDocument, target: StageTarget = {}) => {
  const stage = stageOf(doc, target)
  return stage?.kind === 'fixed' ? stage : undefined
}

/** add a scene object; false when the scene is full or the id is taken */
export function addFixedObject(stage: FixedStage, object: FixedObject): boolean {
  const list = stage.objects ?? []
  if (list.length >= MAX_FIXED_OBJECTS) return false
  if (list.some((o) => o.element.id === object.element.id)) return false
  stage.objects = [...list, object]
  return true
}

const objectOf = (stage: FixedStage, id: string) => stage.objects?.find((o) => o.element.id === id)

/** set an object's state at a stop (null: back to in between); false when there is no object */
export function setFixedState(
  stage: FixedStage,
  id: string,
  stop: string,
  state: FixedState | null,
): boolean {
  const object = objectOf(stage, id)
  if (!object) return false
  const states = { ...object.states }
  if (state) states[stop] = state
  else delete states[stop]
  if (Object.keys(states).length) object.states = states
  else delete object.states
  return true
}

/** merge fields into an object's element; false when there is none */
export function setFixedElement(
  stage: FixedStage,
  id: string,
  patch: Partial<CanvasElement>,
): boolean {
  const object = objectOf(stage, id)
  if (!object) return false
  object.element = { ...object.element, ...patch, id } as CanvasElement
  return true
}

/** remove a scene object; false when there is none */
export function removeFixedObject(stage: FixedStage, id: string): boolean {
  const before = stage.objects?.length ?? 0
  stage.objects = (stage.objects ?? []).filter((o) => o.element.id !== id)
  if (!stage.objects.length) delete stage.objects
  return (stage.objects?.length ?? 0) < before
}
