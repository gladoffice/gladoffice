// SPDX-License-Identifier: Apache-2.0
// The fixed camera's edits (docs/spec/fly-through.md, 13.7 and 13.8): pure functions on a draft
// document, run by the ops inside their batch and by Fly-through mode inside `editor.mapDocument`
// (one undo step each).
import type { ArtboardDocument, CanvasElement } from '../../types'
import type { FixedObject, FixedFlyThrough, FixedState } from '../../types-fly-through'
import { flyThroughOf, type FlyThroughTarget } from '../edit'
import { MAX_FIXED_OBJECTS } from './sanitize'

/** the target's fixed camera fly-through, or undefined */
export const fixedOf = (doc: ArtboardDocument, target: FlyThroughTarget = {}) => {
  const flyThrough = flyThroughOf(doc, target)
  return flyThrough?.kind === 'fixed' ? flyThrough : undefined
}

/** add a scene object; false when the scene is full or the id is taken */
export function addFixedObject(flyThrough: FixedFlyThrough, object: FixedObject): boolean {
  const list = flyThrough.objects ?? []
  if (list.length >= MAX_FIXED_OBJECTS) return false
  if (list.some((o) => o.element.id === object.element.id)) return false
  flyThrough.objects = [...list, object]
  return true
}

const objectOf = (flyThrough: FixedFlyThrough, id: string) =>
  flyThrough.objects?.find((o) => o.element.id === id)

/** set an object's state at a stop (null: back to in between); false when there is no object */
export function setFixedState(
  flyThrough: FixedFlyThrough,
  id: string,
  stop: string,
  state: FixedState | null,
): boolean {
  const object = objectOf(flyThrough, id)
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
  flyThrough: FixedFlyThrough,
  id: string,
  patch: Partial<CanvasElement>,
): boolean {
  const object = objectOf(flyThrough, id)
  if (!object) return false
  object.element = { ...object.element, ...patch, id } as CanvasElement
  return true
}

/** remove a scene object; false when there is none */
export function removeFixedObject(flyThrough: FixedFlyThrough, id: string): boolean {
  const before = flyThrough.objects?.length ?? 0
  flyThrough.objects = (flyThrough.objects ?? []).filter((o) => o.element.id !== id)
  if (!flyThrough.objects.length) delete flyThrough.objects
  return (flyThrough.objects?.length ?? 0) < before
}
