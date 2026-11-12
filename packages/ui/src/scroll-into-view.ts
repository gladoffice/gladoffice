// SPDX-License-Identifier: Apache-2.0
// Smooth scrolling that respects the reader's reduced-motion setting: one copy for every
// editor (docs/spec/quality.md, Web platform).

/**
 * Scroll `node` into view, smoothly unless the reader asks for reduced motion, then
 * instantly. A missing node or one without `scrollIntoView` (jsdom) is left alone.
 */
export function scrollIntoViewGently(
  node: Element | null | undefined,
  options: Omit<ScrollIntoViewOptions, 'behavior'> = {},
): void {
  if (typeof node?.scrollIntoView !== 'function') return
  const reduce =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  node.scrollIntoView({ ...options, behavior: reduce ? 'auto' : 'smooth' })
}
