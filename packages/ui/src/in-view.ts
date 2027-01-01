// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. Shared by every editor:
// long lists render what is near the screen (inView: once; nearView: entering and leaving; visibleWindow: by row number).
import type { Attachment } from 'svelte/attachments'

/**
 * Attachment that calls `onVisible` once the node comes within `rootMargin` of the viewport.
 * `repeat` keeps calling it while the node stays in view (a "load more" sentinel that is
 * still visible after the list grew asks again).
 */
export function inView(
  onVisible: () => void,
  { rootMargin = '0px', repeat = false } = {},
): Attachment {
  return (node) => {
    if (typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        onVisible()
        // stop, or look again from scratch: a fresh observation reports the current state
        io.unobserve(node)
        if (repeat) io.observe(node)
      },
      { rootMargin },
    )
    io.observe(node)
    return () => io.disconnect()
  }
}

/**
 * The rows of a list of equal rows to draw: those in view and `overscan` on each side
 * ([start, end)).
 */
export function visibleWindow(
  scrollTop: number,
  viewHeight: number,
  rowHeight: number,
  count: number,
  overscan = 8,
): { start: number; end: number } {
  if (!count) return { start: 0, end: 0 }
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight)
  const last = Math.ceil((Math.max(0, scrollTop) + viewHeight) / rowHeight)
  return {
    start: Math.max(0, Math.min(count, first - overscan)),
    end: Math.min(count, last + overscan),
  }
}

/**
 * Attachment that reports whether the node is within `rootMargin` of the viewport,
 * each time that changes: long lists render what is near the screen and drop the rest.
 * A list that scrolls inside its own panel passes the panel as `root`: the margin only
 * widens the root, never the panel's clip. Where the panel that scrolls is not always the same,
 * `scrollMargin` widens the clip of each (a browser without it reports a node once it is in
 * view). A plain function of the node, so React effects can call it too.
 */
export function nearView(
  onChange: (near: boolean) => void,
  { rootMargin = '0px', scrollMargin = '0px', root = null as Element | null } = {},
): Attachment {
  return (node) => {
    if (typeof IntersectionObserver === 'undefined') {
      onChange(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => onChange(entries.some((e) => e.isIntersecting)),
      { root, rootMargin, scrollMargin },
    )
    io.observe(node)
    return () => io.disconnect()
  }
}
