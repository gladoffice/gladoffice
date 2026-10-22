// SPDX-License-Identifier: Apache-2.0
// The slide rail's width (docs/spec/editors.md, Slides layout): clamped, and kept per
// document kind in localStorage.

export const RAIL_MIN = 120
export const RAIL_MAX = 480
export const RAIL_DEFAULT = 196
/** one arrow-key step */
export const RAIL_STEP = 16
/** padding, the slide number and its gap: the thumbnail gets the rest */
export const RAIL_CHROME = 48

const key = (kind: string) => `artboard:rail-width:${kind}`

/** a whole width between the bounds; anything that is not a number is the default */
export function clampRailWidth(width: number): number {
  if (!Number.isFinite(width)) return RAIL_DEFAULT
  return Math.round(Math.min(RAIL_MAX, Math.max(RAIL_MIN, width)))
}

/** the width last chosen for this kind of document, or the default */
export function readRailWidth(kind: string): number {
  try {
    const stored = localStorage.getItem(key(kind))
    return stored === null ? RAIL_DEFAULT : clampRailWidth(Number(stored))
  } catch {
    return RAIL_DEFAULT
  }
}

export function writeRailWidth(kind: string, width: number): void {
  try {
    localStorage.setItem(key(kind), String(clampRailWidth(width)))
  } catch {
    /* private mode or blocked storage: the width lasts for this visit */
  }
}
