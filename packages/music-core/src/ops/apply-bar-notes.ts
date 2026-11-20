// SPDX-License-Identifier: Apache-2.0
// `set_bar_notes` (docs/spec/music/format-ops.md, Op catalog): whole bars from the compact
// text music_read prints, through parseBarsText (../score-text-parse.ts).
import { MusicFileError, noteEventSchema, validateBarEvents } from '../file'
import {
  TICKS_PER_QUARTER,
  rests,
  VOICE_NUMBERS,
  voiceEvents,
  voicesIn,
  type MusicDoc,
  type NoteEvent,
} from '../model'
import { BarTextError, noteWords, parseBarsText, splitBars } from '../score-text-parse'
import { units } from '../voice-edit'
import { rejected } from './catalog'
import type { MusicOp } from './schemas'
import { contextOf, findSection, findTrack, voiceList } from './helpers'

type SetBarNotes = Extract<MusicOp, { op: 'set_bar_notes' }>

const beats = (ticks: number) => {
  const n = Math.round((ticks / TICKS_PER_QUARTER) * 1000) / 1000
  return `${n} beat${n === 1 ? '' : 's'}`
}

export function setBarNotes(doc: MusicDoc, op: SetBarNotes): string {
  const fail = (message: string) => rejected(`notes, ${message}`, op.op)
  const section = findSection(doc, op.section)
  const track = findTrack(doc, op.track, 'notes')
  let bars: NoteEvent[][]
  try {
    bars = parseBarsText(op.notes)
  } catch (err) {
    if (!(err instanceof BarTextError)) throw err
    // the text's bar numbers counted from the op's bar
    throw fail(err.message.replace(/^bar \d+/, `bar ${op.bar + err.bar - 1}`))
  }
  const last = op.bar + bars.length - 1
  if (last > section.bars.length)
    throw fail(
      `bar ${op.bar}: section ${section.id} has ${section.bars.length} bars, and the text's ${bars.length} bars from bar ${op.bar} run to bar ${last}; add bars first (add_bar) or shorten the text`,
    )
  const texts = splitBars(op.notes)
  bars.forEach((events, i) => {
    const b = op.bar + i
    events.forEach((event, n) => {
      if (op.voice && event.voice)
        throw fail(
          `bar ${b} note ${n + 1}: expected no voice mark (the op writes voice ${op.voice}), got "v${event.voice}"`,
        )
      const checked = noteEventSchema.safeParse(event)
      if (!checked.success) {
        const issue = checked.error.issues[0]!
        throw fail(
          `bar ${b} note ${n + 1}: expected a valid ${issue.path.join('.') || 'note'}, got ${JSON.stringify(event[issue.path[0] as keyof NoteEvent])} (${issue.message})`,
        )
      }
    })
    const { ticks } = contextOf(doc, section, b)
    const notes = noteWords(texts[i] ?? '')
    const filled = new Map<number, NoteEvent[]>()
    for (const voice of voicesIn(events)) {
      const own = voiceEvents(events, voice)
      let at = 0
      for (const unit of units(own)) {
        if (at + unit.ticks > ticks) {
          const first = own.slice(unit.from, unit.to).find((e) => !e.grace)!
          const word = notes[events.indexOf(first)] ?? 'the note'
          throw fail(
            `bar ${b}: ${word} needs ${beats(unit.ticks)}, ${beats(ticks - at)} ${ticks - at === TICKS_PER_QUARTER ? 'is' : 'are'} free (the bar holds ${beats(ticks)}${voice > 1 ? `; voice ${voice}` : ''})`,
          )
        }
        at += unit.ticks
      }
      // a short voice ends in rests; grace notes after its last note stay
      filled.set(voice, at < ticks ? [...own, ...rests(ticks - at)] : own)
    }
    const bar = section.bars[b - 1]!
    if (op.voice) voiceList(doc, section, b, track, op.voice).save(filled.get(1)!)
    else bar.notes[track.id] = VOICE_NUMBERS.flatMap((v) => filled.get(v) ?? [])
    try {
      validateBarEvents(bar.notes[track.id]!, 'notes')
    } catch (err) {
      if (!(err instanceof MusicFileError)) throw err
      const at = /^notes\[(\d+)\]/.exec(err.path)
      throw fail(
        `bar ${b}${at ? ` event ${Number(at[1]) + 1}` : ''}: ${err.message.slice(err.path.length + 2)}`,
      )
    }
  })
  const count = bars.reduce((n, events) => n + events.length, 0)
  return `${section.name} ${bars.length > 1 ? `bars ${op.bar}-${last}` : `bar ${op.bar}`} of ${track.id}${op.voice ? ` voice ${op.voice}` : ''}: ${count} events written`
}
