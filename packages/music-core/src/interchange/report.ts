// SPDX-License-Identifier: Apache-2.0
/** What an import or export had to drop or approximate (docs/spec/music.md, Interchange). */
import type { MusicDoc } from '../model'

export interface InterchangeNote {
  kind: 'dropped' | 'approximated'
  /** the source part (import) or track (export), by name or id */
  part?: string
  /** 1-based measure number as the source writes it */
  measure?: number
  /** what, in plain English, e.g. "trill", "ppp as pp" */
  what: string
}

export interface ImportResult {
  doc: MusicDoc
  report: InterchangeNote[]
}
