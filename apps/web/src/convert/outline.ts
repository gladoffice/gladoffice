// SPDX-License-Identifier: Apache-2.0
// A document's Markdown as a presentation (docs/spec/conversions.md, 12), for the runner.
import { outlineContent, outlineDeck } from '@gladoffice/artboard/agent/outline-content'
import { writeGlad } from '@gladoffice/artboard/export/glad-package'
import { decodeText } from '@gladoffice/platform/text-legacy'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import { recipeWord } from './recipe-strings'

export async function markdownToDeck(markdown: Uint8Array, name: string) {
  const outline = outlineContent(decodeText(markdown)?.text ?? '', name)
  if (!outline) throw new Error(recipeWord('noOutline'))
  return {
    bytes: await writeGlad(outlineDeck(outline)),
    mimeType: GLAD_MIMETYPE,
    ...(outline.pictures ? { notes: [recipeWord('picturesLeftOut')] } : {}),
  }
}
