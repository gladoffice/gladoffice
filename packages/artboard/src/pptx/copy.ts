// SPDX-License-Identifier: Apache-2.0
// A translated copy of a deck that was opened from a PowerPoint file, as a .pptx of its own
// (docs/spec/translate-document.md).
import { toast } from '../components/overlays.svelte'
import { PPTX_MIME } from '../export/formats'
import { documentLosses, pptxLossNotice } from '../export/pptx-notice'
import { withFontsAndInfo } from '../export/pptx-write'
import type { ArtboardEditorContext, PptxImport } from '../mount-context'
import type { ArtboardDocument } from '../types'

export async function openPptxCopy(
  doc: ArtboardDocument,
  save: PptxImport['save'],
  openNew: NonNullable<ArtboardEditorContext['openNew']>,
): Promise<void> {
  const made = await withFontsAndInfo(save, true)(doc)
  const { dropMacros } = await import('@gladoffice/ooxml-repair')
  openNew({
    id: crypto.randomUUID(),
    name: `${doc.name}.pptx`,
    bytes: await dropMacros(made.bytes, { asDocument: true }),
    mimeType: PPTX_MIME,
    lastModified: Date.now(),
  })
  const losses = pptxLossNotice(
    made.skipped,
    made.effects,
    made.workbooks,
    documentLosses(doc, [], made.recordingLosses),
    false,
    made.pictures,
  )
  if (losses) toast(losses)
}
