// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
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
