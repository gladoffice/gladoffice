// SPDX-License-Identifier: Apache-2.0
/** ABC 2.1 import and export (docs/spec/music.md, Interchange › ABC). */
import type { MusicDoc } from '../model'
import type { ImportResult, InterchangeNote } from './report'
import { importAbcText, type AbcImportOptions } from './abc-import'
import { exportAbcText } from './abc-export'

export { abcTunes, type AbcImportOptions } from './abc-import'

/** A score from ABC text or UTF-8 bytes: the first tune, or the one with X: `options.tune`. */
export function importAbc(
  input: Uint8Array | string,
  options: AbcImportOptions = {},
): ImportResult {
  const text = typeof input === 'string' ? input : new TextDecoder('utf-8').decode(input)
  return importAbcText(text, options)
}

/** A score as one ABC 2.1 tune, every track a voice, auto tracks written out as notes. */
export function exportAbc(doc: MusicDoc): { text: string; report: InterchangeNote[] } {
  return exportAbcText(doc)
}
