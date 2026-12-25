// SPDX-License-Identifier: Apache-2.0
import { createSubscriber } from 'svelte/reactivity'
import { hostOf } from '@gladoffice/ui/frame-host'

/**
 * iOS and Android lay the keyboard over the page: no window, `max-height` query or `100%`
 * changes, only the page's visual viewport, and never that of the frame the editor runs in.
 */
const pageView = () => hostOf(window).view.visualViewport

const changed = createSubscriber((update) => {
  const view = pageView()
  // iOS also moves the visual viewport down the page
  for (const type of ['resize', 'scroll']) view?.addEventListener(type, update)
  window.addEventListener('resize', update)
  return () => {
    for (const type of ['resize', 'scroll']) view?.removeEventListener(type, update)
    window.removeEventListener('resize', update)
  }
})

/** what a phone's keyboard leaves of the editor's window */
export const seen = {
  get height(): number {
    return window.innerHeight - this.covered
  },
  /** px at the window's bottom that the keyboard covers */
  get covered(): number {
    changed()
    const view = pageView()
    if (!view) return 0
    // two fingers that zoom the page make the view smaller too, and its scale larger
    const end = view.scale > 1 ? view.height * view.scale : view.offsetTop + view.height
    const bottom = hostOf(window).offset().y + window.innerHeight
    // whole px: `innerHeight` is rounded, so without a keyboard they may differ by a part of one
    return Math.max(0, Math.floor(bottom - end))
  },
}
