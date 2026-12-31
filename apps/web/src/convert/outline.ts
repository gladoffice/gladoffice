// SPDX-License-Identifier: Apache-2.0
// A document's Markdown (docs/spec/conversions.md, 12) or a sheet's CSV (13) as a presentation,
// and either or a deck as a website or a video (14), for the runner.
import { outlineContent, outlineDeck } from '@gladoffice/artboard/agent/outline-content'
import { tableDeck } from '@gladoffice/artboard/agent/table-deck'
import { deckTurn, type DeckTurn } from '@gladoffice/artboard/agent/deck-turn'
import { readGlad, writeGlad } from '@gladoffice/artboard/export/glad-package'
import { parseCsv } from '@gladoffice/platform/table-records'
import { decodeText } from '@gladoffice/platform/text-legacy'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import { recipeWord } from './recipe-strings'

interface Deck {
  bytes: Uint8Array
  mimeType: string
  notes?: string[]
}

/** the document kind a target of the runner names; `glad` is the deck itself */
const turnOf = (target: string): DeckTurn | undefined =>
  target === 'site' || target === 'video' ? target : undefined

export async function deckTurned(deck: Uint8Array, target: string): Promise<Deck> {
  const doc = deckTurn(await readGlad(deck), turnOf(target))
  return { bytes: await writeGlad(doc), mimeType: GLAD_MIMETYPE }
}

export async function markdownToDeck(
  markdown: Uint8Array,
  name: string,
  target: string,
): Promise<Deck> {
  const to = turnOf(target)
  const outline = outlineContent(decodeText(markdown)?.text ?? '', name, to === 'site')
  if (!outline) throw new Error(recipeWord('noOutline'))
  return {
    bytes: await writeGlad(deckTurn(outlineDeck(outline), to)),
    mimeType: GLAD_MIMETYPE,
    ...(outline.pictures ? { notes: [recipeWord('picturesLeftOut')] } : {}),
  }
}

export async function csvToDeck(csv: Uint8Array, name: string): Promise<Deck> {
  const deck = tableDeck(parseCsv(decodeText(csv)?.text ?? ''), name)
  if (!deck) throw new Error(recipeWord('noNumbers'))
  return { bytes: await writeGlad(deck), mimeType: GLAD_MIMETYPE }
}
