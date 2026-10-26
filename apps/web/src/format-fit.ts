// SPDX-License-Identifier: Apache-2.0
/**
 * Home format bubbles (docs/spec/shell.md, Format bubbles): the extensions wrap at the
 * width left beside the trailing dots, below a clipped first line. The clip box then
 * takes the first line's width, so the dots follow the last visible extension.
 */

/** Where the first line of a left-to-right wrapped list ends, from its start edge. */
export function firstLineWidth(start: number, items: { top: number; right: number }[]): number {
  if (!items.length) return 0
  const top = items[0].top
  let end = start
  for (const item of items) if (Math.abs(item.top - top) < 1) end = Math.max(end, item.right)
  return end - start
}

let observer: ResizeObserver | undefined

/**
 * One shared observer for every bubble. Its callback runs after layout, so the reads
 * never force one; all reads happen before any write, and a write only sizes the clip
 * box, never the observed list.
 */
function fitAll(entries: ResizeObserverEntry[]) {
  const widths = entries.map(({ target }) => {
    const list = target as HTMLElement
    if (!list.clientWidth) return undefined
    const start = list.getBoundingClientRect().left
    return firstLineWidth(
      start,
      [...list.children].map((item) => item.getBoundingClientRect()),
    )
  })
  entries.forEach(({ target }, index) => {
    const width = widths[index]
    if (width !== undefined)
      target.parentElement!.style.setProperty('--format-line-width', `${width}px`)
  })
}

/** Svelte action on a bubble's wrapping list (`.card-format-list`). */
export function fitFormats(list: HTMLElement) {
  if (typeof ResizeObserver === 'undefined') return
  observer ??= new ResizeObserver(fitAll)
  observer.observe(list)
  return { destroy: () => observer?.unobserve(list) }
}
