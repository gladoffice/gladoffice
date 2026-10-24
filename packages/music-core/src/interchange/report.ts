// SPDX-License-Identifier: Apache-2.0
/** What an import or export had to drop or approximate (docs/spec/music.md, Interchange). */
import type { Deviation, MusicDoc } from '../model'
import type { MixNote } from './import-mix'

export type InterchangeNote = Deviation

export interface ImportResult {
  doc: MusicDoc
  report: InterchangeNote[]
  /** the default mix the import set, per track: information, not deviations */
  mix: MixNote[]
}

export interface ImportOptions {
  title?: string
  /** false keeps every track centred and dry (default true: Default import mix) */
  defaultMix?: boolean
}
