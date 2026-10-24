// SPDX-License-Identifier: Apache-2.0
/** MusicXML import and export (docs/spec/music.md, Interchange › MusicXML). */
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
