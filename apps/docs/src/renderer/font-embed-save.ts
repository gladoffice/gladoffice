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
import { docxFontUses } from '@gladoffice/docs-core/font-embed/docx-font-uses'
import { desktopFontReader } from '@gladoffice/platform'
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

let nativeReaderSet = false
/** The status logic and the faces, with the desktop app's font reader given to them once. */
async function fontCode() {
  const [embed, device] = await Promise.all([
    import('@gladoffice/fonts/embed'),
    import('@gladoffice/fonts/device'),
  ])
  if (!nativeReaderSet) {
    nativeReaderSet = true
    const reader = desktopFontReader()
    if (reader) device.setNativeFontReader(reader)
  }
  return embed
}

const usesOf = (docx: Uint8Array, stored: readonly StoredFace[]) =>
  docxFontUses(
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
  return { rows: await fontEmbedRows(usesOf(docx, stored), stored), setting: chosen ?? setting }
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
): Promise<{ bytes: Uint8Array; kept: KeptFamily[] }> {
  const { setting: own, stored } = openedFontEmbedding(parsed)
  const setting = chosen ?? own
  if (!setting.embed && stored.length === 0) return { bytes: docx, kept: [] }
  const { embedFaces } = await fontCode()
  const { faces, kept } = setting.embed
    ? await embedFaces(usesOf(docx, stored), stored, setting)
    : { faces: [], kept: [] }
  return { bytes: await embedDocxFonts(docx, faces, setting), kept }
}
