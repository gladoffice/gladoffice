// SPDX-License-Identifier: Apache-2.0
/**
 * Font embedding in Docs (docs/spec/font-embedding.md, sections 1, 2 and 5): the opened
 * file's setting and its embedded faces (`stored`), the list for Save As and Document
 * properties, and the save's embedding pass. Loaded on use: by a save and by the list,
 * never by a first open; the status logic and the subsetter load only when fonts embed.
 */
import type { ParsedDocFull } from '@gladoffice/docx-engine'
import type {
  FontEmbedSetting,
  FontEmbedState,
  KeptFamily,
  StoredFace,
} from '@gladoffice/platform/font-embed'
import { embedDocxFonts, readDocxFontEmbedding } from '@gladoffice/docs-core/font-embed/docx'
import { docxFontScan } from '@gladoffice/docs-core/font-embed/docx-font-uses'
import { docxFontUses } from '@gladoffice/docs-core/font-embed/docx-font-uses'
import { checkMissingFonts } from '@gladoffice/docs-core/font-check'
import { unzipSync } from 'fflate'

export interface OpenedFontEmbedding {
  setting: FontEmbedSetting
  stored: StoredFace[]
}

const opened = new WeakMap<ParsedDocFull, OpenedFontEmbedding>()

/** The setting and faces of the file as it was opened, read once per document. */
export function openedFontEmbedding(parsed: ParsedDocFull): OpenedFontEmbedding {
  let state = opened.get(parsed)
  if (!state) {
    state = readDocxFontEmbedding(parsed.internal.originalBytes)
    opened.set(parsed, state)
  }
  return state
}

/** The status logic and the faces (the desktop app's font reader is their default). */
const fontCode = () => import('@gladoffice/fonts/embed')

const scanOf = (docx: Uint8Array, stored: readonly StoredFace[]) =>
  docxFontScan(
    unzipSync(docx),
    stored.map((face) => face.family),
  )

/** The list's rows for `docx` (the document as it would save) and the setting in force. */
export async function docsFontEmbedState(
  docx: Uint8Array,
  parsed: ParsedDocFull,
  chosen: FontEmbedSetting | null,
): Promise<FontEmbedState> {
  const { setting, stored } = openedFontEmbedding(parsed)
  const { fontEmbedRows } = await fontCode()
  const rows = await fontEmbedRows(scanOf(docx, stored).uses, stored)
  // a family drawn in another face names the face Docs' fallback chain finds (section 10)
  const standIns = new Map(
    checkMissingFonts(
      rows
        .filter((row) => row.status === 'missing' || row.status === 'metric-only')
        .map((row) => row.family),
    ).map((font) => [font.name, font.substitute]),
  )
  return {
    rows: rows.map((row) => {
      const standIn = standIns.get(row.family)
      return standIn ? { ...row, standIn } : row
    }),
    setting: chosen ?? setting,
  }
}

/**
 * The save's last step: `docx` with the faces the setting in force embeds (the session's
 * choice, else the file's own). A document that neither embeds nor embedded anything is
 * returned at once, without loading the font code.
 */
export async function applyDocsFontEmbedding(
  docx: Uint8Array,
  parsed: ParsedDocFull,
  chosen: FontEmbedSetting | null,
  fontEmbedding?: OpenedFontEmbedding,
): Promise<{ bytes: Uint8Array; kept: KeptFamily[] }> {
  if (fontEmbedding) opened.set(parsed, fontEmbedding)
  const { setting: own, stored } = openedFontEmbedding(parsed)
  const setting = chosen ?? own
  if (!setting.embed && stored.length === 0) return { bytes: docx, kept: [] }
  if (!setting.embed) return { bytes: await embedDocxFonts(docx, [], setting), kept: [] }
  // one walk of the runs gives the faces' characters and the font table's charsets
  const scan = scanOf(docx, stored)
  const { embedFaces } = await fontCode()
  const { faces, kept } = await embedFaces(scan.uses, stored, setting)
  return { bytes: await embedDocxFonts(docx, faces, setting, scan.charsets), kept }
}
