// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. Shared by every editor:
// long lists render what is near the screen (inView: once; nearView: entering and leaving).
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
 * Attachment that reports whether the node is within `rootMargin` of the viewport,
 * each time that changes: long lists render what is near the screen and drop the rest.
 * A list that scrolls inside its own panel passes the panel as `root`: the margin only
 * widens the root, never the panel's clip. A plain function of the node, so React effects
 * can call it too.
 */
export function nearView(
  onChange: (near: boolean) => void,
  { rootMargin = '0px', root = null as Element | null } = {},
): Attachment {
  return (node) => {
    if (typeof IntersectionObserver === 'undefined') {
      onChange(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => onChange(entries.some((e) => e.isIntersecting)),
      { root, rootMargin },
    )
    io.observe(node)
    return () => io.disconnect()
  }
}
