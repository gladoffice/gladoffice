// SPDX-License-Identifier: Apache-2.0
// Applying range edits, paste, lyrics, harmonize and transpose_piece (../ops.ts).
import { OpError } from '@gladoffice/platform/op-catalog'
import {
  durationTicks,
  rests,
  sectionContexts,
  tupletGroupAt,
  notesTracks,
  DRUM_PRESETS,
  type MusicDoc,
} from '../model'
import { overwrite, startOf } from '../voice-edit'
import { splitLyrics, withLyric } from '../lyrics'
import { suggestChords } from '../harmonize'
import { keyName, parseKey, transposeChord, transposeKey } from '../theory'
import type { MusicOp } from './schemas'
import { rejected } from './catalog'
import {
  findSection,
  findBar,
  findTrack,
  voiceList,
  checkNote,
  resolvePitch,
  barKey,
  toRest,
  setLyric,
  nudgePitch,
  chordParts,
  setChordParts,
  paste,
} from './helpers'

/** Range edits, paste, lyrics, harmonizing and transposing the piece. */
export function applyEditOp(
  doc: MusicDoc,
  op: Extract<
    MusicOp,
    {
      op:
        | 'move_notes'
        | 'delete_notes'
        | 'clear_bars'
        | 'paste'
        | 'set_lyric'
        | 'set_lyrics'
        | 'harmonize'
        | 'transpose_piece'
    }
  >,
): string {
  switch (op.op) {
    case 'move_notes': {
      const pitchMove = op.steps !== undefined || op.semitones !== undefined
      if (!pitchMove && op.ticks === undefined)
        throw rejected('give steps, semitones or ticks', op.op)
      if (op.steps !== undefined && op.semitones !== undefined)
        throw rejected('give steps or semitones, not both', op.op)
      if (op.ticks !== undefined && op.notes.length !== 1)
        throw rejected('ticks moves one note at a time', op.op)
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const refs = [
        ...new Map(op.notes.map((r) => [`${r.bar}:${r.voice ?? 1}:${r.note}`, r])).values(),
      ]
      let moved = 0
      if (pitchMove)
        for (const ref of refs) {
          const list = voiceList(doc, section, ref.bar, track, ref.voice)
          checkNote(list.events, ref.note)
          const event = list.events[ref.note - 1]!
          if (event.pitch === null) continue
          const key = barKey(list.context)
          const move = (p: number) => {
            const q = nudgePitch(p, op, key)
            if (q < 0 || q > 127)
              throw new OpError(
                `bar ${ref.bar} note ${ref.note} would move to ${q}, outside MIDI 0-127`,
                'out_of_range',
              )
            return q
          }
          if (ref.pitch !== undefined) {
            // one pitch of the chord: its tie and velocity go with it
            const from = resolvePitch(ref.pitch, op.op)
            const parts = chordParts(event)
            const part = parts.find((p) => p.pitch === from)
            if (!part) throw rejected(`bar ${ref.bar} note ${ref.note} has no pitch ${from}`, op.op)
            const to = move(from)
            if (to !== from && parts.some((p) => p.pitch === to))
              throw rejected(`bar ${ref.bar} note ${ref.note} already has pitch ${to}`, op.op)
            if (part === parts[0] && event.orn) {
              if (event.orn.upper !== undefined) event.orn.upper = move(event.orn.upper)
              if (event.orn.lower !== undefined) event.orn.lower = move(event.orn.lower)
            }
            part.pitch = to
            setChordParts(event, parts[0]!, parts.slice(1))
            list.save()
            moved++
            continue
          }
          event.pitch = move(event.pitch)
          if (event.chord) event.chord = event.chord.map(move)
          if (Array.isArray(event.tie)) event.tie = event.tie.map(move)
          if (event.orn?.upper !== undefined) event.orn.upper = move(event.orn.upper)
          if (event.orn?.lower !== undefined) event.orn.lower = move(event.orn.lower)
          list.save()
          moved++
        }
      if (op.ticks !== undefined && op.ticks !== 0) {
        const ref = refs[0]!
        const list = voiceList(doc, section, ref.bar, track, ref.voice)
        const { events } = list
        checkNote(events, ref.note)
        const index = ref.note - 1
        const event = events[index]!
        if (event.pitch === null) throw rejected('a rest does not move in time', op.op)
        if (event.grace || tupletGroupAt(events, index))
          throw rejected('only a plain note outside a tuplet moves in time', op.op)
        const from = startOf(events, index)
        const length = durationTicks(event.dur)
        const to = from + op.ticks
        if (to < 0 || to + length > list.ticks)
          throw rejected(
            `the note would leave its bar (it can move from ${-from} to ${list.ticks - length - from} ticks)`,
            op.op,
          )
        if (to % 3)
          throw rejected('the onset stays on the 64th grid: ticks in multiples of 3', op.op)
        let first = index
        while (first > 0 && events[first - 1]!.grace) first--
        const note = events.slice(first, index + 1)
        events.splice(first, index + 1 - first, ...rests(length))
        list.save(overwrite(events, to, note, list.ticks))
        moved = Math.max(moved, 1)
      }
      const by = [
        op.steps !== undefined ? `${op.steps} steps` : '',
        op.semitones !== undefined ? `${op.semitones} semitones` : '',
        op.ticks ? `${op.ticks} ticks` : '',
      ].filter(Boolean)
      return `${section.name}: ${moved} notes moved ${by.join(', ')}`
    }
    case 'delete_notes': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const first = op.bar
      const last = op.toBar ?? first
      findBar(section, first)
      findBar(section, last)
      if (last < first) throw rejected(`toBar ${last} is before bar ${first}`, op.op)
      let count = 0
      for (let b = first; b <= last; b++) {
        const list = voiceList(doc, section, b, track, op.voice)
        const { events } = list
        if (b === first && op.note) checkNote(events, op.note)
        if (b === last && op.toNote) checkNote(events, op.toNote)
        const from = b === first && op.note ? op.note : 1
        const to = b === last && op.toNote ? op.toNote : events.length
        const kept = events.filter((event, i) => {
          if (i + 1 < from || i + 1 > to) return true
          if (event.grace) return false
          if (event.pitch !== null) count++
          toRest(event)
          return true
        })
        list.save(kept)
      }
      return `${section.name}: ${count} notes deleted`
    }
    case 'clear_bars': {
      const section = findSection(doc, op.section)
      const first = op.bar
      const last = op.toBar ?? first
      findBar(section, first)
      findBar(section, last)
      if (last < first) throw rejected(`toBar ${last} is before bar ${first}`, op.op)
      const tracks = op.tracks?.map((id) => findTrack(doc, id, 'notes')) ?? notesTracks(doc)
      for (let b = first; b <= last; b++) {
        const bar = section.bars[b - 1]!
        for (const t of tracks) delete bar.notes[t.id]
        if (op.chords) delete bar.chords
      }
      return `${section.name} bars ${first}-${last}: cleared`
    }
    case 'paste':
      try {
        return paste(doc, op)
      } catch (error) {
        if (error instanceof OpError) throw error
        throw rejected((error as Error).message, op.op)
      }
    case 'set_lyric': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const list = voiceList(doc, section, op.bar, track, op.voice)
      checkNote(list.events, op.note)
      const event = list.events[op.note - 1]!
      const verse = op.verse ?? 1
      if (op.text === null) setLyric(event, withLyric(event.lyric, verse, undefined))
      else {
        if (event.pitch === null) throw rejected('a rest has no lyric', op.op)
        const syllabic = op.syllabic && op.syllabic !== 'single' ? op.syllabic : undefined
        setLyric(
          event,
          withLyric(event.lyric, verse, {
            text: op.text,
            ...(verse !== 1 ? { verse } : {}),
            ...(syllabic ? { syllabic } : {}),
            ...(op.extend ? { extend: true as const } : {}),
          }),
        )
      }
      list.save()
      return `${section.name} bar ${op.bar} note ${op.note}: verse ${verse} ${op.text === null ? 'removed' : `"${op.text}"`}`
    }
    case 'set_lyrics': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      findBar(section, op.bar)
      const steps = splitLyrics(op.text)
      if (!steps.length) throw rejected('the text has no syllables', op.op)
      const verse = op.verse ?? 1
      let i = 0
      let tiedIn = false
      for (let b = op.bar; b <= section.bars.length && i < steps.length; b++) {
        const list = voiceList(doc, section, b, track, op.voice)
        if (b === op.bar && op.note) checkNote(list.events, op.note)
        const start = b === op.bar && op.note ? op.note - 1 : 0
        for (let k = start; k < list.events.length && i < steps.length; k++) {
          const event = list.events[k]!
          if (event.grace) continue
          if (event.pitch === null) {
            tiedIn = false
            continue
          }
          const continues = tiedIn
          tiedIn = !!event.tie
          if (continues) continue
          const step = steps[i++]!
          setLyric(
            event,
            withLyric(
              event.lyric,
              verse,
              'hold' in step ? undefined : { ...step, ...(verse !== 1 ? { verse } : {}) },
            ),
          )
        }
        list.save()
      }
      const left = steps.slice(i).filter((s) => !('hold' in s)).length
      if (left)
        throw rejected(
          `${left} syllable${left === 1 ? ' has' : 's have'} no note left in the section`,
          op.op,
        )
      return `${section.name} bar ${op.bar}: verse ${verse}, ${steps.filter((s) => !('hold' in s)).length} syllables`
    }
    case 'harmonize': {
      const section = findSection(doc, op.section)
      const track = findTrack(doc, op.track, 'notes')
      const first = op.bar ?? 1
      const last = op.toBar ?? section.bars.length
      findBar(section, first)
      findBar(section, last)
      if (last < first) throw rejected(`toBar ${last} is before bar ${first}`, op.op)
      const chords = suggestChords(doc, {
        section: section.id,
        bar: first,
        toBar: last,
        track: track.id,
        ...(op.voice ? { voice: op.voice } : {}),
      })
      for (let b = first; b <= last; b++) delete section.bars[b - 1]!.chords
      for (const c of chords) {
        const bar = section.bars[c.bar - 1]!
        bar.chords = [...(bar.chords ?? []), { beat: c.beat, symbol: c.symbol }]
      }
      return `${section.name} bars ${first}-${last}: ${chords.map((c) => c.symbol).join(' ')}`
    }
    case 'transpose_piece': {
      const by = op.semitones
      const move = (p: number) => {
        const q = p + by
        if (q < 0 || q > 127)
          throw new OpError(`a note would move to ${q}, outside MIDI 0-127`, 'out_of_range')
        return q
      }
      const tracks = doc.tracks.filter(
        (t) => t.kind === 'notes' && !DRUM_PRESETS.includes(t.instrument.preset),
      )
      let moved = 0
      for (const section of doc.sections) {
        const contexts = sectionContexts(doc, section)
        section.bars.forEach((bar, b) => {
          for (const track of tracks)
            for (const event of bar.notes[track.id] ?? []) {
              if (event.pitch === null) continue
              event.pitch = move(event.pitch)
              if (event.chord) event.chord = event.chord.map(move)
              if (Array.isArray(event.tie)) event.tie = event.tie.map(move)
              if (event.orn?.upper !== undefined) event.orn.upper = move(event.orn.upper)
              if (event.orn?.lower !== undefined) event.orn.lower = move(event.orn.lower)
              moved++
            }
          // chords are spelled in the bar's new key
          const key = transposeKey(barKey(contexts[b]!), by)
          for (const chord of bar.chords ?? []) chord.symbol = transposeChord(chord.symbol, by, key)
        })
        for (const bar of section.bars) {
          const key = bar.key && parseKey(bar.key)
          if (key) bar.key = keyName(transposeKey(key, by))
        }
      }
      const global = parseKey(doc.global.key)
      if (global) doc.global.key = keyName(transposeKey(global, by))
      return `${moved} notes moved ${by} semitones, now in ${doc.global.key}`
    }
  }
}
