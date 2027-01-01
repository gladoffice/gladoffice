// SPDX-License-Identifier: Apache-2.0
// How much an undo history of whole documents may hold, as the SVG editor and Design, Slides,
// Video and Website & App keep them (docs/spec/svg-editor.md, Undo history; docs/spec/editors/design.md,
// Steps and sessions).

/** as the picture editor's history (packages/image-editor/src/history.ts) */
export const MAX_HISTORY_BYTES = 256 * 1024 * 1024

const OBJECT = 16
const SLOT = 8

/**
 * About how many bytes `held` takes beside what it shares with `now`. A text in `kept` takes
 * none: `now` holds it in another place.
 */
export function heldBeside(held: unknown, now: unknown, kept?: ReadonlySet<string>): number {
  if (held === now) return 0
  // a file's data is one byte a letter
  if (typeof held === 'string') return kept?.has(held) ? 0 : held.length
  if (typeof held !== 'object' || held === null) return 0
  let bytes = OBJECT
  if (Array.isArray(held)) {
    const others = Array.isArray(now) ? now : []
    // an element taken out moves the later ones up
    const shared = new Set<unknown>(others)
    held.forEach((value, at) => {
      bytes += SLOT + (shared.has(value) ? 0 : heldBeside(value, others[at], kept))
    })
    return bytes
  }
  const others = (typeof now === 'object' && now !== null ? now : {}) as Record<string, unknown>
  for (const [key, value] of Object.entries(held))
    bytes += SLOT + heldBeside(value, others[key], kept)
  return bytes
}

/** `steps`, oldest first, without the oldest beyond `max` bytes; the newest two always stay. */
export function trimmed<T extends { bytes: number }>(steps: T[], max = MAX_HISTORY_BYTES): T[] {
  let bytes = steps.reduce((sum, step) => sum + step.bytes, 0)
  let gone = 0
  while (bytes > max && steps.length - gone > 2) bytes -= steps[gone++]!.bytes
  return gone ? steps.slice(gone) : steps
}
