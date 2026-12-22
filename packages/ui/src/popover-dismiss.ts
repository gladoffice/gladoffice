// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Browser adaptation and branding; the React hook moved to
// use-dismissable-popover.ts so this file stays React-free (@gladoffice/ui/popover-dismiss);
// dismissPopover (from the Sheets chrome) added for the shared Svelte controls;
// onPressOutside, the one press-outside listener every popover uses.
/**
 * Unified dropdown/popover dismissal (the slides PR #505 model, generalized):
 *
 *  1. a press anywhere outside the popover closes it
 *  2. window blur closes it (app/window switch)
 *  3. a press on the shell chrome, whose input never reaches this document,
 *     closes it through the host's onChromePressed relay (Sheets' desktopApi)
 *
 * Apps whose ribbon tab row doubles as the frameless-window drag region must
 * additionally suspend that region while a popover is open (drag regions
 * swallow mouse events, so no listener can see presses on the blank band).
 * While any popover installed here is open, `<html>` carries the
 * `gladoffice-popover-open` class — suspend the drag region with
 * `html.gladoffice-popover-open .your-drag-row { -webkit-app-region: no-drag; }`.
 */
import { isComposing } from './composing'

/** The elements a press may land in without closing: the panel, its trigger, … */
type PressInside = () => Element | null | undefined | ReadonlyArray<Element | null | undefined>

interface PressOutsideOptions {
  /** the press: `pointerdown` (default), `mousedown`, or `both` */
  event?: 'pointerdown' | 'mousedown' | 'both'
  /** listen in the capture phase (default): the grid and the canvases stop their presses */
  capture?: boolean
  /** start listening in the next task, so the press that opened it does not close it */
  defer?: boolean
  /** Escape (also while composing text) closes it too and goes no further */
  escape?: boolean
  /** window blur closes it too: a press inside an iframe only moves the focus */
  blur?: boolean
  /** a press on an element matching this counts as inside (a nested popover elsewhere) */
  selector?: string
  /** the document to listen in, for a popover inside an iframe (default: this window) */
  doc?: Document
}

/**
 * Whether a key event belongs to an open shared Select (or MenuSelect) in the event's document
 * or shadow root: while its list is open, Escape closes the list first, wherever the focus is
 * (WebKit leaves it outside the trigger after a click), so a popover or dialog that listens on
 * the window in the capture phase leaves that one to it. An expanded combobox of another kind
 * (a font picker's search box) is no Select.
 */
export function inOpenSelect(event: Event): boolean {
  // the path's first node: at the window a key from a shadow root is retargeted to its host
  const target = (event.composedPath?.()[0] ?? event.target) as Node | null
  const root = typeof target?.getRootNode === 'function' ? target.getRootNode() : document
  return !!(root as ParentNode).querySelector?.(
    '.menu-select > [aria-haspopup="listbox"][aria-expanded="true"]',
  )
}

/**
 * A press outside the `inside` elements calls `close` (docs/spec/architecture.md, Shared
 * UI helpers). Inside is read from the event's composed path, so a target in a shadow root
 * or one an earlier handler removed still counts. Returns the teardown.
 */
export function onPressOutside(
  inside: PressInside,
  close: (event: Event) => void,
  options: PressOutsideOptions = {},
): () => void {
  const {
    event = 'pointerdown',
    capture = true,
    defer = false,
    escape,
    blur,
    selector,
    doc,
  } = options
  const target: EventTarget = doc ?? window
  const view: EventTarget = doc?.defaultView ?? window
  const types = event === 'both' ? ['pointerdown', 'mousedown'] : [event]
  const onPress = (e: Event): void => {
    const found = inside()
    const roots = Array.isArray(found) ? found : [found]
    const path = e.composedPath()
    const hit = path.length
      ? path.some(
          (node) =>
            roots.includes(node as Element) ||
            // no instanceof: an iframe's elements come from another realm
            (!!selector &&
              typeof (node as Element).matches === 'function' &&
              (node as Element).matches(selector)),
        )
      : roots.some((root) => root?.contains(e.target as Node))
    if (!hit) close(e)
  }
  const onKey = (e: Event): void => {
    const key = e as KeyboardEvent
    // while composing text too, as each caller did before (a nested font picker that closes on
    // it leaves no Caption style open behind it)
    // an open Select inside closes its list first
    if (key.key !== 'Escape' || inOpenSelect(e)) return
    e.stopPropagation()
    close(e)
  }
  const onBlur = (e: Event): void => close(e)
  let listening = false
  const listen = (): void => {
    listening = true
    for (const type of types) target.addEventListener(type, onPress, capture)
    if (escape) target.addEventListener('keydown', onKey, true)
    if (blur) view.addEventListener('blur', onBlur)
  }
  const timer = defer ? setTimeout(listen) : (listen(), undefined)
  return () => {
    clearTimeout(timer)
    if (!listening) return
    listening = false
    for (const type of types) target.removeEventListener(type, onPress, capture)
    target.removeEventListener('keydown', onKey, true)
    view.removeEventListener('blur', onBlur)
  }
}

type ChromePressedApi = { onChromePressed?: (handler: () => void) => () => void }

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
  // without inside roots: bubble-phase mousedown, the popover stops its own presses
  const shut = (): void => close()
  const offPress = inside
    ? onPressOutside(inside, shut, { blur: true })
    : onPressOutside(() => null, shut, { event: 'mousedown', capture: false, blur: true })
  // Sheets' host API relays a press on the shell chrome outside this document
  const host = (window as { desktopApi?: ChromePressedApi }).desktopApi
  const offChrome = host?.onChromePressed?.(close)
  bumpOpenPopovers(1)
  let tornDown = false
  return () => {
    if (tornDown) return
    tornDown = true
    offPress()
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
    if (key.key !== 'Escape' || isComposing(key)) return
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
  // a window Escape (WebKit leaves the focus outside a clicked menu) closes only the last
  // popover opened: a folded ribbon group stays open behind its Number Format menu
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && escapeOrder.at(-1) === onKey) close()
  }
  escapeOrder.push(onKey)
  window.addEventListener('keydown', onKey)
  const offKey = (): void => {
    window.removeEventListener('keydown', onKey)
    const at = escapeOrder.indexOf(onKey)
    if (at >= 0) escapeOrder.splice(at, 1)
  }
  if (options.blur === false) {
    const offPress = onPressOutside(inside, () => close())
    return () => {
      offKey()
      offPress()
    }
  }
  const teardown = installPopoverDismiss(close, { inside })
  return () => {
    offKey()
    teardown()
  }
}

/** the open popovers' Escape listeners, the last opened last */
const escapeOrder: ((event: KeyboardEvent) => void)[] = []
