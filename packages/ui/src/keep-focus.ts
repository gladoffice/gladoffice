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

const TABBABLE =
  'button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), a[href], [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])'

/** What Tab stops on inside `root`, in order: nothing hidden, and only a group's picked radio. */
export function tabStops(root: HTMLElement): HTMLElement[] {
  // in document order (jsdom lists a selector list's matches group by group)
  return [...root.querySelectorAll<HTMLElement>('*')].filter(
    (el) =>
      el.matches(TABBABLE) &&
      el.tabIndex >= 0 &&
      !el.matches('input[type="radio"]:not(:checked)') &&
      // jsdom has no checkVisibility
      el.checkVisibility?.({ visibilityProperty: true }) !== false,
  )
}

/** Whether `el` can take the focus now. */
export const usable = (el: HTMLElement): boolean =>
  // jsdom has no checkVisibility
  el.isConnected && !el.matches(':disabled') && el.checkVisibility?.() !== false

/**
 * A control that its own press removes, moves or turns off (Undo at the last step, a deleted
 * bookmark, the last page's Next) drops the keyboard focus on the page's body. While this is
 * on, the control itself gets the focus back when it only moved, else the next one left in
 * `root`, or the one before (docs/spec/accessibility.md, Keyboard, Escape). Only the
 * keyboard's focus is kept: after a mouse press a later Space must run nothing. With `home`,
 * which holds no such command, the focus goes there, a mouse's too; a `root` beside its `home`
 * is a list: the same control of the row after or before comes first. An open modal dialog keeps
 * the focus of its own controls: a field turned off while the dialog works waits on the dialog
 * itself, where a typed Enter presses nothing, and what is turned on again gets the focus back
 * if the user has not gone on since. Enter or Space still held never presses the control that
 * was handed the focus. Returns the teardown, so it fits an attachment.
 */
export function keepFocus(root: HTMLElement, home?: HTMLElement): () => void {
  const document = root.ownerDocument
  const frame = document.defaultView?.frameElement
  let last: HTMLElement | null = null
  let scope = root
  let order: HTMLElement[] = []
  let key: KeyboardEvent | null = null
  let given: HTMLElement | null = null
  let back: HTMLElement | null = null
  const into = (event: Event): void => {
    const target = event.target as HTMLElement
    key = event.type === 'keydown' ? (event as KeyboardEvent) : null
    if (target !== scope && (target !== given || (key && !key.repeat))) back = null
    if (key && !key.repeat) given = null
    if (key && target === given && /^(?:Enter| )$/.test(key.key)) key.preventDefault()
    if (target === last) return
    last = home || event.type === 'keydown' || target.matches(':focus-visible') ? target : null
    if (!last) return
    scope = target.closest<HTMLElement>('[aria-modal="true"]') ?? root
    // never Close: a second press would drop the work
    order = tabStops(scope).filter((el) => !el.matches('[data-close]'))
  }
  const pressed = (): void => {
    back = null
    if (!home) last = null
  }
  const observer = new MutationObserver((records) => {
    const active = document.activeElement
    // the user is outside the editor's frame, whose own activeElement does not say so
    if (frame && frame.ownerDocument.activeElement !== frame) {
      last = back = null
      return
    }
    if (back && usable(back)) {
      const again = back
      back = null
      if (active === document.body || root.contains(active)) again.focus({ preventScroll: true })
      return
    }
    if (!last || (active && active !== document.body && active !== last)) return
    const lost = last
    if (
      !records.some(
        (r) => r.target === lost || [...r.removedNodes].some((node) => node.contains(lost)),
      ) ||
      (active === lost && usable(lost))
    )
      return
    // a menu that closes on Tab: the browser moves the focus on from where the menu was
    if (key?.key === 'Tab' && !key.defaultPrevented) {
      last = null
      return
    }
    const at = order.indexOf(lost)
    const near = [...order.slice(at + 1), ...order.slice(0, Math.max(0, at)).reverse()]
    const rows = near.filter((el) => el.classList[0] === lost.classList[0])
    const kept = !home || scope !== root ? near : [...(root.contains(home) ? [] : rows), home]
    const waits = lost.isConnected && scope.matches('[aria-modal="true"]')
    const field = waits && lost.matches('input, select, textarea')
    const next = [lost, ...(field ? [] : kept), scope].find(usable)
    last = null
    back = waits && next !== lost ? lost : null
    given = next ?? null
    next?.focus({ preventScroll: true })
  })
  root.addEventListener('focusin', into)
  root.addEventListener('keydown', into, true)
  document.addEventListener('pointerdown', pressed, true)
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled'],
  })
  return () => {
    root.removeEventListener('focusin', into)
    root.removeEventListener('keydown', into, true)
    document.removeEventListener('pointerdown', pressed, true)
    observer.disconnect()
  }
}
