// SPDX-License-Identifier: Apache-2.0
// Copied slides (docs/spec/editors.md, Slides rail): kept in this frame and shared with
// the other editor frames of the app (same origin), so a slide pastes into another deck.
import type { Page } from '../types'

export interface CopiedSlides {
  pages: Page[]
  /** the source deck's page size, to scale into a deck of another size */
  width: number
  height: number
}

let copied: CopiedSlides | null = null
const channel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('gladoffice-slides') : null
channel?.addEventListener('message', (e: MessageEvent<CopiedSlides>) => {
  if (e.data && Array.isArray(e.data.pages)) copied = e.data
})

export function copySlides(slides: CopiedSlides): void {
  copied = JSON.parse(JSON.stringify(slides)) as CopiedSlides
  try {
    channel?.postMessage(copied)
  } catch {
    // too large to share: it still pastes in this deck
  }
}

export const copiedSlides = (): CopiedSlides | null => copied
