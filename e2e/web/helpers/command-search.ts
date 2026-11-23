// SPDX-License-Identifier: Apache-2.0
import { expect, type Locator } from '@playwright/test'

type PulseWindow = Window & {
  __commandSearchPulses?: { elements: WeakSet<Element>; observer: MutationObserver }
}

/** Record the 1.5 s pulse before revealing a command, in the document of `inside`. */
export async function recordPulses(inside: Locator): Promise<void> {
  await inside.evaluate((element) => {
    const document = element.ownerDocument
    const view = document.defaultView as PulseWindow
    view.__commandSearchPulses?.observer.disconnect()
    const elements = new WeakSet<Element>()
    const observer = new MutationObserver((changes) => {
      for (const { target } of changes) {
        const shown = target as Element
        if (shown.classList.contains('gladoffice-command-search-pulse')) elements.add(shown)
      }
    })
    view.__commandSearchPulses = { elements, observer }
    observer.observe(document, { attributes: true, attributeFilter: ['class'], subtree: true })
  })
}

/** Check the recorded pulse on the target itself, which may be the label around a field. */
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
