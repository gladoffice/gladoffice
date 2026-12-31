// SPDX-License-Identifier: Apache-2.0
// A document's Markdown (docs/spec/conversions.md, 12) or a sheet's CSV (13) as a presentation,
// for the runner.
import { outlineContent, outlineDeck } from '@gladoffice/artboard/agent/outline-content'
import { tableDeck } from '@gladoffice/artboard/agent/table-deck'
import { writeGlad } from '@gladoffice/artboard/export/glad-package'
import { parseCsv } from '@gladoffice/platform/table-records'
import { decodeText } from '@gladoffice/platform/text-legacy'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import { recipeWord } from './recipe-strings'

interface Deck {
  bytes: Uint8Array
  mimeType: string
  notes?: string[]
}

export async function markdownToDeck(markdown: Uint8Array, name: string): Promise<Deck> {
  const outline = outlineContent(decodeText(markdown)?.text ?? '', name)
  if (!outline) throw new Error(recipeWord('noOutline'))
  return {
    bytes: await writeGlad(outlineDeck(outline)),
    mimeType: GLAD_MIMETYPE,
    ...(outline.pictures ? { notes: [recipeWord('picturesLeftOut')] } : {}),
  }
}

export async function csvToDeck(csv: Uint8Array, name: string): Promise<Deck> {
  const deck = tableDeck(parseCsv(decodeText(csv)?.text ?? ''), name)
  if (!deck) throw new Error(recipeWord('noNumbers'))
  return { bytes: await writeGlad(deck), mimeType: GLAD_MIMETYPE }
}
