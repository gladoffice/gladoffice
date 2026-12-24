// SPDX-License-Identifier: Apache-2.0
import { createSubscriber } from 'svelte/reactivity'

const resized = createSubscriber((update) => {
  const view = window.visualViewport
  view?.addEventListener('resize', update)
  window.addEventListener('resize', update)
  return () => {
    view?.removeEventListener('resize', update)
    window.removeEventListener('resize', update)
  }
})

/**
 * What a phone's keyboard leaves of the window. iOS and Android lay the keyboard over the page,
 * so the window, `max-height` queries and `100%` keep their height; only the visual viewport
 * tells. Two fingers that zoom the page make that one smaller too, and its scale larger.
 */
export const seen = {
  get height(): number {
    resized()
    const view = window.visualViewport
    return view ? view.height * view.scale : window.innerHeight
  },
  /** px at the window's bottom that the keyboard covers */
  get covered(): number {
    return Math.max(0, Math.round(document.documentElement.clientHeight - this.height))
  },
}
