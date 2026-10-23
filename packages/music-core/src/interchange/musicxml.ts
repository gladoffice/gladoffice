// SPDX-License-Identifier: Apache-2.0
/** MusicXML import and export (docs/spec/music.md, Interchange › MusicXML). */
import type { MusicDoc } from '../model'
import type { ImportResult, InterchangeNote } from './report'

/** A score from MusicXML text (`.musicxml`, `.xml`) or compressed `.mxl` bytes. */
export async function importMusicXml(
  _input: Uint8Array | string,
  _options: { title?: string } = {},
): Promise<ImportResult> {
  throw new Error('MusicXML import is not implemented yet')
}

/** A score as MusicXML 4.0 partwise text, auto tracks written out as notes. */
export function exportMusicXml(_doc: MusicDoc): { text: string; report: InterchangeNote[] } {
  throw new Error('MusicXML export is not implemented yet')
}
