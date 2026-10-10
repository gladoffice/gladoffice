// SPDX-License-Identifier: Apache-2.0
// Temporary local copy of `nearView` from `@gladoffice/ui/in-view` (not on this branch yet).
// Same signature: replace this import with '@gladoffice/ui/in-view' and delete the file.

/**
 * Attachment that reports whether the node is within `rootMargin` of the viewport,
 * each time that changes: long lists render what is near the screen and drop the rest.
 * A plain function of the node, so React effects can call it too.
 */
export function nearView(
  onChange: (near: boolean) => void,
  { rootMargin = '0px' } = {},
): (node: Element) => (() => void) | void {
  return (node) => {
    if (typeof IntersectionObserver === 'undefined') {
      onChange(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => onChange(entries.some((e) => e.isIntersecting)),
      { rootMargin },
    );
    io.observe(node);
    return () => io.disconnect();
  };
}
