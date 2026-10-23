// SPDX-License-Identifier: Apache-2.0
/** What an import or export had to drop or approximate (docs/spec/music.md, Interchange). */
import type { Deviation, MusicDoc } from '../model'

export type InterchangeNote = Deviation

export interface ImportResult {
  doc: MusicDoc
  report: InterchangeNote[]
}
