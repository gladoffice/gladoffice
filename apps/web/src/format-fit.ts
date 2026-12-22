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
const lists = new Set<HTMLElement>()
let fontsWatched = false

/**
 * One shared observer for every bubble, which measures in the next frame: WebKit can deliver
 * before a lazy stylesheet has loaded, and a read in the callback then forces the layout it
 * held back, which it reports as a ResizeObserver loop error (shell.md, Heading first). All
 * reads happen before any write, and a write only sizes the clip box, never the observed list.
 */
function fitAll(targets: Element[]) {
  const widths = targets.map((target) => {
    const list = target as HTMLElement
    if (!list.clientWidth) return undefined
    const start = list.getBoundingClientRect().left
    return firstLineWidth(
      start,
      [...list.children].map((item) => item.getBoundingClientRect()),
    )
  })
  targets.forEach((target, index) => {
    const width = widths[index]
    if (width !== undefined)
      target.parentElement!.style.setProperty('--format-line-width', `${width}px`)
  })
}

/** Svelte action on a bubble's wrapping list (`.card-format-list`). */
export function fitFormats(list: HTMLElement) {
  if (typeof ResizeObserver === 'undefined') return
  observer ??= new ResizeObserver((entries) => {
    const targets = entries.map(({ target }) => target)
    requestAnimationFrame(() =>
      fitAll(targets.filter((target) => lists.has(target as HTMLElement))),
    )
  })
  observer.observe(list)
  lists.add(list)
  // a swapped-in web font resizes the extensions but not the list, which the observer
  // never sees (docs/spec/shell.md, Format bubbles)
  if (!fontsWatched && document.fonts) {
    fontsWatched = true
    document.fonts.addEventListener('loadingdone', () => fitAll([...lists]))
  }
  return {
    destroy: () => {
      observer?.unobserve(list)
      lists.delete(list)
    },
  }
}
