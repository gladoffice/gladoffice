// SPDX-License-Identifier: Apache-2.0
// The sizes of the editor's resizable panes (docs/spec/editors.md, Resizable panes): the
// slide rail, the side panel and the speaker notes. Each is clamped and kept per document
// kind in localStorage.

export interface PaneSize {
  /** the localStorage key's middle part: `artboard:<name>:<kind>` */
  name: string
  min: number
  max: number
  default: number
  /** one arrow-key step */
  step: number
}

/** the slide rail's width */
export const RAIL: PaneSize = { name: 'rail-width', min: 120, max: 480, default: 196, step: 16 }
/** the side panel's width (Templates, Design, Elements, Text…) */
export const SIDE_PANEL: PaneSize = {
  name: 'panel-width',
  min: 260,
  max: 560,
  default: 300,
  step: 16,
}
/** the speaker notes' height, header included */
export const NOTES: PaneSize = { name: 'notes-height', min: 64, max: 400, default: 112, step: 16 }

/** the rail's padding, the slide number and its gap: the thumbnail gets the rest */
export const RAIL_CHROME = 48

const key = (pane: PaneSize, kind: string) => `artboard:${pane.name}:${kind}`

/** a whole size between the bounds; anything that is not a number is the default */
export function clampSize(pane: PaneSize, size: number): number {
  if (!Number.isFinite(size)) return pane.default
  return Math.round(Math.min(pane.max, Math.max(pane.min, size)))
}

/** the size last chosen for this pane and kind of document, or the default */
export function readSize(pane: PaneSize, kind: string): number {
  try {
    const stored = localStorage.getItem(key(pane, kind))
    return stored === null ? pane.default : clampSize(pane, Number(stored))
  } catch {
    return pane.default
  }
}

export function writeSize(pane: PaneSize, kind: string, size: number): void {
  try {
    localStorage.setItem(key(pane, kind), String(clampSize(pane, size)))
  } catch {
    /* private mode or blocked storage: the size lasts for this visit */
  }
}

/** the side panel's icon column, px (PanelRail.svelte, `w-[68px]`) */
export const ICON_RAIL = 68

/** the least the canvas keeps beside the side panel and the rail, and above the notes, px */
export const CANVAS_MIN_WIDTH = 240
export const CANVAS_MIN_HEIGHT = 120

/**
 * Applies a pane's room in the next frame (docs/spec/editors/presentation.md, Resizable
 * panes): the room comes from sizes a ResizeObserver measured, and a pane resized inside
 * that frame resizes the canvas again before the observer's loop ends (WebKit reports a
 * ResizeObserver loop). Returns the cancel for an effect's cleanup.
 */
export function roomNextFrame(room: number, apply: (room: number) => void): () => void {
  const frame = requestAnimationFrame(() => apply(room))
  return () => cancelAnimationFrame(frame)
}

/** the size a pane shows: the size chosen, but no more than the room left (and never below its minimum) */
export function shownSize(pane: PaneSize, size: number, room = Infinity): number {
  return Math.max(pane.min, Math.min(size, room))
}

/**
 * The most the side panel and the slide rail may show in a row `width` px wide (the icon
 * rail excluded), each given the other's chosen size (null: not shown), so that the canvas
 * keeps CANVAS_MIN_WIDTH. The side panel comes first: the rail gives way down to its
 * minimum before the panel does.
 */
export function rowRoom(
  width: number,
  panel: number | null,
  rail: number | null,
): { panel: number; rail: number } {
  const free = width - CANVAS_MIN_WIDTH
  const panelShown =
    panel === null ? 0 : shownSize(SIDE_PANEL, panel, free - (rail === null ? 0 : RAIL.min))
  const railShown = rail === null ? 0 : shownSize(RAIL, rail, free - panelShown)
  return { panel: free - railShown, rail: free - panelShown }
}
