// SPDX-License-Identifier: Apache-2.0
// Applying the note, tuplet, grace, expression, bar and chord ops (../ops.ts).
import { OpError } from '@gladoffice/platform/op-catalog'
import {
  ornamentNeeds,
  ARTICULATIONS,
  DURATION_BASES,
  TICKS_PER_WHOLE,
  barTicks,
  durationTicks,
  eventPitches,
  fillTicks,
  tupletGroupAt,
  tupletTicks,
  validDuration,
  voicesIn,
  type Bar,
  type MusicDoc,
  type NoteEvent,
  type VoiceNo,
} from '../model'
import {
  isChordSymbol,
  ornamentNeighbor,
  keyName,
  normalizeChordSymbol,
  parseKey,
  pitchName,
} from '../theory'
import { setStrings, stringsFor, tabOf, trackTab } from '../tab'
import type { MusicOp } from './schemas'
import { rejected } from './catalog'
import {
  findSection,
  findBar,
  findTrack,
  contextOf,
  voiceList,
  checkNote,
  setDuration,
  insertEvent,
  parseDuration,
  resolvePitch,
  barKey,
  describeDuration,
  checkMidi,
  toRest,
  chordParts,
  setChordParts,
  movePitches,
  nameEvent,
  nudgePitch,
  steppedNames,
  changeKey,
} from './helpers'

/** Note, tuplet, grace, expression, bar and chord ops. */
export function applyNoteOp(
  doc: MusicDoc,
  op: Extract<
    MusicOp,
    {
      op:
        | 'setNote'
        | 'insertNote'
        | 'deleteNote'
        | 'transpose'
        | 'addTuplet'
        | 'removeTuplet'
        | 'insertGrace'
        | 'deleteVoice'
        | 'setExpression'
        | 'setBar'
        | 'setChord'
    }
  >,
): string {
  switch (op.op) {
    case 'setNote': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      const { events } = list
      checkNote(events, op.note)
      const event = events[op.note - 1]!
      const was = chordParts(event)
      const allTied = event.tie === true
      if (op.pitch !== undefined) {
        if (op.pitch === null) {
          if (event.grace)
            throw rejected('a grace note is not a rest; deleteNote removes it', op.op)
          toRest(event)
        } else {
          event.pitch = resolvePitch(op.pitch, op.op)
          checkMidi(event.pitch, op.op)
        }
      }
      if (op.chord !== undefined) {
        const chord = (op.chord ?? []).map((p) => resolvePitch(p, op.op))
        chord.forEach((p) => checkMidi(p, op.op))
        if (chord.length && event.pitch === null) throw rejected('a rest has no chord', op.op)
        if (chord.length) event.chord = [...new Set(chord)].sort((x, y) => x - y)
        else delete event.chord
      }
      if (event.pitch !== null && (op.pitch !== undefined || op.chord !== undefined)) {
        // each pitch keeps its velocity and tie; a new one takes the note's
        const part = (pitch: number, from = was.find((p) => p.pitch === pitch)) =>
          from ? { ...from, pitch } : { pitch, vel: event.vel, tie: allTied }
        const chord = (event.chord ?? []).map((p) => part(p))
        setChordParts(event, part(event.pitch, was[0]), chord)
      }
      if (op.blend !== undefined) {
        if (op.blend && (!event.chord || event.grace))
          throw rejected('only a chord can blend: give the note more pitches with chord', op.op)
        if (op.blend) {
          event.blend = true
          // a blended chord sounds at one velocity
          delete event.chordVel
        } else delete event.blend
      }
      if (op.vel !== undefined) event.vel = op.vel
      if (op.strings !== undefined) {
        const pitches = eventPitches(event)
        const strings = op.strings ?? []
        const tab = tabOf(track)
        if (!tab) throw rejected('the track has no tablature: setTrackTab adds it', op.op)
        if (op.strings && strings.length !== pitches.length)
          throw rejected(`strings has one number per pitch, here ${pitches.length}`, op.op)
        // `event` is a copy until it is saved, and the tablature goes by the score's own notes
        list.save()
        const notes = trackTab(doc, track).get(event)
        strings.forEach((s, i) => {
          if (!s) return
          if (notes?.[i]?.tied)
            throw rejected(
              'a held note keeps the string of the note it is tied from: choose it there',
              op.op,
            )
          if (strings.indexOf(s) !== i)
            throw rejected(`string ${s} cannot play two notes of one chord`, op.op)
          const on = stringsFor(tab, pitches[i]!)
          if (!on.includes(s))
            throw rejected(
              `string ${s} cannot play ${pitchName(pitches[i]!, barKey(list.context))} (${on.length ? `strings ${on.join(', ')} can` : 'no string can'})`,
              op.op,
            )
        })
        setStrings(event, strings)
      }
      if (op.tie !== undefined) {
        if (op.tie && event.pitch === null) throw rejected('a rest cannot be tied', op.op)
        if (op.tie && event.grace) throw rejected('a grace note cannot be tied', op.op)
        if (op.tie) event.tie = true
        else delete event.tie
      }
      if (op.dur !== undefined) {
        const next = parseDuration(op.dur)
        if (!validDuration(next))
          throw rejected(
            'one dot is allowed on whole to 32nd notes, two dots on whole to 16th',
            op.op,
          )
        setDuration(events, op.note - 1, next, list.ticks)
      }
      const key = barKey(list.context)
      nameEvent(event, key, [op.pitch, ...(op.chord ?? [])])
      list.save()
      const what = event.pitch === null ? 'rest' : pitchName(event.pitch, key, event.spelled)
      return `${section.name} bar ${op.bar} note ${op.note}: ${what}, ${describeDuration(event.dur)}`
    }
    case 'insertNote': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const next = parseDuration(op.dur)
      if (!validDuration(next))
        throw rejected(
          'one dot is allowed on whole to 32nd notes, two dots on whole to 16th',
          op.op,
        )
      const value = op.pitch === null ? null : resolvePitch(op.pitch, op.op)
      if (value !== null) checkMidi(value, op.op)
      const key = barKey(list.context)
      const event: NoteEvent = { pitch: value, dur: next }
      nameEvent(event, key, [op.pitch])
      list.save(insertEvent(list.events, op.note - 1, event, list.ticks))
      return `${section.name} bar ${op.bar}: inserted ${value === null ? 'a rest' : pitchName(value, key, event.spelled)} before note ${op.note}`
    }
    case 'deleteNote': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const event = list.events[op.note - 1]!
      if (op.pitch !== undefined) {
        const parts = chordParts(event)
        const gone = resolvePitch(op.pitch, op.op)
        const at = parts.findIndex((p) => p.pitch === gone)
        if (at < 0) throw rejected(`note ${op.note} has no pitch ${gone}`, op.op)
        if (parts.length > 1) {
          const left = parts.filter((_, i) => i !== at)
          const main = at === 0 ? left.reduce((a, b) => (b.pitch < a.pitch ? b : a)) : left[0]!
          setChordParts(
            event,
            main,
            left.filter((p) => p !== main),
          )
          // the removed pitch's kept elements go with it (score-model.md, Kept MusicXML elements)
          event.extra = event.extra?.filter((x) => x.pitch !== gone)
          if (!event.extra?.length) delete event.extra
          list.save()
          return `${section.name} bar ${op.bar} note ${op.note}: ${pitchName(gone, barKey(list.context))} removed from the chord`
        }
      }
      if (event.grace) {
        list.events.splice(op.note - 1, 1)
        list.save()
        return `${section.name} bar ${op.bar}: grace note ${op.note} removed`
      }
      toRest(event)
      list.save()
      return `${section.name} bar ${op.bar} note ${op.note}: rest`
    }
    case 'transpose': {
      if ((op.steps === undefined) === (op.semitones === undefined))
        throw rejected('give either steps or semitones', op.op)
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const first = op.bar ?? 1
      const last = op.toBar ?? (op.bar === undefined ? section.bars.length : first)
      findBar(section, first)
      findBar(section, last)
      if (last < first) throw rejected(`toBar ${last} is before bar ${first}`, op.op)
      let moved = 0
      for (let b = first; b <= last; b++) {
        const bar = section.bars[b - 1]!
        const written = bar.notes[track.id]
        if (!written) continue
        const voices: VoiceNo[] = op.voice ? [op.voice] : voicesIn(written)
        for (const voice of voices) {
          const list = voiceList(doc, section, b, track, voice)
          const { events } = list
          const key = barKey(list.context)
          const from = b === first && op.note ? op.note : 1
          const to = b === last && op.toNote ? op.toNote : events.length
          if (b === first && op.note) checkNote(events, op.note)
          for (let i = from; i <= Math.min(to, events.length); i++) {
            const event = events[i - 1]!
            if (event.pitch === null) continue
            const move = (p: number) => {
              const q = nudgePitch(p, op, key, event.spelled)
              if (q < 0 || q > 127)
                throw new OpError(
                  `bar ${b} note ${i} would move to ${q}, outside MIDI 0-127`,
                  'out_of_range',
                )
              return q
            }
            const names = steppedNames(event, key, op.steps)
            movePitches(event, move)
            nameEvent(event, key, names)
            moved++
          }
          list.save()
        }
      }
      const by = op.steps !== undefined ? `${op.steps} steps` : `${op.semitones} semitones`
      return `${section.name}: ${moved} notes moved ${by}`
    }
    case 'addTuplet': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      const { events } = list
      checkNote(events, op.note)
      const index = op.note - 1
      const event = events[index]!
      if (event.grace) throw rejected('a grace note cannot start a tuplet', op.op)
      if (tupletGroupAt(events, index)) throw rejected('the event is in a tuplet already', op.op)
      const n = op.n ?? 3
      const m = op.m ?? (n === 2 ? 3 : 2 ** Math.floor(Math.log2(n - 1)))
      if (n === m) throw rejected('n and m must differ', op.op)
      const unitTicks = durationTicks(event.dur) / m
      const unit = DURATION_BASES.find((base) => TICKS_PER_WHOLE / base === unitTicks)
      if (!unit)
        throw rejected(
          `a ${describeDuration(event.dur)} does not divide into ${m} plain notes`,
          op.op,
        )
      const { tie: _tie, ...first } = event
      events.splice(
        index,
        1,
        { ...first, dur: { base: unit }, tuplet: { n, m, unit } },
        ...Array.from({ length: n - 1 }, () => ({ pitch: null, dur: { base: unit } })),
      )
      list.save()
      return `${section.name} bar ${op.bar} note ${op.note}: ${n} in the time of ${m}`
    }
    case 'removeTuplet': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      const { events } = list
      checkNote(events, op.note)
      const group = tupletGroupAt(events, op.note - 1)
      if (!group || events[op.note - 1]!.grace)
        throw rejected(`note ${op.note} is not in a tuplet`, op.op)
      const { tuplet: _tuplet, tie: _tie, ...head } = events[group.first]!
      const [first, ...others] = fillTicks(tupletTicks(group.tuplet))
      events.splice(
        group.first,
        group.last - group.first + 1,
        { ...head, dur: first! },
        ...others.map((dur) => ({ pitch: null, dur })),
      )
      list.save()
      return `${section.name} bar ${op.bar}: tuplet removed`
    }
    case 'insertGrace': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const value = resolvePitch(op.pitch, op.op)
      checkMidi(value, op.op)
      const written = parseDuration(op.dur ?? '8')
      if (!validDuration(written))
        throw rejected(
          'one dot is allowed on whole to 32nd notes, two dots on whole to 16th',
          op.op,
        )
      const grace = op.kind ?? 'acciaccatura'
      const key = barKey(list.context)
      const event: NoteEvent = { pitch: value, dur: written, grace }
      nameEvent(event, key, [op.pitch])
      list.events.splice(op.note - 1, 0, event)
      list.save()
      return `${section.name} bar ${op.bar}: ${grace} ${pitchName(value, key, event.spelled)} before note ${op.note}`
    }
    case 'deleteVoice': {
      const section = findSection(doc, op.section)
      const bar = findBar(section, op.bar)
      const track = findTrack(doc, op.track, 'notes')
      const voice = op.voice ?? 2
      const events = bar.notes[track.id]
      if (!events?.some((e) => e.voice === voice))
        return `${section.name} bar ${op.bar}: no voice ${voice}`
      bar.notes[track.id] = events.filter((e) => e.voice !== voice)
      return `${section.name} bar ${op.bar}: voice ${voice} removed`
    }
    case 'setExpression': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const event = list.events[op.note - 1]!
      const marks = event as unknown as Record<string, unknown>
      if (op.orn) {
        const needs = ornamentNeeds(op.orn.type)
        if (event.pitch === null) throw rejected('a rest has no ornament', op.op)
        const { pitch, spelled } = event
        const beside = (direction: 1 | -1, alt?: number) =>
          ornamentNeighbor(pitch, direction, barKey(list.context), alt, spelled)
        marks.orn = {
          type: op.orn.type,
          ...(needs.upper ? { upper: op.orn.upper ?? beside(1, op.orn.accUpper) } : {}),
          ...(needs.lower ? { lower: op.orn.lower ?? beside(-1, op.orn.accLower) } : {}),
          ...(op.orn.accUpper !== undefined ? { accUpper: op.orn.accUpper } : {}),
          ...(op.orn.accLower !== undefined ? { accLower: op.orn.accLower } : {}),
          ...(op.orn.line && op.orn.type === 'trill' ? { line: true } : {}),
        }
      } else if (op.orn === null) delete marks.orn
      if (op.words !== undefined) {
        if (op.words.length) marks.words = [...op.words]
        else delete marks.words
      }
      for (const key of [
        'dyn',
        'hairpin',
        'pedal',
        'slur',
        'hairpinText',
        'trem',
        'tech',
        'ottava',
        'rehearsal',
        'soundLevel',
      ] as const) {
        const value = op[key]
        if (value === undefined) continue
        if (value === null) delete marks[key]
        else marks[key] = value
      }
      if (op.art !== undefined) {
        const art = ARTICULATIONS.filter((a) => op.art!.includes(a))
        if (art.length) event.art = art
        else delete event.art
      }
      list.save()
      if (event.hairpinText && event.hairpin !== 'cresc' && event.hairpin !== 'dim')
        throw rejected('hairpinText needs a hairpin "cresc" or "dim" on the event', op.op)
      if (event.trem && (event.pitch === null || event.grace))
        throw rejected('a tremolo needs a note that takes time', op.op)
      const set = (
        [
          'dyn',
          'hairpin',
          'pedal',
          'art',
          'slur',
          'hairpinText',
          'trem',
          'orn',
          'tech',
          'ottava',
          'words',
          'rehearsal',
          'soundLevel',
        ] as const
      ).filter((k) => op[k] !== undefined)
      return `${section.name} bar ${op.bar} note ${op.note}: ${set.join(', ') || 'no change'}`
    }
    case 'setBar': {
      const section = findSection(doc, op.section)
      const bar = findBar(section, op.bar)
      const fields = bar as unknown as Record<string, unknown>
      const put = (key: keyof Bar, value: unknown) => {
        if (value === undefined) return
        if (value === null || value === false) delete fields[key]
        else fields[key] = value
      }
      if (op.key) {
        const key = parseKey(op.key)
        if (!key)
          throw rejected(`unknown key "${op.key}" (write it as "D major" or "B minor")`, op.op)
        changeKey(doc, () => put('key', keyName(key)))
      } else changeKey(doc, () => put('key', op.key))
      put('timeSig', op.timeSig && [op.timeSig[0], op.timeSig[1]])
      put('tempo', op.tempo)
      put(
        'ramp',
        op.ramp && {
          bpm: op.ramp.bpm,
          bars: op.ramp.bars,
          ...(op.ramp.at === undefined ? {} : { at: op.ramp.at }),
        },
      )
      // an empty list is no mid-bar tempo, as null is (the file keeps no empty list)
      put(
        'tempoAt',
        op.tempoAt &&
          (op.tempoAt.length ? op.tempoAt.map((t) => ({ at: t.at, bpm: t.bpm })) : null),
      )
      put('repeatStart', op.repeatStart)
      put('repeatEnd', op.repeatEnd)
      put('ending', op.ending && [...new Set(op.ending)].sort((x, y) => x - y))
      if (op.partial && op.partial > barTicks(contextOf(doc, section, op.bar).timeSig))
        throw rejected("a partial bar is not longer than its time signature's bar", op.op)
      put('partial', op.partial)
      put('segno', op.segno)
      put('jump', op.jump)
      put('fine', op.fine)
      put('toCoda', op.toCoda)
      put('coda', op.coda)
      // mid-bar tempos in order and inside the bar: checked with every bar after the op
      // (refillChanged), against the bar's new length
      const set = Object.keys(op).filter((k) => !['op', 'section', 'bar'].includes(k))
      return `${section.name} bar ${op.bar}: ${set.join(', ') || 'no change'}`
    }
    case 'setChord': {
      const section = findSection(doc, op.section)
      const bar = findBar(section, op.bar)
      const beat = op.beat ?? 1
      const beats = contextOf(doc, section, op.bar).timeSig[0]
      if (beat > beats)
        throw new OpError(`beat ${beat} out of range (1-${beats})`, 'out_of_range', {
          valid_range: [1, beats],
        })
      const chords = (bar.chords ?? []).filter((c) => c.beat !== beat)
      if (op.symbol !== null) {
        const symbol = normalizeChordSymbol(op.symbol)
        if (!isChordSymbol(symbol))
          throw rejected(
            `unknown chord symbol "${op.symbol}" (write it as a root and a type, such as "D", "F#m", "G/B", "Cmaj7", "Bdim", "Asus4")`,
            op.op,
          )
        chords.push({ beat, symbol })
      }
      chords.sort((a, b) => a.beat - b.beat)
      if (chords.length) bar.chords = chords
      else delete bar.chords
      return `${section.name} bar ${op.bar} beat ${beat}: ${op.symbol ?? 'no chord'}`
    }
  }
}
