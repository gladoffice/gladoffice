// SPDX-License-Identifier: Apache-2.0
// `setBarNotes` (docs/spec/music/format-ops.md, Op catalog): whole bars in the file's event
// grammar, the text music_read prints, read with readEvents (../file-text.ts).
import { MusicFileError, noteEventSchema, validateBarEvents } from '../file'
import { Grammar, readEvents } from '../file-text'
import {
  TICKS_PER_QUARTER,
  rests,
  sectionContexts,
  VOICE_NUMBERS,
  voiceEvents,
  voicesIn,
  type MusicDoc,
  type NoteEvent,
} from '../model'
import { units } from '../voice-edit'
import { rejected } from './catalog'
import type { MusicOp } from './schemas'
import { findSection, findTrack, voiceList } from './helpers'

type SetBarNotes = Extract<MusicOp, { op: 'setBarNotes' }>

const VOICE_SEGMENT = /^v[2-8]:$/

/**
 * A text's bars as their tokens: `|` between bars and spaces between tokens, neither
 * inside braced text (`{a | b}`, with `\}` and `\\` escaped there).
 */
function barTokens(text: string): string[][] {
  const bars: string[][] = [[]]
  let token = ''
  const end = () => {
    if (token) bars.at(-1)!.push(token)
    token = ''
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '{') {
      // to the closing brace; an unclosed one is left for readEvents to refuse
      let j = i + 1
      while (j < text.length && text[j] !== '}') j += text[j] === '\\' ? 2 : 1
      token += text.slice(i, j + 1)
      i = j
    } else if (c === '|') {
      end()
      bars.push([])
    } else if (/\s/.test(c)) end()
    else token += c
  }
  end()
  return bars
}

const beats = (ticks: number) => {
  const n = Math.round((ticks / TICKS_PER_QUARTER) * 1000) / 1000
  return `${n} beat${n === 1 ? '' : 's'}`
}

export function setBarNotes(doc: MusicDoc, op: SetBarNotes): string {
  const fail = (message: string) => rejected(`notes, ${message}`, op.op)
  const section = findSection(doc, op.section)
  const track = findTrack(doc, op.track, 'notes')
  const contexts = sectionContexts(doc, section)
  const texts = barTokens(op.notes)
  // the text's bar numbers counted from the op's bar
  const bars = texts.map((tokens, i) => {
    const b = op.bar + i
    if (!tokens.length) throw fail(`bar ${b}: an empty bar; write rests such as r/1`)
    const segment = op.voice ? tokens.find((t) => VOICE_SEGMENT.test(t)) : undefined
    if (segment)
      throw fail(
        `bar ${b}: "${segment}" starts another voice, and the op writes voice ${op.voice} only; leave out voice, or write that voice in its own op`,
      )
    try {
      return readEvents(tokens.join(' '), contexts[b - 1]?.key)
    } catch (err) {
      if (!(err instanceof Grammar)) throw err
      throw fail(`bar ${b}: ${err.message}`)
    }
  })
  const last = op.bar + bars.length - 1
  if (last > section.bars.length)
    throw fail(
      `bar ${op.bar}: section ${section.id} has ${section.bars.length} bars, and the text's ${bars.length} bars from bar ${op.bar} run to bar ${last}; add bars first (addBar) or shorten the text`,
    )
  bars.forEach((events, i) => {
    const b = op.bar + i
    events.forEach((event, n) => {
      const checked = noteEventSchema.safeParse(event)
      if (!checked.success) {
        const issue = checked.error.issues[0]!
        throw fail(
          `bar ${b} note ${n + 1}: expected a valid ${issue.path.join('.') || 'note'}, got ${JSON.stringify(event[issue.path[0] as keyof NoteEvent])} (${issue.message})`,
        )
      }
    })
    const { ticks } = contexts[b - 1]!
    // each event's token, without its marks, in the order readEvents read them
    const words = texts[i]!.filter((t) => !VOICE_SEGMENT.test(t)).map((t) => t.split(';')[0]!)
    const filled = new Map<number, NoteEvent[]>()
    for (const voice of voicesIn(events)) {
      const own = voiceEvents(events, voice)
      let at = 0
      for (const unit of units(own)) {
        if (at + unit.ticks > ticks) {
          const first = own.slice(unit.from, unit.to).find((e) => !e.grace)!
          const word = words[events.indexOf(first)] ?? 'the note'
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
      validateBarEvents(bar.notes[track.id]!, 'notes', Object.keys(doc.lyrics?.versions ?? {}))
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
