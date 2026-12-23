// SPDX-License-Identifier: Apache-2.0
import { tick } from 'svelte'

/**
 * The keyboard focus over a redraw that makes a band's groups again, such as a ribbon folding
 * them to fit: a browser drops the focus of a control taken out of the page. `hold` before the
 * redraw, `release` after it; the focus goes to the first control of the group it was in,
 * unless the user has put it elsewhere since.
 */
export function createFocusKeeper(groups: () => readonly Element[]) {
  let held: Element | null = null
  let index = -1
  return {
    hold() {
      const focused = document.activeElement
      // a redraw begun before the last one ended: that one's control is still the one to give back
      if (!focused || focused === document.body) return
      held = focused
      index = groups().findIndex((group) => group.contains(focused))
    },
    release() {
      const lost = held && !held.isConnected && document.activeElement === document.body
      held = null
      if (!lost) return
      const control = groups()[index]?.querySelector<HTMLElement>('button:enabled, input:enabled')
      control?.focus({ preventScroll: true })
    },
  }
}

/**
 * The focus on a list row's Move button after the press moved the row, which drops it; on the
 * row's other Move button when the row has reached the end.
 */
export async function refocusMoved(button: HTMLButtonElement, up: boolean): Promise<void> {
  await tick()
  const { activeElement } = document
  if (activeElement !== document.body && activeElement !== button) return
  // Move up stands before Move down
  const other = up ? button.nextElementSibling : button.previousElementSibling
  ;((button.disabled ? other : button) as HTMLElement | null)?.focus()
}
