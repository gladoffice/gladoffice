// SPDX-License-Identifier: Apache-2.0

const STREAMING_PASS_GAP_MS = 1500
const STREAMING_PASS_DUTY = 4
const STREAMING_PASS_GAP_MAX_MS = 15_000
const EDIT_PASS_DUTY = 3
const EDIT_PASS_DEBOUNCE_MAX_MS = 2000
const FOLLOW_UP_PASS_DELAY_MS = 100

/** Doubling the mounted prefix bounds the total size of intermediate whole-document
 * passes. A font, layout or user edit can still request a pass at any size. */
export function streamingPassDelay(
  elapsed: number,
  lastDuration: number,
  measuredBlocks: number,
  appendedBlocks: number | undefined,
): number | null {
  if (appendedBlocks !== undefined && appendedBlocks < measuredBlocks * 2) return null
  const gap = Math.min(
    STREAMING_PASS_GAP_MAX_MS,
    Math.max(STREAMING_PASS_GAP_MS, lastDuration * STREAMING_PASS_DUTY),
  )
  return Math.max(300, gap - elapsed)
}

/** Behind another tab or Home nothing has a size, and a pass would put every block on one page:
 * `hidden()` is then true, and `shown` runs once the scroller has a width again. */
export function passesWhenShown(scroller: HTMLElement, shown: () => void) {
  let observer: ResizeObserver | undefined
  const stop = () => {
    observer?.disconnect()
    observer = undefined
  }
  const hidden = () => {
    if (scroller.getBoundingClientRect().width > 0) return false
    if (!observer) {
      observer = new ResizeObserver(() => {
        if (scroller.getBoundingClientRect().width === 0) return
        stop()
        shown()
      })
      observer.observe(scroller)
    }
    return true
  }
  return { hidden, stop }
}

/** Keep typing responsive on long documents. Layout follow-ups only wait for
 * the previous pass's DOM writes to commit. */
export function editPassDelay(lastDuration: number, followUp: boolean): number {
  return followUp
    ? FOLLOW_UP_PASS_DELAY_MS
    : Math.min(EDIT_PASS_DEBOUNCE_MAX_MS, Math.max(300, lastDuration * EDIT_PASS_DUTY))
}
