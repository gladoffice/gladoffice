// SPDX-License-Identifier: Apache-2.0
/** `respellNotes` (docs/spec/music/format-ops.md, Respelling). */
import { respell } from '../context-spelling'
import { DRUM_PRESETS, notesTracks, type MusicDoc } from '../model'
import { rejected } from './catalog'
import { findBar, findSection, findTrack } from './helpers'
import type { MusicOp } from './schemas'

export function respellNotes(doc: MusicDoc, op: Extract<MusicOp, { op: 'respellNotes' }>): string {
  if (op.section === undefined && (op.bar ?? op.toBar) !== undefined)
    throw rejected('bar and toBar need a section', op.op)
  const named = op.track === undefined ? undefined : findTrack(doc, op.track, 'notes').id
  const tracks = notesTracks(doc)
    .filter((t) => !DRUM_PRESETS.includes(t.instrument.preset))
    .map((t) => t.id)
  let changed = 0
  for (const section of op.section === undefined ? doc.sections : [findSection(doc, op.section)]) {
    const from = op.bar ?? 1
    const to = op.toBar ?? op.bar ?? section.bars.length
    findBar(section, from)
    findBar(section, to)
    if (to < from) throw rejected(`toBar ${to} is before bar ${from}`, op.op)
    changed += respell(doc, section, tracks, {
      from,
      to,
      ...(op.byKey ? { byKey: true } : {}),
      only: (track, voice) =>
        (named === undefined || track === named) && (op.voice === undefined || voice === op.voice),
    })
  }
  return `${changed} events respelled`
}
