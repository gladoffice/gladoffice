// SPDX-License-Identifier: Apache-2.0
// Note entry and editing (docs/spec/music.md): batches of existing ops, one step each.
import { describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  barEvents,
  newScore,
  parseKey,
  voiceEvents,
  type MusicDoc,
  type NoteEvent,
  type VoiceNo,
} from '@gladoffice/music-core'
import {
  addChordNote,
  emptyVoices,
  entryAction,
  inVoice,
  letterPitch,
  moveChordNote,
  movePitch,
  nextVoice,
  previousPitch,
  restChunks,
  restClickWrites,
  setValue,
  setValues,
  toggleTie,
  walkChord,
  writeNote,
  type EditResult,
} from '../src/entry'

const C = parseKey('C major')!
const melody = (doc: MusicDoc, bar = 1, voice: VoiceNo = 1, section = 0) =>
  voiceEvents(barEvents(doc, doc.sections[section]!.bars[bar - 1]!, 'melody'), voice)
const shape = (events: NoteEvent[]) =>
  events.map(
    (e) =>
      `${e.pitch ?? 'r'}/${e.dur.base}${e.dur.dots ? '.' : ''}${e.tie ? '~' : ''}${
        e.chord ? `+${e.chord.join(',')}` : ''
      }`,
  )
function run(doc: MusicDoc, edit: EditResult): MusicDoc {
  if (!edit || 'failure' in edit) throw new Error(`no edit: ${JSON.stringify(edit)}`)
  const result = applyMusicOps(doc, edit.ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
function score(timeSig: [number, number] = [4, 4], bars = 2): MusicDoc {
  const doc = newScore()
  doc.global.timeSig = timeSig
  doc.sections[0]!.bars = Array.from({ length: bars }, () => ({ notes: {} }))
  return doc
}
const at = (bar: number, note: number) => ({ section: 'a', bar, note })

describe('note entry', () => {
  it("splits a rest into rests of the picked value by the meter's beat groups", () => {
    expect(restChunks(0, 192, { base: 4 }, [4, 4])).toEqual(Array(4).fill({ base: 4 }))
    expect(restChunks(0, 192, { base: 8 }, [4, 4])).toEqual(Array(8).fill({ base: 8 }))
    expect(restChunks(0, 144, { base: 4 }, [6, 8])).toEqual([
      { base: 4 },
      { base: 8 },
      { base: 4 },
      { base: 8 },
    ])
    expect(restChunks(0, 144, { base: 2 }, [3, 4])).toEqual([{ base: 2 }, { base: 4 }])
    expect(restChunks(0, 144, { base: 8 }, [6, 8])).toEqual(Array(6).fill({ base: 8 }))
    // a value longer than a group starts on one
    expect(restChunks(24, 168, { base: 4 }, [4, 4])).toEqual([
      { base: 8 },
      { base: 4 },
      { base: 4 },
      { base: 4 },
    ])

    let doc = score()
    doc = run(doc, setValue(doc, 'melody', at(1, 1), { base: 4 }))
    expect(shape(melody(doc))).toEqual(['r/4', 'r/4', 'r/4', 'r/4'])
    doc = score()
    doc = run(doc, setValue(doc, 'melody', at(1, 1), { base: 8 }))
    expect(shape(melody(doc))).toEqual(Array(8).fill('r/8'))
    doc = score([6, 8])
    doc = run(doc, setValue(doc, 'melody', at(1, 1), { base: 4 }))
    expect(shape(melody(doc))).toEqual(['r/4', 'r/8', 'r/4', 'r/8'])
  })

  it('a value as long as the rest leaves it', () => {
    const doc = score()
    expect(setValue(doc, 'melody', at(1, 1), { base: 1 })).toBeNull()
    expect(setValue(score([3, 4]), 'melody', at(1, 1), { base: 1 })).toBeNull()
  })

  it('writes a note and selects the next rest of the same value', () => {
    let doc = score()
    let edit = writeNote(doc, 'melody', at(1, 1), { pitch: 64 }, { base: 4 })
    doc = run(doc, edit)
    expect(shape(melody(doc))).toEqual(['64/4', 'r/4', 'r/4', 'r/4'])
    expect(edit && 'select' in edit && edit.select).toEqual(at(1, 2))
    expect(edit && 'pitches' in edit && edit.pitches).toEqual([64])
    for (const [note, pitch] of [
      [2, 65],
      [3, 67],
      [4, 69],
    ] as const) {
      edit = writeNote(doc, 'melody', at(1, note), { pitch }, { base: 4 })
      doc = run(doc, edit)
    }
    expect(shape(melody(doc))).toEqual(['64/4', '65/4', '67/4', '69/4'])
    // the bar is full: the next bar's first rest is next
    expect(edit && 'select' in edit && edit.select).toEqual(at(2, 1))
    // one batch per note: one history step each
    expect(doc.sections[0]!.bars).toHaveLength(2)
  })

  it('adds a bar when writing past the last bar', () => {
    let doc = score([4, 4], 1)
    const edit = writeNote(doc, 'melody', at(1, 1), { pitch: 60 }, { base: 1 })
    doc = run(doc, edit)
    expect(doc.sections[0]!.bars).toHaveLength(2)
    expect(edit && 'select' in edit && edit.select).toEqual(at(2, 1))
  })

  it('adds a chord note above or below the selected note', () => {
    let doc = score()
    doc = run(doc, writeNote(doc, 'melody', at(1, 1), { pitch: 64 }, { base: 4 }))
    doc = run(doc, addChordNote(doc, 'melody', at(1, 1), 67))
    doc = run(doc, addChordNote(doc, 'melody', at(1, 1), 60))
    expect(shape(melody(doc))[0]).toBe('64/4+60,67')
    expect(addChordNote(doc, 'melody', at(1, 1), 64)).toBeNull()
    expect(addChordNote(doc, 'melody', at(1, 2), 64)).toBeNull()
  })

  it('a shorter value leaves rests and a longer one consumes what follows', () => {
    let doc = score()
    for (const [note, pitch] of [
      [1, 60],
      [2, 62],
      [3, 64],
      [4, 65],
    ] as const)
      doc = run(doc, writeNote(doc, 'melody', at(1, note), { pitch }, { base: 4 }))
    doc = run(doc, setValue(doc, 'melody', at(1, 1), { base: 2 }))
    expect(shape(melody(doc))).toEqual(['60/2', '64/4', '65/4'])
    doc = run(doc, setValue(doc, 'melody', at(1, 1), { base: 8 }))
    expect(shape(melody(doc))).toEqual(['60/8', 'r/8', 'r/4', '64/4', '65/4'])
    // delete leaves a rest of the same length
    const result = applyMusicOps(doc, [{ op: 'deleteNote', section: 'a', bar: 1, note: 4 }])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(shape(melody(result.doc))).toEqual(['60/8', 'r/8', 'r/4', 'r/4', '65/4'])
  })

  it('a note crossing the bar line is split and tied', () => {
    let doc = score()
    doc = run(doc, setValue(doc, 'melody', at(1, 1), { base: 4 }))
    doc = run(doc, writeNote(doc, 'melody', at(1, 4), { pitch: 67 }, { base: 2 }))
    expect(shape(melody(doc))).toEqual(['r/4', 'r/4', 'r/4', '67/4~'])
    expect(shape(melody(doc, 2))).toEqual(['67/4', 'r/4', 'r/2'])
    // lengthening a note over the bar line ties it too
    doc = score()
    doc = run(doc, writeNote(doc, 'melody', at(1, 1), { pitch: 60 }, { base: 2, dots: 1 }))
    doc = run(doc, setValue(doc, 'melody', at(1, 1), { base: 1, dots: 1 }))
    expect(shape(melody(doc))).toEqual(['60/1~'])
    expect(shape(melody(doc, 2))).toEqual(['60/2', 'r/2'])
  })

  it('a value for a selected range rewrites each event with it, bars staying full', () => {
    let doc = score()
    for (const [note, pitch] of [
      [1, 60],
      [2, 62],
      [3, 64],
      [4, 65],
    ] as const)
      doc = run(doc, writeNote(doc, 'melody', at(1, note), { pitch }, { base: 4 }))
    const range = [at(1, 1), at(1, 2), at(1, 3), at(1, 4)]
    const shorter = run(doc, setValues(doc, 'melody', range, { base: 8 }))
    expect(shape(melody(shorter))).toEqual(['60/8', '62/8', '64/8', '65/8', 'r/2'])
    const longer = setValues(doc, 'melody', range.slice(0, 2), { base: 2 })
    doc = run(doc, longer)
    expect(shape(melody(doc))).toEqual(['60/2', '62/2'])
    expect(longer && 'select' in longer && [longer.select, longer.range]).toEqual([
      at(1, 1),
      at(1, 2),
    ])
    // a range that would cross the bar line is tied into the next bar
    doc = run(doc, setValues(doc, 'melody', [at(1, 1), at(1, 2)], { base: 2, dots: 1 }))
    expect(shape(melody(doc))).toEqual(['60/2.', '62/4~'])
    expect(shape(melody(doc, 2))).toEqual(['62/2', 'r/2'])
  })

  it('drags a note by diatonic steps in the key', () => {
    let doc = score()
    doc = run(doc, writeNote(doc, 'melody', at(1, 1), { pitch: 66 }, { base: 4 }))
    const edit = movePitch(doc, 'melody', at(1, 1), 1)
    doc = run(doc, edit)
    // F#4 keeps its sharp from the key's F: G#4
    expect(melody(doc)[0]!.pitch).toBe(68)
    expect(edit && 'pitches' in edit && edit.pitches).toEqual([68])
    expect(movePitch(doc, 'melody', at(1, 2), 1)).toBeNull()
  })

  it('ties to the next note and fills a rest after it', () => {
    let doc = score()
    doc = run(doc, writeNote(doc, 'melody', at(1, 1), { pitch: 64 }, { base: 4 }))
    doc = run(doc, toggleTie(doc, 'melody', at(1, 1)))
    expect(shape(melody(doc))).toEqual(['64/4~', '64/4', 'r/4', 'r/4'])
    doc = run(doc, toggleTie(doc, 'melody', at(1, 1)))
    expect(shape(melody(doc))[0]).toBe('64/4')
    doc = run(doc, writeNote(doc, 'melody', at(1, 2), { pitch: 65 }, { base: 4 }))
    const refused = toggleTie(doc, 'melody', at(1, 1))
    expect(refused && 'failure' in refused).toBe(true)
  })

  it('writes into voice 2 of a bar that has none yet', () => {
    let doc = score()
    const voice2 = { section: 'a', bar: 1, note: 1, voice: 2 as const }
    doc = run(doc, writeNote(doc, 'melody', voice2, { pitch: 55 }, { base: 2 }))
    expect(shape(melody(doc, 1, 2))).toEqual(['55/2', 'r/2'])
    expect(shape(melody(doc, 1, 1))).toEqual(['r/1'])
  })

  it('writes, moves, lengthens and deletes in voices 2 to 4 and leaves the others alone', () => {
    for (const voice of [2, 3, 4] as const) {
      const own = (bar: number, note: number) => ({ section: 'a', bar, note, voice })
      let doc = run(score(), writeNote(score(), 'melody', at(1, 1), { pitch: 76 }, { base: 1 }))
      // a half note on beat 4 crosses the bar line into a bar without the voice
      doc = run(doc, setValue(doc, 'melody', own(1, 1), { base: 4 }))
      doc = run(doc, writeNote(doc, 'melody', own(1, 4), { pitch: 55 }, { base: 2 }))
      expect(shape(melody(doc, 1, voice))).toEqual(['r/4', 'r/4', 'r/4', '55/4~'])
      expect(shape(melody(doc, 2, voice))[0]).toBe('55/4')
      doc = run(doc, movePitch(doc, 'melody', own(1, 4), 1))
      expect(melody(doc, 1, voice)[3]!.pitch).toBe(57)
      expect(shape(melody(doc))).toEqual(['76/1'])
      expect(
        doc.sections[0]!.bars[0]!.notes.melody!.every((e) => [undefined, voice].includes(e.voice)),
      ).toBe(true)
    }
  })

  it('finds the event of another voice that sounds at the same time', () => {
    let doc = score()
    for (const [i, pitch] of [60, 62, 64, 65].entries())
      doc = run(doc, writeNote(doc, 'melody', at(1, i + 1), { pitch }, { base: 4 }))
    expect(inVoice(doc, 'melody', at(1, 3), 3)).toEqual({ section: 'a', bar: 1, note: 1, voice: 3 })
    doc = run(doc, writeNote(doc, 'melody', { ...at(1, 1), voice: 3 }, { pitch: 55 }, { base: 2 }))
    expect(inVoice(doc, 'melody', at(1, 4), 3)).toEqual({ section: 'a', bar: 1, note: 2, voice: 3 })
    expect(inVoice(doc, 'melody', { ...at(1, 2), voice: 3 }, 1)).toEqual(at(1, 3))
  })

  it('V goes round the four voices, and back with Shift', () => {
    const round = (from: VoiceNo, by: 1 | -1) => {
      const seen: VoiceNo[] = []
      for (let v = from, i = 0; i < 4; i++) seen.push((v = nextVoice(v, by)))
      return seen
    }
    expect(round(1, 1)).toEqual([2, 3, 4, 1])
    expect(round(1, -1)).toEqual([4, 3, 2, 1])
    // from a voice of an imported staff that the palette does not have
    expect(nextVoice(7, 1)).toBe(1)
    expect(nextVoice(7, -1)).toBe(3)
  })

  it('a voice of only rests leaves its bar, never voice 1 or one with a note or a mark', () => {
    let doc = score()
    const own = (voice: 2 | 3) => ({ ...at(1, 1), voice })
    doc = run(doc, writeNote(doc, 'melody', own(2), { pitch: 55 }, { base: 2 }))
    doc = run(doc, writeNote(doc, 'melody', own(3), { pitch: null }, { base: 4 }))
    expect(emptyVoices(doc, 'melody', [at(1, 1)])).toEqual([])
    expect(emptyVoices(doc, 'melody', [{ ...own(2), note: 2 }])).toEqual([])
    // not written in bar 2: nothing to take out
    expect(emptyVoices(doc, 'melody', [{ ...own(3), bar: 2 }])).toEqual([])
    const ops = emptyVoices(doc, 'melody', [own(3), { ...own(3), note: 2 }])
    expect(ops).toEqual([{ op: 'deleteVoice', section: 'a', bar: 1, track: 'melody', voice: 3 }])
    doc.sections[0]!.bars[0]!.notes.melody!.find((e) => e.voice === 3)!.dyn = 'mf'
    expect(emptyVoices(doc, 'melody', [own(3)])).toEqual([])
  })

  it('picks the octave nearest the previous note', () => {
    expect(letterPitch(0, 71, C)).toBe(72)
    expect(letterPitch(6, 62, C)).toBe(59)
    expect(letterPitch(3, 64, parseKey('D major')!)).toBe(66)
    let doc = score()
    doc = run(doc, writeNote(doc, 'melody', at(1, 1), { pitch: 76 }, { base: 4 }))
    expect(previousPitch(doc, 'melody', at(1, 2))).toBe(76)
    expect(previousPitch(doc, 'melody', at(2, 1))).toBe(76)
    expect(previousPitch(doc, 'melody', at(1, 1))).toBeUndefined()
  })

  it('maps keys to entry actions', () => {
    expect(entryAction({ key: '5' })).toEqual({ kind: 'duration', base: 4 })
    expect(entryAction({ key: '7' })).toEqual({ kind: 'duration', base: 1 })
    expect(entryAction({ key: '3' })).toEqual({ kind: 'duration', base: 16 })
    expect(entryAction({ key: 'e' })).toEqual({ kind: 'letter', letter: 2, chord: false })
    expect(entryAction({ key: 'G', shiftKey: true })).toEqual({
      kind: 'letter',
      letter: 4,
      chord: true,
    })
    expect(entryAction({ key: 'ArrowUp' })).toEqual({ kind: 'pitch', steps: 1 })
    // Alt switches tracks (the editor); Alt+Shift walks the chord
    expect(entryAction({ key: 'ArrowUp', altKey: true })).toBeUndefined()
    expect(entryAction({ key: 'ArrowUp', altKey: true, shiftKey: true })).toEqual({
      kind: 'chordWalk',
      by: 1,
    })
    expect(entryAction({ key: 'ArrowDown', altKey: true, shiftKey: true })).toEqual({
      kind: 'chordWalk',
      by: -1,
    })
    expect(entryAction({ key: 'ArrowDown', ctrlKey: true })).toEqual({
      kind: 'pitch',
      semitones: -12,
    })
    expect(entryAction({ key: 'ArrowUp', metaKey: true })).toEqual({
      kind: 'pitch',
      semitones: 12,
    })
    expect(entryAction({ key: '#' })).toEqual({ kind: 'accidental', semitones: 1 })
    expect(entryAction({ key: '+' })).toEqual({ kind: 'accidental', semitones: 1 })
    expect(entryAction({ key: '-' })).toEqual({ kind: 'accidental', semitones: -1 })
    expect(entryAction({ key: 'ArrowRight', shiftKey: true })).toEqual({
      kind: 'move',
      by: 1,
      extend: true,
    })
    expect(entryAction({ key: 'Backspace' })).toEqual({ kind: 'rest' })
    expect(entryAction({ key: 'Delete' })).toEqual({ kind: 'rest' })
    expect(entryAction({ key: 't' })).toEqual({ kind: 'tie' })
    expect(entryAction({ key: 'r' })).toEqual({ kind: 'triplet' })
    expect(entryAction({ key: '3', ctrlKey: true })).toEqual({ kind: 'triplet' })
    expect(entryAction({ key: '3', metaKey: true })).toEqual({ kind: 'triplet' })
    expect(entryAction({ key: 'b' })).toEqual({ kind: 'letter', letter: 6, chord: false })
    expect(entryAction({ key: 'v' })).toEqual({ kind: 'voice', by: 1 })
    expect(entryAction({ key: 'V', shiftKey: true })).toEqual({ kind: 'voice', by: -1 })
    expect(entryAction({ key: 'k' })).toEqual({ kind: 'chordSymbol' })
    expect(entryAction({ key: '.' })).toEqual({ kind: 'dot' })
    // the browser keeps its own shortcuts
    expect(entryAction({ key: 'c', ctrlKey: true })).toBeUndefined()
    expect(entryAction({ key: 'n' })).toBeUndefined()
  })
})

describe('music single chord notes in entry', () => {
  it('steps through the notes of a chord', () => {
    const event: NoteEvent = { pitch: 64, chord: [60, 67], dur: { base: 4 } }
    // from the whole chord: its top or bottom note
    expect(walkChord(event, undefined, 1)).toBe(67)
    expect(walkChord(event, undefined, -1)).toBe(60)
    expect(walkChord(event, 60, 1)).toBe(64)
    expect(walkChord(event, 64, 1)).toBe(67)
    expect(walkChord(event, 64, -1)).toBe(60)
    // the ends stay
    expect(walkChord(event, 67, 1)).toBe(67)
    expect(walkChord(event, 60, -1)).toBe(60)
    // a single note has no chord to walk
    expect(walkChord({ pitch: 60, dur: { base: 4 } }, undefined, 1)).toBeUndefined()
  })

  it("moves one chord note by steps, over the chord's other pitches", () => {
    const doc = run(score(), {
      ops: [{ op: 'setNote', section: 'a', bar: 1, note: 1, pitch: 60, chord: [64, 67], dur: '1' }],
    })
    const at = { section: 'a', bar: 1, note: 1 }
    // a drag: that pitch only, by diatonic steps
    const up = movePitch(doc, 'melody', at, 1, 64)
    expect(up && 'ops' in up && [up.select, up.chordNote]).toEqual([at, 65])
    expect(melody(run(doc, up))[0]).toMatchObject({ pitch: 60, chord: [65, 67] })
    // a key: E4 up two steps lands on G4, so it goes on to the next free step, B4
    const over = moveChordNote(doc, 'melody', at, 64, { steps: 2 })
    expect(over && 'ops' in over && over.chordNote).toBe(71)
    expect(melody(run(doc, over))[0]).toMatchObject({ pitch: 60, chord: [67, 71] })
    const semitone = moveChordNote(doc, 'melody', at, 67, { semitones: -3 })
    expect(semitone && 'ops' in semitone && semitone.chordNote).toBe(61)
  })

  it('a new value, a tie and a step keep the letter a note is written on', () => {
    const flats = score()
    flats.global.key = 'Bb major'
    const doc = run(flats, {
      ops: [{ op: 'setBarNotes', section: 'a', bar: 1, notes: 'F#4/4 G4/4 D4+F#4/4 r/4' }],
    })
    const names = (edit: EditResult) =>
      [1, 2].flatMap((bar) =>
        melody(run(doc, edit), bar).flatMap((e) => (e.pitch === null ? [] : [e.spelled])),
      )
    const sharp = ['F#4']
    for (const base of [8, 2] as const)
      expect(names(setValue(doc, 'melody', at(1, 1), { base }))[0]).toEqual(sharp)
    // over the bar line, tied
    expect(names(setValue(doc, 'melody', at(1, 3), { base: 1 }))).toEqual([
      ...[sharp, undefined, sharp, sharp],
    ])
    const all = [1, 2, 3].map((note) => at(1, note))
    expect(names(setValues(doc, 'melody', all, { base: 8 }))).toEqual([sharp, undefined, sharp])
    expect(names(toggleTie(doc, 'melody', at(1, 3)))).toEqual([sharp, undefined, sharp, sharp])
    expect(names(movePitch(doc, 'melody', at(1, 1), 1))[0]).toEqual(['G#4'])
    const up = moveChordNote(doc, 'melody', at(1, 3), 66, { steps: 1 })
    expect(up && 'ops' in up && up.chordNote).toBe(68)
    expect(names(up)[2]).toEqual(['G#4'])
  })
})

describe('a click or tap at a rest (owner decision #8)', () => {
  type Click = Parameters<typeof restClickWrites>[0]
  /** the rule tried and not taken on the desktop: every click at a rest writes */
  const firstClickWrites = (click: Click) => !click.trackChanged
  /**
   * Clicks at rests, one after another, under a rule: the selection follows each click
   * (a written note selects the next rest, auto-advance). Returns how many notes were
   * written and whether a rest ever ended up selected without writing.
   */
  function session(rule: (click: Click) => boolean, clicks: number[], touch = false) {
    let selected: number | null = null
    let written = 0
    let selectedWithoutWriting = false
    for (const rest of clicks) {
      const click = {
        touch,
        restSelected: selected !== null,
        sameRest: selected === rest,
        trackChanged: false,
      }
      if (rule(click)) {
        written++
        selected = rest + 1
      } else {
        selected = rest
        selectedWithoutWriting = true
      }
    }
    return { written, selectedWithoutWriting }
  }

  it('a click at a rest writes only once a rest is selected; on touch only a second tap on the selected rest writes', () => {
    const desktop = (click: Omit<Click, 'touch'>) => restClickWrites({ ...click, touch: false })
    const touch = (click: Omit<Click, 'touch'>) => restClickWrites({ ...click, touch: true })
    // desktop: select first, then any rest of the track writes
    expect(desktop({ restSelected: false, sameRest: false, trackChanged: false })).toBe(false)
    expect(desktop({ restSelected: true, sameRest: false, trackChanged: false })).toBe(true)
    expect(desktop({ restSelected: true, sameRest: true, trackChanged: true })).toBe(false)
    // touch: only the selected rest writes
    expect(touch({ restSelected: false, sameRest: false, trackChanged: false })).toBe(false)
    expect(touch({ restSelected: true, sameRest: false, trackChanged: false })).toBe(false)
    expect(touch({ restSelected: true, sameRest: true, trackChanged: false })).toBe(true)

    // the trial behind the desktop choice (docs/spec/music/editor.md, Desktop: select first, kept)
    const melody = [1, 2, 3, 4, 5, 6, 7, 8]
    // a first melody of 8 notes: select first needs one click more (9 against 8)
    expect(session(firstClickWrites, melody).written).toBe(8)
    expect(session(restClickWrites, [1, ...melody]).written).toBe(8)
    // selecting a rest (to split it, paste or start a range) is impossible when every click writes
    expect(session(firstClickWrites, [5]).selectedWithoutWriting).toBe(false)
    expect(session(restClickWrites, [5])).toEqual({ written: 0, selectedWithoutWriting: true })
    // a click on a piece only to look at it edits it when every click writes
    expect(session(firstClickWrites, [3]).written).toBe(1)
    expect(session(restClickWrites, [3]).written).toBe(0)
    // touch: stray taps while scrolling (each on another rest) never write; tapping the
    // selected rest, then the next one auto-advance selected, writes note after note
    expect(session(restClickWrites, [2, 7, 4, 9], true).written).toBe(0)
    expect(session(restClickWrites, [1, 1, 2, 3, 4], true).written).toBe(4)
  })
})

it('Typing enters no note or rest', () => {
  for (const init of [
    { key: '€', code: 'KeyE', modifierAltGraph: true },
    { key: 'Backspace', isComposing: true },
    { key: 'ArrowUp', keyCode: 229 },
  ])
    expect.soft(entryAction(new KeyboardEvent('keydown', init))).toBeUndefined()
})
