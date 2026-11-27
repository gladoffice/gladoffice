// SPDX-License-Identifier: Apache-2.0
import { expect, type Locator } from '@playwright/test'

type PulseWindow = Window & {
  __commandSearchPulses?: { elements: WeakSet<Element>; observer: MutationObserver }
}

/**
 * Record the 2 s spotlight (docs/spec/command-search.md, The spotlight) before revealing a
 * command, in the document of `inside`: each element that gets `data-spotlight`.
 */
export async function recordPulses(inside: Locator): Promise<void> {
  await inside.evaluate((element) => {
    const document = element.ownerDocument
    const view = document.defaultView as PulseWindow
    view.__commandSearchPulses?.observer.disconnect()
    const elements = new WeakSet<Element>()
    const observer = new MutationObserver((changes) => {
      for (const { target } of changes) {
        const shown = target as Element
        if (shown.hasAttribute('data-spotlight')) elements.add(shown)
      }
    })
    view.__commandSearchPulses = { elements, observer }
    observer.observe(document, {
      attributes: true,
      attributeFilter: ['data-spotlight'],
      subtree: true,
    })
  })
}

/** Check the recorded spotlight on the target itself, which may be the label around a field. */
export async function expectPulse(target: Locator): Promise<void> {
  await expect
    .poll(() =>
      target.evaluate((element) => {
        const view = element.ownerDocument.defaultView as PulseWindow
        return view.__commandSearchPulses?.elements.has(element)
      }),
    )
    .toBe(true)
}

/**
 * Check the spotlight is drawn over `target` (in the page around its editor's frame): its ring is in the top layer, its cut-out holds
 * the target's box and nothing of the ring catches a click.
 */
export async function expectSpotlight(target: Locator): Promise<void> {
  await expect
    .poll(() =>
      target.evaluate((element) => {
        // drawn in the page around the editor's frame (the tab bar is under the scrim too)
        let x = 0
        let y = 0
        let view = element.ownerDocument.defaultView!
        for (let frame = view.frameElement; frame; frame = view.frameElement) {
          const at = frame.getBoundingClientRect()
          x += at.left + frame.clientLeft
          y += at.top + frame.clientTop
          view = frame.ownerDocument.defaultView!
        }
        const ring = view.document.querySelector<HTMLElement>('.gladoffice-spotlight')
        if (!ring) return 'no spotlight'
        const inner = element.getBoundingClientRect()
        const box = new DOMRect(inner.left + x, inner.top + y, inner.width, inner.height)
        const cut = ring.getBoundingClientRect()
        const style = getComputedStyle(ring)
        if (style.pointerEvents !== 'none') return 'takes pointer events'
        if (!style.boxShadow.includes('rgba(0, 0, 0, 0.45)')) return `scrim ${style.boxShadow}`
        const inside =
          cut.left <= box.left + 1 &&
          cut.top <= box.top + 1 &&
          cut.right >= box.right - 1 &&
          cut.bottom >= box.bottom - 1
        return inside ? 'ok' : 'cut-out misses the target'
      }),
    )
    .toBe('ok')
}
