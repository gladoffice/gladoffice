// SPDX-License-Identifier: Apache-2.0
// A frame's handles (docs/spec/image-editor.md, Budgets): read by the Move frame's handles and
// the Crop tool, both loaded on use, never by the first open; in the web build it travels with
// the long actions' chunk (apps/web/config/shared-helpers.ts, imageOnUse). The view is view.ts.

/**
 * how near (screen px) a pointer must come to a frame's handle to take it: 12, or 22 on a
 * touch screen (`pointer: coarse`), so a finger finds it (usability review, 2026-11-13); at
 * most a third of the frame's shorter side on screen (`side`), so a small frame can still
 * be dragged from inside
 */
export function handleReach(side = Infinity): number {
  return Math.min(side / 3, globalThis.matchMedia?.('(pointer: coarse)').matches ? 22 : 12)
}
