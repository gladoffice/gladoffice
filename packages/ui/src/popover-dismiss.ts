// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Browser adaptation and branding; the React hook moved to
// use-dismissable-popover.ts so this file stays React-free (@gladoffice/ui/popover-dismiss);
// dismissPopover (from the Sheets chrome) added for the shared Svelte controls.
/**
 * Unified dropdown/popover dismissal (the slides PR #505 model, generalized):
 *
 *  1. a press anywhere outside the popover closes it
 *  2. window blur closes it (app/window switch)
 *  3. a press on the shell tab strip — a sibling WebContentsView whose input
 *     never reaches this document — closes it via the app:chrome-pressed IPC
 *     relay (the shell main process also broadcasts it on window drag)
 *
 * Apps whose ribbon tab row doubles as the frameless-window drag region must
 * additionally suspend that region while a popover is open (drag regions
 * swallow mouse events, so no listener can see presses on the blank band).
 * While any popover installed here is open, `<html>` carries the
 * `gladoffice-popover-open` class — suspend the drag region with
 * `html.gladoffice-popover-open .your-drag-row { -webkit-app-region: no-drag; }`.
 */

type ChromePressedApi = { onChromePressed?: (handler: () => void) => () => void }

/** Each app's preload exposes the app:chrome-pressed subscription under its
 * own namespace; probe the known ones so callers never need to care. */
export function subscribeChromePressed(handler: () => void): (() => void) | undefined {
  const w = window as unknown as Record<string, ChromePressedApi | undefined>
  for (const name of [
    'slidesApi',
    'desktopApi',
    'desktop',
    'pdfApi',
    'markdownApi',
    'aiOfficeTabs',
  ]) {
    const sub = w[name]?.onChromePressed
    if (typeof sub === 'function') return sub.call(w[name], handler)
  }
  return undefined
}

/** open-popover refcount driving the html-level drag-region suspension class */
let openPopovers = 0
function bumpOpenPopovers(delta: 1 | -1): void {
  openPopovers = Math.max(0, openPopovers + delta)
  document.documentElement.classList.toggle('gladoffice-popover-open', openPopovers > 0)
}

export interface PopoverDismissOptions {
  /**
   * Roots the press may land in without dismissing (the popover panel and the
   * trigger that toggles it). When provided, the outside-press listener runs
   * on capture-phase pointerdown with this containment guard. When omitted,
   * it runs on bubble-phase mousedown and the popover must protect itself
   * with `onMouseDown={(e) => e.stopPropagation()}` (the slides convention).
   */
  inside?: () => ReadonlyArray<Element | null | undefined>
}

/** Install the three dismissal listeners; returns a teardown function. */
export function installPopoverDismiss(
  close: () => void,
  options?: PopoverDismissOptions,
): () => void {
  const inside = options?.inside
  const onPress = (e: Event) => {
    if (inside) {
      const target = e.target as Node | null
      if (target) {
        for (const root of inside()) if (root && root.contains(target)) return
      }
    }
    close()
  }
  const onBlur = () => close()
  if (inside) window.addEventListener('pointerdown', onPress, true)
  else window.addEventListener('mousedown', onPress)
  window.addEventListener('blur', onBlur)
  const offChrome = subscribeChromePressed(close)
  bumpOpenPopovers(1)
  let tornDown = false
  return () => {
    if (tornDown) return
    tornDown = true
    if (inside) window.removeEventListener('pointerdown', onPress, true)
    else window.removeEventListener('mousedown', onPress)
    window.removeEventListener('blur', onBlur)
    offChrome?.()
    bumpOpenPopovers(-1)
  }
}

/**
 * Escape inside `root` closes the open popover there and goes no further, so a dialog
 * around the control stays open. A native listener on purpose: Svelte delegates
 * `onkeydown` attributes to the app root, above the dialog, too late to stop it.
 * Returns the teardown, so it fits a `$effect`.
 */
export function closeOnEscape(root: Element, close: () => void): () => void {
  const onKey = (event: Event): void => {
    const key = event as KeyboardEvent
    if (key.key !== 'Escape' || key.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  root.addEventListener('keydown', onKey)
  return () => root.removeEventListener('keydown', onKey)
}

/**
 * Dismissal for a Svelte (or plain DOM) popover while it is open: a press
 * outside the given roots, window blur, a shell chrome press, or Escape closes
 * it. Returns the teardown, so it fits a `$effect`. With `blur: false` window
 * blur keeps it open: a colour palette's "More Colors" opens the OS picker,
 * which blurs the window, so only presses and Escape close it then.
 */
export function dismissPopover(
  close: () => void,
  inside: () => ReadonlyArray<Element | null | undefined>,
  options: { blur?: boolean } = {},
): () => void {
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close()
  }
  window.addEventListener('keydown', onKey)
  if (options.blur === false) {
    const onDown = (event: Event): void => {
      const target = event.target as Node
      if (!inside().some((root) => root?.contains(target))) close()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }
  const teardown = installPopoverDismiss(close, { inside })
  return () => {
    window.removeEventListener('keydown', onKey)
    teardown()
  }
}
