// SPDX-License-Identifier: Apache-2.0
// Temporary local copy of `nearView` from `@gladoffice/ui/in-view` (not on this branch yet),
// plus an optional `root`: rootMargin only widens the root, so a list that scrolls inside
// its own panel passes the panel. Switch to '@gladoffice/ui/in-view' once it takes `root`.

/**
 * Attachment that reports whether the node is within `rootMargin` of the viewport (or of
 * `root`), each time that changes: long lists render what is near the screen and drop the
 * rest. A plain function of the node, so React effects can call it too.
 */
export function nearView(
  onChange: (near: boolean) => void,
  { rootMargin = '0px', root = null as Element | null } = {},
): (node: Element) => (() => void) | void {
  return (node) => {
    if (typeof IntersectionObserver === 'undefined') {
      onChange(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => onChange(entries.some((e) => e.isIntersecting)),
      { root, rootMargin },
    );
    io.observe(node);
    return () => io.disconnect();
  };
}
