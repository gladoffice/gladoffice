// SPDX-License-Identifier: Apache-2.0
// The spotlight on a control command search shows (docs/spec/command-search.md, The
// spotlight): a dark scrim over the app (the editor's frame and the tab bar around it) with a
// rounded cut-out around the control and a ring that pulses twice. About 2 s, then it fades; any pointer down, key, wheel or touch scroll, or
// resize ends it at once. It takes no pointer events, so the control can be clicked at once.
import { hostOf } from './frame-host'
import { stylesOnce } from './styles-once'
import css from './spotlight.css?inline'

/** how long it shows before it fades, in ms */
const SPOTLIGHT_MS = 2000
/** the fade at its end (spotlight.css) */
const FADE_MS = 250
/** the room between the control and the cut-out's edge, in px */
const PAD = 4
/** the attribute the shown control carries while it is spotlit */
const SPOTLIGHT_ATTRIBUTE = 'data-spotlight'

let current: (() => void) | null = null

const reducedMotion = (view: Window) =>
  typeof view.matchMedia === 'function' &&
  view.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Spotlights `target` (the one spotlight in its document; an earlier one ends) and returns what
 * ends it at once.
 */
export function spotlight(target: Element, duration = SPOTLIGHT_MS): () => void {
  current?.()
  const view = target.ownerDocument.defaultView ?? window
  // the shell's document, so the scrim covers the app's tab bar too
  const host = hostOf(view)
  const document = host.view.document
  stylesOnce(document.body, 'data-gladoffice-spotlight', css)
  const ring = document.createElement('div')
  ring.className = 'gladoffice-spotlight'
  ring.setAttribute('aria-hidden', 'true')
  // the top layer: over an open menu, popover or dialog (shown after them), and over the
  // editor's frame
  ring.setAttribute('popover', 'manual')
  document.body.append(ring)
  ring.showPopover?.()
  target.setAttribute(SPOTLIGHT_ATTRIBUTE, '')

  let frame = 0
  let fading = 0
  /** follows the target every frame, so a layout shift or a smooth scroll moves it too */
  const place = () => {
    if (!target.isConnected) return end()
    const box = target.getBoundingClientRect()
    const { x, y } = host.offset()
    ring.style.left = `${x + box.left - PAD}px`
    ring.style.top = `${y + box.top - PAD}px`
    ring.style.width = `${box.width + 2 * PAD}px`
    ring.style.height = `${box.height + 2 * PAD}px`
    frame = view.requestAnimationFrame?.(place) ?? 0
  }
  place()

  const stop = () => end()
  const options = { capture: true, passive: true } as const
  const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const
  // the editor's frame and the page around it (a press on the tab bar ends it too)
  const views = [...new Set([view, host.view])]
  for (const at of views) {
    for (const type of events) at.addEventListener(type, stop, options)
    at.addEventListener('resize', stop)
  }
  const timer = view.setTimeout(() => {
    if (reducedMotion(view)) return end()
    ring.classList.add('is-leaving')
    fading = view.setTimeout(end, FADE_MS)
  }, duration)

  function end() {
    if (current !== end) return
    current = null
    view.cancelAnimationFrame?.(frame)
    view.clearTimeout(timer)
    view.clearTimeout(fading)
    for (const at of views) {
      for (const type of events) at.removeEventListener(type, stop, options)
      at.removeEventListener('resize', stop)
    }
    target.removeAttribute(SPOTLIGHT_ATTRIBUTE)
    ring.remove()
  }
  current = end
  return end
}
