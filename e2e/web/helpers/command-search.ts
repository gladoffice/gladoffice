// SPDX-License-Identifier: Apache-2.0
import { expect, type Locator, type Page } from '@playwright/test'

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

type SpotlightWindow = Window & { __spotlightSeen?: WeakMap<Element, string> }

/**
 * Record the spotlight before revealing a command (docs/spec/command-search.md, The
 * spotlight): it shows for about 2 s, less than a loaded machine takes for the checks a spec
 * makes before it looks, so every frame while a ring shows checks each element that carries
 * `data-spotlight` (in the page or a frame of it) and keeps the result for `expectSpotlight`:
 * its ring is drawn in the page around the editor's frame (the tab bar is under the scrim too),
 * its cut-out holds the element's box and nothing of the ring catches a click.
 */
export async function recordSpotlight(page: Page): Promise<void> {
  await page.evaluate(() => {
    const top = window as SpotlightWindow
    const first = !top.__spotlightSeen
    const seen = new WeakMap<Element, string>()
    top.__spotlightSeen = seen
    if (!first) return
    const check = (element: Element) => {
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
    }
    const spotlit = (document: Document): Element[] => [
      ...document.querySelectorAll('[data-spotlight]'),
      ...[...document.querySelectorAll('iframe')].flatMap((frame) => {
        try {
          return frame.contentDocument ? spotlit(frame.contentDocument) : []
        } catch {
          return []
        }
      }),
    ]
    const watch = () => {
      const map = top.__spotlightSeen!
      if (document.querySelector('.gladoffice-spotlight'))
        for (const element of spotlit(document))
          if (map.get(element) !== 'ok') map.set(element, check(element))
      requestAnimationFrame(watch)
    }
    watch()
  })
}

/** Check `recordSpotlight` saw the spotlight drawn over `target` while it showed. */
export async function expectSpotlight(target: Locator): Promise<void> {
  await expect
    .poll(() =>
      target.evaluate((element) => {
        let view = element.ownerDocument.defaultView!
        while (view.frameElement) view = view.frameElement.ownerDocument.defaultView!
        return (view as SpotlightWindow).__spotlightSeen?.get(element) ?? 'no spotlight'
      }),
    )
    .toBe('ok')
}
