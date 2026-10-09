// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved from apps/docs/src/renderer/dom-range.ts.
/**
 * Reusable Range: Blink fixes up every live Range on each DOM removal, so
 * per-word probe Ranges make later ProseMirror re-renders crawl. Do not nest.
 */
export function rangeSlot(): () => Range {
  let range: Range | undefined
  return () => (range ??= document.createRange())
}
