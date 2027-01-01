// SPDX-License-Identifier: Apache-2.0
import { hasClefs } from './clefs'
import { hasCurves } from './curves'
import { CURVE_MINOR, VOICE_MINOR } from './file-version'
import type { MusicDoc } from './model'
import { hasTabs } from './tab'

/** Whether a bar or note keeps a MusicXML element (2.1: Kept MusicXML elements). */
export const keepsXml = (doc: MusicDoc) =>
  doc.sections.some((s) =>
    s.bars.some((b) => b.extra || Object.values(b.notes).some((es) => es.some((e) => e.extra))),
  )

/** Whether the song uses what 2.2 added. */
export const needsCurveMinor = (doc: MusicDoc) =>
  hasCurves(doc) ||
  hasClefs(doc) ||
  hasTabs(doc) ||
  !!doc.global.fills ||
  doc.tracks.some((t) => t.transpose)

/** The lowest version that holds the song, as the file writes it (format-ops.md, Versions). */
export function lowestMinor(doc: MusicDoc): { minor?: number } {
  if (needsCurveMinor(doc)) return { minor: CURVE_MINOR }
  const kept = doc.lyrics || doc.reference || doc.tracks.some((t) => t.instrument.voice || t.part)
  return kept || keepsXml(doc) ? { minor: VOICE_MINOR } : {}
}
