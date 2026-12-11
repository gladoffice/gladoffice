// SPDX-License-Identifier: Apache-2.0
/** MusicXML import and export (docs/spec/music.md, Interchange › MusicXML). */
import { strToU8, zipSync } from 'fflate'
import type { MusicDoc } from '../model'
import type { ImportOptions, ImportResult, InterchangeNote } from './report'
import { musicXmlText, readXml } from './musicxml-xml'
import { importScore } from './musicxml-import'
import { exportScore } from './musicxml-export'

/** A score from MusicXML text (`.musicxml`, `.xml`) or compressed `.mxl` bytes. */
export async function importMusicXml(
  input: Uint8Array | string,
  options: ImportOptions = {},
): Promise<ImportResult> {
  return importScore(readXml(await musicXmlText(input)), options)
}

/** A score as MusicXML 4.0 partwise text, auto tracks written out as notes. */
export function exportMusicXml(doc: MusicDoc): { text: string; report: InterchangeNote[] } {
  return exportScore(doc)
}

const MXL_ROOT = 'score.musicxml'
const MXL_CONTAINER = `<?xml version="1.0" encoding="UTF-8"?>
<container><rootfiles><rootfile full-path="${MXL_ROOT}" media-type="application/vnd.recordare.musicxml+xml"/></rootfiles></container>
`

/** MusicXML text as a compressed `.mxl`; a fixed time keeps the same text the same bytes. */
export function mxlFile(
  text: string,
  { mtime = new Date('2026-12-11T00:00:00Z'), level = 9 }: { mtime?: Date; level?: 9 | 6 } = {},
): Uint8Array {
  return zipSync(
    { 'META-INF/container.xml': strToU8(MXL_CONTAINER), [MXL_ROOT]: strToU8(text) },
    { mtime, level },
  )
}
