// SPDX-License-Identifier: Apache-2.0
// How much the undo history may hold (docs/spec/editors/design.md, Steps and sessions).
import { heldBeside, trimmed } from '@gladoffice/platform/history-size'
import type { ArtboardDocument } from '../types'

export const HISTORY_LIMIT = 100

/** a step or a text this long (letters, bytes) holds a picture, a video or a sound */
const LARGE = 64 * 1024

function largeTexts(value: unknown, found = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    if (value.length >= LARGE) found.add(value)
  } else if (typeof value === 'object' && value !== null)
    for (const part of Object.values(value)) largeTexts(part, found)
  return found
}

/** what each state holds beside the one after it, which an amended history replaces */
const weighed = new WeakMap<ArtboardDocument, { after: ArtboardDocument; bytes: number }>()

function stepBytes(before: ArtboardDocument, after: ArtboardDocument): number {
  const known = weighed.get(before)
  if (known?.after === after) return known.bytes
  let bytes = heldBeside(before, after)
  // a picture grouped or moved to another page is still in the document
  if (bytes >= LARGE) bytes = heldBeside(before, after, largeTexts(after))
  weighed.set(before, { after, bytes })
  return bytes
}

/** the states Undo goes back to from `now`, oldest first, without the oldest beyond the limits */
export function withinLimits(past: ArtboardDocument[], now: ArtboardDocument): ArtboardDocument[] {
  const states = past.slice(-HISTORY_LIMIT)
  const steps = states.map((doc, i) => ({ doc, bytes: stepBytes(doc, states[i + 1] ?? now) }))
  return trimmed(steps).map(({ doc }) => doc)
}
