// SPDX-License-Identifier: Apache-2.0
import { editor } from '../../store/editorStore.svelte'

/** the canvas's page box, in client px */
export const pageShell = () =>
  document.querySelector<HTMLElement>('.artboard-viewport .artboard-page-shell')

/**
 * Where the canvas (`view`) and its page (`page`) stand on the screen, followed as the canvas pans,
 * zooms and resizes: what a kind's own editing over the canvas is placed by. Called as a component
 * starts.
 */
export function pageFrame() {
  let page = $state.raw<DOMRect | null>(null)
  let view = $state.raw<DOMRect | null>(null)
  const measure = () => {
    page = pageShell()?.getBoundingClientRect() ?? null
    view = document.querySelector('.artboard-viewport')?.getBoundingClientRect() ?? null
  }
  $effect(() => {
    void editor.zoom
    void editor.pan.x
    void editor.pan.y
    void editor.pageIndex
    measure()
  })
  $effect(() => {
    const viewport = document.querySelector<HTMLElement>('.artboard-viewport')
    const observer = new ResizeObserver(measure)
    if (viewport) observer.observe(viewport)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  })
  return {
    get page() {
      return page
    },
    get view() {
      return view
    },
  }
}
