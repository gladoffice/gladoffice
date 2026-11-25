// SPDX-License-Identifier: Apache-2.0
import type { ElementBase } from './types'

/** The editable box around a later element type. Its contents belong to its writer. */
export interface UnknownElement extends ElementBase {
  type: 'unknown'
  originalType: string
  original: Record<string, unknown>
  /** Common values supplied or normalised on open. Saving preserves their original spelling. */
  initial: Pick<ElementBase, (typeof editableUnknownFields)[number]>
  /** Original package entries named by the payload, as base64 for clipboard and undo. */
  media?: Record<string, string>
}

export const editableUnknownFields = [
  'id',
  'x',
  'y',
  'width',
  'height',
  'rotation',
  'opacity',
  'name',
  'locked',
  'hidden',
  'poster',
] as const

export function editsOnlyUnknownBox(fields: Record<string, unknown>): boolean {
  return Object.keys(fields).every((key) => editableUnknownFields.some((field) => field === key))
}
