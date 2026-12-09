// SPDX-License-Identifier: Apache-2.0
// Copied slides (docs/spec/editors.md, Slides rail): kept in this frame and shared with
// the other editor frames of the app (same origin), so a slide pastes into another deck.
import { layoutsOf } from '../layouts/layouts'
import type { ArtboardDocument, Page, SlideLayout } from '../types'

export interface CopiedSlides {
  pages: Page[]
  /** the source deck's page size, to scale into a deck of another size */
  width: number
  height: number
  /** the source deck's id: its layout ids name its own layouts, not another deck's
   * (absent when an older frame of the app copied them) */
  deck?: string
  /** the source deck's layouts, by id and name (a paste maps them by name) */
  layouts?: Pick<SlideLayout, 'id' | 'name'>[]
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

/**
 * The layout of this deck a pasted slide is on. Layout ids belong to their deck (an
 * imported deck's are its part paths, which unrelated decks share): in its own deck a
 * slide keeps its layout; from another deck, Paste puts it on this deck's layout of the
 * same name, and Keep Source Formatting on none, as nothing here is its layout.
 */
export function pastedLayout(
  id: string | undefined,
  from: CopiedSlides,
  d: ArtboardDocument,
  mode: 'theme' | 'source',
): string | undefined {
  const ours = layoutsOf(d)
  if (from.deck === d.id) return ours.some((l) => l.id === id) ? id : undefined
  if (mode === 'source') return undefined
  const name = from.layouts?.find((l) => l.id === id)?.name
  if (name === undefined) return undefined
  const named = ours.filter((l) => l.name === name)
  return (named.find((l) => l.id === id) ?? named[0])?.id
}
