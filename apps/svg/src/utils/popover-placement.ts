// SPDX-License-Identifier: Apache-2.0
/**
 * Where a popover opens (docs/spec/svg-editor.md, Colour picker and Text: Font): below its
 * button, or above it when it does not fit below and there is more room above, inside the
 * window and every ancestor that clips or scrolls it.
 */

/** Space kept between the popover and the edge of the window or panel. */
const EDGE_MARGIN = 8
/** Space between the popover and its button. */
const TRIGGER_GAP = 4
const MIN_HEIGHT = 120

/** The window, narrowed by every ancestor that clips or scrolls `element`. */
function visibleBounds(element: HTMLElement): { top: number; bottom: number } {
  let top = 0
  let bottom = window.innerHeight
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (!/auto|scroll|hidden|clip/.test(getComputedStyle(parent).overflowY)) continue
    const rect = parent.getBoundingClientRect()
    top = Math.max(top, rect.top)
    bottom = Math.min(bottom, rect.bottom)
  }
  return { top, bottom }
}

/**
 * The side `popover` opens on and the height it may take there (it scrolls past that);
 * `needed` is its full height, its `scrollHeight` unless the caller knows better.
 */
export function popoverPlacement(
  trigger: Element,
  popover: HTMLElement,
  needed = popover.scrollHeight,
): { above: boolean; maxHeight: number } {
  const anchor = trigger.getBoundingClientRect()
  const bounds = visibleBounds(popover)
  const below = bounds.bottom - anchor.bottom - TRIGGER_GAP - EDGE_MARGIN
  const above = anchor.top - bounds.top - TRIGGER_GAP - EDGE_MARGIN
  const flip = needed > below && above > below
  return { above: flip, maxHeight: Math.max(MIN_HEIGHT, flip ? above : below) }
}
