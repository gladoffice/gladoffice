// SPDX-License-Identifier: Apache-2.0
// A deck as a website or as a video (docs/spec/conversions.md, 14), for the Convert page, the
// CLI and MCP. No AI, no browser.
import { deckSite } from '../site/deck-site'
import type { ArtboardDocument } from '../types'
import { deckVideo } from '../video/deck-video'

export const DECK_TURNS = ['site', 'video'] as const
export type DeckTurn = (typeof DECK_TURNS)[number]

/** `deck` as `to`, or itself without one; `notes`: with its speaker notes. */
export function deckTurn(deck: ArtboardDocument, to?: DeckTurn, notes = false): ArtboardDocument {
  if (!to) return deck
  return to === 'site' ? deckSite(deck, notes) : deckVideo(deck, notes)
}
