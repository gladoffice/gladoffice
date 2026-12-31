// SPDX-License-Identifier: Apache-2.0
// Every PowerPoint write embeds the fonts the document's setting chooses (font-embedding.md)
// and the recorded talk (talk/narration.ts), and carries the document's Info (document-info.md; the same bytes when the file holds it).
import type { ArtboardDocument } from '../types'

type PptxWrite<T, R = T> = (doc: ArtboardDocument, left?: string[]) => Promise<R>

/**
 * `write` with the fonts and the Info. `onto`: it writes onto the PowerPoint file the deck was
 * opened from, whose properties stay unless they are rewritten, so a deck without Info clears
 * them; a fresh file has none to clear. `left` gets the families it could not embed.
 */
export const withFontsAndInfo =
  <T extends { bytes: Uint8Array }>(
    write: PptxWrite<T>,
    onto: boolean,
  ): PptxWrite<T, T & { recordingLosses?: string[] }> =>
  async (doc, left) => {
    let written: T & { recordingLosses?: string[] } = await write(doc)
    if (doc.recording)
      written = await (await import('../talk/narration')).withNarration(written, doc)
    if (doc.fonts) {
      const { pptxWithFonts } = await import('../fonts/embedding')
      written = { ...written, bytes: await pptxWithFonts(written.bytes, doc, left) }
    }
    if (!doc.info && !onto) return written
    const { writeInfoOffPage } = await import('./glad-package')
    return { ...written, bytes: await writeInfoOffPage(written.bytes, doc.info ?? {}) }
  }
