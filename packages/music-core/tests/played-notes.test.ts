// SPDX-License-Identifier: Apache-2.0
import { beforeAll, expect, it } from 'vitest'
import {
  applyMusicOps,
  loadLateOps,
  newScore,
  parseMusicFile,
  sectionContexts,
  serialize,
  voiceEvents,
  voicesIn,
  voiceTicks,
  type MusicDoc,
} from '../src'
import { playedNotes, type PlayedNote } from '../src/played-notes'
import { mulberry32 } from '../src/synth/prng'
import { rejected, undoable } from './helpers'

beforeAll(loadLateOps)

const score = (notes: string) =>
  undoable(newScore(), [{ op: 'setBarNotes', section: 'a', bar: 1, notes }])
const bar = (doc: MusicDoc, n = 1) => doc.sections[0]!.bars[n - 1]!.notes.melody!
const read = (doc: MusicDoc) => playedNotes(doc, doc.sections[0]!, 'melody')
const add = (pitch: number | string, at: number, ticks: number, vel?: number) => ({
  op: 'addNotesAt',
  section: 'a',
  notes: [{ pitch, at, ticks, vel, bar: 1 }],
})
const reshape = (note: number, changes: object) => ({
  op: 'reshapeNotes',
  section: 'a',
  notes: [{ bar: 1, note }],
  ...changes,
})
function full(doc: MusicDoc) {
  const section = doc.sections[0]!
  sectionContexts(doc, section).forEach(({ ticks }, i) => {
    const events = bar(doc, i + 1)
    if (events)
      for (const v of voicesIn(events)) expect(voiceTicks(voiceEvents(events, v))).toBe(ticks)
  })
}

it('a tied chain across bar lines is one played note', () => {
  const doc = score('C4+E4/1~E4@0.7 v2: E4/1~ | G4/8;acciaccatura E4/4 r/2. | r/1 v2: E4/1')
  expect(read(doc).filter((n) => n.pitch === 64)).toEqual([
    {
      pitch: 64,
      voice: 1,
      start: 0,
      ticks: 240,
      vel: 0.7,
      events: [
        { bar: 1, note: 1 },
        { bar: 2, note: 2 },
      ],
    },
    { pitch: 64, voice: 2, start: 0, ticks: 192, vel: 1, events: [{ bar: 1, note: 1 }] },
    { pitch: 64, voice: 2, start: 384, ticks: 192, vel: 1, events: [{ bar: 3, note: 1 }] },
  ])
  expect(playedNotes(doc, doc.sections[0]!, 'melody', 2)).toHaveLength(2)
})

it('addNotesAt fills rests and adds to a sounding chord with ties for that pitch only', () => {
  const doc = undoable(score('C4+E4/4@0.8 r/4 r/4 r/4'), [add('Gb4', 24, 120, 0.4)])
  expect(bar(doc)).toEqual([
    { pitch: 60, chord: [64], vel: 0.8, dur: { base: 8 }, tie: true },
    {
      pitch: 60,
      chord: [64, 66],
      vel: 0.8,
      chordVel: [0.8, 0.4],
      dur: { base: 8 },
      tie: [66],
      spelled: ['Gb4'],
    },
    { pitch: 66, vel: 0.4, dur: { base: 2 }, spelled: ['Gb4'] },
    { pitch: null, dur: { base: 4 } },
  ])
})

it('addNotesAt over a bar line writes tied notes and keeps every bar full', () => {
  const doc = undoable(newScore(), [{ ...add(62, 168, 96), voice: 2 }])
  expect(bar(doc).at(-1)).toMatchObject({ pitch: 62, tie: true, voice: 2 })
  expect(read(doc)).toMatchObject([{ pitch: 62, start: 168, ticks: 96, voice: 2 }])
  full(doc)
})

it('moving a note in time carries its lyric, slur and articulation', () => {
  const doc = undoable(score('D4/8;acciaccatura C4/4;staccato;(1;2) r/4 r/2'), [
    { op: 'setLyric', section: 'a', bar: 1, note: 2, lang: 'en', text: 'la' },
  ])
  bar(doc)[1]!.extra = [{ xml: '<cue/>' }]
  const moved = undoable(doc, [reshape(2, { moveTicks: 168 })])
  expect(bar(moved).slice(-2)).toMatchObject([
    bar(doc)[0],
    {
      pitch: 60,
      art: ['staccato'],
      slur: { start: [1] },
      lyric: [{ text: 'la' }],
      extra: [{ xml: '<cue/>' }],
      tie: true,
    },
  ])
  expect(bar(moved, 2)[0]!.slur).toEqual({ end: [2] })
  expect(bar(moved)[0]!.slur).toBeUndefined()
  const back = undoable(moved, [reshape(1, { notes: [{ bar: 2, note: 1 }], moveTicks: -168 })])
  expect(bar(back)).toEqual(bar(doc))
})

it('lengthening and then shortening a note gives back the bar as it was', () => {
  const doc = score('C4/4;tenuto;1) E4/2 r/4')
  const long = undoable(doc, [reshape(1, { lengthen: 48 })])
  expect(bar(long)[1]!.slur).toEqual({ end: [1] })
  expect(bar(undoable(long, [reshape(1, { lengthen: -48 })]))).toEqual(bar(doc))
})

it('moving a note away and back gives back the bar as it was', () => {
  const doc = score('C4/4 E4/2 r/4')
  const moved = undoable(doc, [reshape(1, { moveTicks: 72 })])
  expect(
    bar(undoable(moved, [reshape(3, { notes: [{ bar: 1, note: 3, pitch: 60 }], moveTicks: -72 })])),
  ).toEqual(bar(doc))
})

const triplet = 'C4/8;3:2/8 D4/8 E4/8 r/4 r/2'
it('a cut inside a triplet is refused and nothing changes', () => {
  const doc = score(triplet)
  const before = structuredClone(doc)
  expect(rejected(doc, [add(70, 60, 24), add(62, 0, 12)]).error).toContain('a tuplet is in the way')
  expect(doc).toEqual(before)
})

it('a note moves in pitch inside a triplet', () => {
  const doc = score(triplet)
  const moved = undoable(doc, [reshape(2, { semitones: 1 })])
  expect(bar(moved)).toEqual(bar(doc).map((e, i) => (i === 1 ? { ...e, pitch: 63 } : e)))
  expect(read(undoable(moved, [add(69, 16, 32)])).find((n) => n.pitch === 69)).toMatchObject({
    start: 16,
    ticks: 32,
  })
})

it('a fractional tuplet boundary can start and end a note', () => {
  const doc = score('C4/8;5:4/8 r/8 r/8 r/8 r/8 r/2')
  const result = undoable(doc, [add(65, 19.2, 38.4)])
  expect(read(result)[1]!.ticks).toBeCloseTo(38.4)
  expect(bar(result)).toHaveLength(6)
})

it('the same pitch written over itself is cut short', () => {
  const doc = undoable(newScore(), [
    add(60, 0, 240),
    add(60, 48, 24),
    add(60, 96, 12),
    add(60, 72, 30),
  ])
  expect(read(doc).map((n) => [n.start, n.ticks])).toEqual([
    [0, 48],
    [48, 24],
    [72, 30],
  ])
})

it('reshapeNotes applies duplicate refs once and changes only the requested velocities', () => {
  const doc = score('C4+E4/4~@0.5 C4+E4/4@0.5 r/2')
  const notes = [1, 2].map((note) => ({ bar: 1, note, pitch: 60 }))
  const changed = undoable(doc, [reshape(1, { notes, vel: 0 })])
  expect(bar(changed)).toEqual(
    bar(doc).map((e) => (e.pitch === null ? e : { ...e, vel: 0, chordVel: [0.5] })),
  )
  const moved = undoable(changed, [reshape(1, { notes, semitones: 1 })])
  expect(bar(moved)).toEqual(bar(changed).map((e) => (e.pitch === null ? e : { ...e, pitch: 61 })))
  expect(read(undoable(moved, [reshape(1, { remove: true })]))).toEqual([])
})

it('reshapeNotes refuses invalid actions, limits and non-sounding refs', () => {
  const doc = score('C4/8;acciaccatura G4/4 r/4 r/2')
  for (const [op, error] of [
    [reshape(1, { remove: true }), /grace/],
    [reshape(3, { vel: 1 }), /rest/],
    [reshape(2, {}), /give/],
    [reshape(2, { remove: true, vel: 0 }), /alone/],
    [reshape(2, { moveTicks: -3 }), /before/],
    [reshape(2, { moveTicks: 768 }), /after/],
    [reshape(2, { semitones: 70 }), /MIDI/],
    [reshape(2, { lengthen: -46 }), /3 ticks/],
    [add(60, 4, 12), /64th/],
    [add(60, 0, 4), /64th/],
  ] as const)
    expect(rejected(doc, [op]).error).toMatch(error)
})

it('a shared chord keeps its marks when one pitch moves', () => {
  const doc = score('C4+E4/4;tenuto;arp=up;1) r/4 r/2')
  const moved = undoable(doc, [
    reshape(1, { notes: [{ bar: 1, note: 1, pitch: 64 }], moveTicks: 48 }),
  ])
  expect(bar(moved)[0]).toEqual({
    pitch: 60,
    dur: { base: 4 },
    slur: { end: [1] },
    art: ['tenuto'],
    arp: 'up',
  })
  expect(bar(moved)[1]).toEqual({ pitch: 64, dur: { base: 4 } })
})

it('one edit across voices moves each pitch once and preserves the other voice in each bar', () => {
  const doc = score('C4+E4/4~ C4+E4/4 r/2 v2: G4/1')
  const moved = undoable(doc, [
    reshape(1, {
      notes: [
        { bar: 1, note: 1 },
        { bar: 1, note: 2 },
        { bar: 1, note: 1, voice: 2 },
      ],
      moveTicks: 144,
      semitones: 4,
    }),
  ])
  expect(read(moved).map((n) => [n.pitch, n.voice, n.start, n.ticks])).toEqual([
    [64, 1, 144, 96],
    [68, 1, 144, 96],
    [71, 2, 144, 192],
  ])
})

it('moving onto a marked attack refuses conflicting marks without losing either', () => {
  const doc = score('C4/4;p D4/4;f r/2')
  expect(rejected(doc, [reshape(1, { moveTicks: 48 })]).error).toMatch(/dyn/)
  expect(bar(doc).map((e) => e.dyn)).toEqual(['p', 'f', undefined])
})

it('changing velocity leaves the written ties and tuplet groups alone', () => {
  const doc = score('C4/8~C4;3:2/8 C4/8 E4/8 r/4 r/2')
  const next = undoable(doc, [reshape(2, { vel: 0.3 })])
  expect(bar(next)).toEqual(bar(doc).map((e, i) => (i < 2 ? { ...e, vel: 0.3 } : e)))
})

it('a moved chord pitch keeps its spelling and its own XML', () => {
  const doc = score('C4+Gb4/4;accent;2) r/4 r/2')
  bar(doc)[0]!.extra = [{ xml: '<cue/>' }, { pitch: 66, xml: '<fingering>2</fingering>' }]
  const moved = undoable(doc, [
    reshape(1, { notes: [{ bar: 1, note: 1, pitch: 66 }], moveTicks: 48 }),
  ])
  expect(bar(moved)[0]!.slur).toEqual({ end: [2] })
  expect(bar(moved)[0]!.extra).toEqual([{ xml: '<cue/>' }])
  expect(bar(moved)[1]).toMatchObject({
    pitch: 66,
    spelled: ['Gb4'],
    extra: [{ pitch: 66, xml: '<fingering>2</fingering>' }],
  })
})

it('a batch cannot hide a cut inside a tuplet by overwriting it', () => {
  const op = add(60, 0, 9)
  op.notes.push(...add(60, 0, 48).notes)
  expect(rejected(score(triplet), [op]).error).toContain('a tuplet is in the way')
})

it('overlapping notes in one batch keep only each earlier attack before the next', () => {
  const op = add(60, 0, 252)
  op.notes.push(...add(60, 48, 48).notes, ...add(60, 120, 12).notes)
  const doc = undoable(newScore(), [op])
  expect(read(doc).map((n) => [n.start, n.ticks])).toEqual([
    [0, 48],
    [48, 48],
    [120, 12],
  ])
})

it('seeded time edits agree with a list of sounding notes', () => {
  let doc = score(triplet + ' v2: C4+E4/2 r/2')
  const rng = mulberry32(321)
  const int = (n: number) => Math.floor(rng.next() * n)
  type Sound = Omit<PlayedNote, 'events'>
  const sound = ({ pitch, start, ticks, voice, vel }: Sound) => ({
    pitch,
    start,
    ticks,
    voice,
    vel,
  })
  const sorted = (list: Sound[]) =>
    list.map(sound).sort((a, b) => a.voice - b.voice || a.start - b.start || a.pitch - b.pitch)
  let model = sorted(read(doc))
  let accepted = 0
  for (let i = 0; i < 400; i++) {
    const old = model[int(model.length)]
    let op: object, next: Sound | undefined, source: Sound | undefined
    const vel = int(11) / 10
    if (!old || int(3) === 0) {
      const start = int(128) * 6
      const pitch = 60 + int(6),
        ticks = (1 + int(24)) * 6,
        voice = int(2) ? 1 : 2
      next = { pitch, ticks, voice, start, vel }
      op = {
        op: 'addNotesAt',
        section: 'a',
        voice,
        notes: [{ bar: 1 + Math.floor(start / 192), at: start % 192, pitch, ticks, vel }],
      }
    } else {
      source = old
      const { pitch, voice, start } = old
      const chain = read(doc).find(
        (n) => n.voice === voice && n.pitch === pitch && n.start === start,
      )!
      const ref = { ...chain.events[int(chain.events.length)], voice, pitch }
      const action = int(5)
      const moveTicks = action === 0 ? (int(33) - 16) * 6 : 0
      const lengthen = action === 1 ? (int(17) - 6) * 6 : 0
      const semitones = action === 2 ? int(7) - 3 : 0
      const change =
        action === 4
          ? { remove: true }
          : action === 3
            ? { vel }
            : { moveTicks, lengthen, semitones }
      op = reshape(1, { notes: [ref], ...change })
      if (action !== 4)
        next = {
          voice,
          start: start + moveTicks,
          ticks: old.ticks + lengthen,
          pitch: pitch + semitones,
          vel: action === 3 ? vel : old.vel,
        }
    }
    const result = applyMusicOps(doc, [op])
    if ('failure' in result) {
      expect(result.failure.error).toMatch(/tuplet|64th|before|after|3 ticks/)
      continue
    }
    accepted++
    model = model.filter((n) => n !== source)
    if (next) {
      for (const n of model)
        if (n.voice === next.voice && n.pitch === next.pitch && n.start < next.start + next.ticks)
          n.ticks = Math.min(n.ticks, next.start - n.start)
      model = model.filter((n) => n.ticks > 0)
      model.push(next)
    }
    full(result.doc)
    doc = parseMusicFile(serialize(result.doc))
    expect(sorted(read(doc)), JSON.stringify(op)).toEqual(sorted(model))
  }
  expect(accepted).toBeGreaterThan(300)
})
