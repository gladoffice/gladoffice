// SPDX-License-Identifier: Apache-2.0
// Home's hide and restore motion (docs/spec/shell.md, Home choices › Hide motion): a
// same-document View Transition in which the item and the "Hidden" pill share a name,
// so hiding shrinks the item into the pill and restoring grows it back out, while every
// other card and section keeps a name of its own and slides to its new place.

/** the transition name the moving item shares with the pill */
export const ITEM_NAME = 'home-item'
const MOVERS = '.create-slot, [data-home-section], #install-hint, .home-footer'
const PILL = '.hidden-items-trigger'

let named: HTMLElement[] = []

function name(element: Element | null | undefined, value: string): void {
  if (!(element instanceof HTMLElement)) return
  element.style.viewTransitionName = value
  named.push(element)
}

function clear(): void {
  for (const element of named) element.style.viewTransitionName = ''
  named = []
  document.documentElement.classList.remove('home-motion')
}

/**
 * Run `update`, which hides or restores one Home item and waits for the DOM, inside a
 * View Transition. `item` finds that item's element. Without View Transitions, or with
 * reduced motion, `update` runs at once. Resolves once the DOM shows the new state.
 */
export async function moveHomeItem(
  direction: 'hide' | 'restore',
  item: () => Element | null | undefined,
  update: () => Promise<void>,
): Promise<void> {
  if (
    typeof document.startViewTransition !== 'function' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return update()
  clear()
  for (const [index, element] of [...document.querySelectorAll(MOVERS)].entries())
    name(element, `home-move-${index}`)
  const pill = () => document.querySelector(PILL)
  const from = direction === 'hide' ? item() : pill()
  name(from, ITEM_NAME)
  const mine = named
  document.documentElement.classList.add('home-motion')
  const transition = document.startViewTransition(async () => {
    await update()
    // The old picture is taken: the name now marks where the item ends up.
    if (from instanceof HTMLElement) from.style.viewTransitionName = ''
    name(direction === 'hide' ? pill() : item(), ITEM_NAME)
  })
  void transition.finished.finally(() => {
    // a newer change has renamed everything for itself
    if (named === mine) clear()
  })
  await transition.updateCallbackDone
}
