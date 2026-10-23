// SPDX-License-Identifier: Apache-2.0
/** Standard MIDI File import and export (docs/spec/music.md, Interchange › MIDI). */
import type { MusicDoc } from '../model'
import type { ImportResult, InterchangeNote } from './report'

/** A score from a Standard MIDI File, type 0 or 1. */
export function importMidi(_bytes: Uint8Array, _options: { title?: string } = {}): ImportResult {
  throw new Error('MIDI import is not implemented yet')
}

/** A score as a type 1 Standard MIDI File, auto tracks written out as notes. */
export function exportMidi(_doc: MusicDoc): { bytes: Uint8Array; report: InterchangeNote[] } {
  throw new Error('MIDI export is not implemented yet')
}
