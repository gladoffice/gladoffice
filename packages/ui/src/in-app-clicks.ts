// SPDX-License-Identifier: Apache-2.0
// The app's rule for middle, Ctrl and ⌘ clicks (docs/spec/shell.md, Home › Links to routes;
// owner decision, 2026-11-20), beside `plainClick` (./plain-click.ts). Loaded after the
// shell's first paint and with every editor's frame.

/** a control that creates or opens a document: a Home create card, Use this template, a recent file */
const DOCUMENT_CONTROL = '[data-opens-document]'

/** the in-app link under `target`: same origin, opening in this tab, not a download */
function inAppLink(target: EventTarget | null): HTMLAnchorElement | undefined {
  const link = (target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]')
  if (!link || link.target || link.hasAttribute('download')) return undefined
  return new URL(link.href, link.ownerDocument.baseURI).origin ===
    link.ownerDocument.location.origin
    ? link
    : undefined
}

/** the control a middle click on `target` acts on in the app, if any */
const middleTarget = (target: EventTarget | null): HTMLElement | undefined =>
  (target as Element | null)?.closest?.<HTMLElement>(DOCUMENT_CONTROL) ?? inAppLink(target)

/**
 * Turns, unless `browser()` says the browser keeps them, a middle click on an in-app link and
 * a middle, Ctrl or ⌘ click on a document control into a plain click on that control
 * (shell.md, Home › Links to routes). Shift and Alt clicks stay the browser's. Returns what
 * removes the listeners.
 */
export function inAppClicks(root: Document, browser: () => boolean): () => void {
  const middle = (event: MouseEvent) =>
    event.button === 1 && !event.shiftKey && !event.altKey && !browser()
  // the middle button's press starts autoscroll or pastes on some systems
  const down = (event: MouseEvent) => {
    if (middle(event) && middleTarget(event.target)) event.preventDefault()
  }
  const aux = (event: MouseEvent) => {
    const control = middle(event) ? middleTarget(event.target) : undefined
    if (!control || control.matches(':disabled')) return
    event.preventDefault()
    control.click()
  }
  const click = (event: MouseEvent) => {
    if (event.button !== 0 || !(event.ctrlKey || event.metaKey) || event.shiftKey) return
    if (event.altKey || browser()) return
    const control = (event.target as Element | null)?.closest?.<HTMLElement>(DOCUMENT_CONTROL)
    if (!control) return
    event.preventDefault()
    event.stopImmediatePropagation()
    control.click()
  }
  root.addEventListener('mousedown', down, true)
  root.addEventListener('auxclick', aux, true)
  root.addEventListener('click', click, true)
  // the rule loads after the first paint: the document says when it listens (tests wait on it)
  root.documentElement.toggleAttribute('data-in-app-clicks', true)
  return () => {
    root.removeEventListener('mousedown', down, true)
    root.removeEventListener('auxclick', aux, true)
    root.removeEventListener('click', click, true)
    root.documentElement.removeAttribute('data-in-app-clicks')
  }
}
