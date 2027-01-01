// SPDX-License-Identifier: Apache-2.0
// How much the undo history may hold (docs/spec/svg-editor.md, Undo history).
import type { Project } from '../model/types'

/** as the picture editor's history (packages/image-editor/src/history.ts) */
export const MAX_HISTORY_BYTES = 256 * 1024 * 1024

/** measured in V8: a step of a small drawing takes about 650 bytes, each layer beside it 15 more */
const STEP = 300
const OBJECT = 16
const SLOT = 8

/** About how many bytes `held` takes beside what it shares with `now`. */
function beside(held: unknown, now: unknown): number {
  if (held === now) return 0
  // a file's data is one byte a letter
  if (typeof held === 'string') return held.length
  if (typeof held !== 'object' || held === null) return 0
  let bytes = OBJECT
  if (Array.isArray(held)) {
    const others = Array.isArray(now) ? now : []
    // an element taken out moves the later ones up
    const shared = new Set<unknown>(others)
    held.forEach((value, at) => {
      bytes += SLOT + (shared.has(value) ? 0 : beside(value, others[at]))
    })
    return bytes
  }
  const others = (typeof now === 'object' && now !== null ? now : {}) as Record<string, unknown>
  for (const [key, value] of Object.entries(held)) bytes += SLOT + beside(value, others[key])
  return bytes
}

/** About how many bytes a step keeps alive: what its `before` does not share with `after`. */
export function heldBytes(before: Project, after: Project): number {
  // a drawing read anew holds its own copy of every text, equal ones too
  const anew =
    before.rootIds !== after.rootIds &&
    !Object.entries(before.nodes).some(([id, node]) => after.nodes[id] === node)
  return STEP + beside(before, anew ? undefined : after)
}

/** `steps`, oldest first, without the oldest beyond `max` bytes; the newest two always stay. */
export function trimmed<T extends { bytes: number }>(steps: T[], max = MAX_HISTORY_BYTES): T[] {
  let bytes = steps.reduce((sum, step) => sum + step.bytes, 0)
  let gone = 0
  while (bytes > max && steps.length - gone > 2) bytes -= steps[gone++]!.bytes
  return gone ? steps.slice(gone) : steps
}
