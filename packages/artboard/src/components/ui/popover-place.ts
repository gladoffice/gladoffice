// SPDX-License-Identifier: Apache-2.0
// Where a toolbar popover (Popover.svelte) goes: under its trigger, above it when only that
// side has room, and when neither side has room on the roomier one with a height cap, so it
// scrolls inside and never runs off the window or covers its own trigger (docs/spec/shell.md,
// UI consistency: Menus).

export interface PopoverPlace {
  left: number
  top: number
  /** set when the popover is taller than the room it has: it scrolls inside */
  maxHeight?: number
}

/** `anchor` is the trigger's box, `panel` the popover's natural size, both in viewport px. */
export function placePopover(
  anchor: { left: number; right: number; top: number; bottom: number },
  panel: { width: number; height: number },
  view: { width: number; height: number },
  align: 'start' | 'end' | 'center' = 'start',
  margin = 8,
): PopoverPlace {
  const w = panel.width
  const at =
    align === 'end'
      ? anchor.right - w
      : align === 'center'
        ? (anchor.left + anchor.right) / 2 - w / 2
        : anchor.left
  const left = Math.max(margin, Math.min(at, view.width - w - margin))
  const gap = margin
  const below = view.height - margin - (anchor.bottom + gap)
  const above = anchor.top - gap - margin
  if (panel.height <= below) return { left, top: anchor.bottom + gap }
  if (panel.height <= above) return { left, top: anchor.top - gap - panel.height }
  return below >= above
    ? { left, top: anchor.bottom + gap, maxHeight: Math.max(0, below) }
    : { left, top: margin, maxHeight: Math.max(0, above) }
}
