// SPDX-License-Identifier: Apache-2.0
// Spacing from the content (docs/spec/music.md, Zoom and system spacing): each staff of a
// system gets the room its own notes, lyrics and marks need, from the data, before drawing.
import { beforeAll, describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  newScore,
  parseKey,
  type MusicDoc,
  type NoteEvent,
} from '@gladoffice/music-core'
import { layoutScore } from '../src/full-score'
import { COARSE_HEADER, lowerStaves, staffSpacing } from '../src/layout'
import { drawSystem, type DrawnBar, type SystemSpec } from '../src/notation'
import { staveNotes } from '../src/notation-notes'
import { fromNote, staffStepPitch } from '../src/staff-events'

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: (text: string) => ({
      width: 10 * Math.max(1, text.length),
      actualBoundingBoxAscent: 8,
      actualBoundingBoxDescent: 2,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 10,
      fontBoundingBoxAscent: 10,
      fontBoundingBoxDescent: 3,
    }),
  })) as unknown as HTMLCanvasElement['getContext']
})

/** The fixed spacing the editor used before: 144 px above, 152 between, 152 below. */
const fixedHeight = (staves: number) => 144 + (staves - 1) * 152 + 152
/** The distance from a stave's y to its top line (VexFlow's four spaces above). */
const ABOVE_LINES = 40

const q = (pitch: number, extra: Partial<NoteEvent> = {}): NoteEvent => ({
  pitch,
  dur: { base: 4 },
  ...extra,
})
const plain = [q(67), q(71), q(69), q(72)]

/** One 4/4 bar on treble staves, one list of events per staff. */
function system(staves: NoteEvent[][]): SystemSpec {
  return {
    width: 500,
    key: parseKey('C major')!,
    timeSig: [4, 4],
    staves: staves.map((_, k) => ({ track: `t${k}`, clef: 'treble' as const, tieIn: false })),
    bars: [
      {
        section: 'a',
        bar: 1,
        events: staves.map((events) => events.map(fromNote)),
        x: 16,
        width: 460,
        clefAndKey: true,
        time: true,
        end: 'final',
      },
    ],
  }
}

/** From the first staff's top line to the second's. */
const distance = (staves: NoteEvent[][]) => {
  const { staffTops } = staffSpacing(system(staves))
  return staffTops[1]! - staffTops[0]!
}

describe('music spacing', () => {
  it('music spacing: a staff is as far from the next as its notes, lyrics and marks need', () => {
    const base = distance([plain, plain])
    // plain notes inside the staff: two ledger lines of room, the next staff's name and
    // 14 px clear, far less than the old 152
    expect(base).toBeGreaterThanOrEqual(40 + 36)
    expect(base).toBeLessThan(120)
    const sung = (verses: number) =>
      plain.map((n, i) => ({
        ...n,
        lyric: Array.from({ length: verses }, (_, v) => ({
          text: `la${i}`,
          version: 'en',
          verse: v + 1,
        })),
      }))
    const one = distance([sung(1), plain])
    const two = distance([sung(2), plain])
    const three = distance([sung(3), plain])
    expect(one).toBeGreaterThan(base)
    // one more line per verse
    expect(two - one).toBe(20)
    expect(three - two).toBe(20)
    // dynamics and a pedal mark under the first staff, high notes over the second
    expect(distance([[q(67, { dyn: 'f' }), ...plain.slice(1)], plain])).toBeGreaterThan(base)
    expect(distance([[q(67, { pedal: 'down' }), ...plain.slice(1)], plain])).toBeGreaterThan(
      distance([[q(67, { dyn: 'f' }), ...plain.slice(1)], plain]),
    )
    expect(distance([plain, [q(96), q(91), q(93), q(89)]])).toBeGreaterThan(base + 20)
    // words above the second staff
    expect(
      distance([plain, [q(67, { words: ['dolce'], rehearsal: 'A' }), ...plain.slice(1)]]),
    ).toBeGreaterThan(base)
    // the staff tops are the staves' y, with the top line four spaces lower
    const spacing = staffSpacing(system([plain, plain]))
    expect(spacing.height).toBeGreaterThan(spacing.staffTops[1]! + ABOVE_LINES + 40)
  })

  it('a note written otherwise than its key spells it is drawn as written, under an ottava line too', () => {
    const key = parseKey('Bb major')!
    const keys = (event: NoteEvent, shift = 0) =>
      staveNotes([fromNote(event)], 'treble', key, 192, true, [shift])[0]!.getKeys()
    expect(keys(q(66))).toEqual(['gb/4'])
    expect(keys(q(66, { spelled: ['F#4'] }))).toEqual(['f#/4'])
    expect(keys(q(62, { chord: [66, 71], spelled: ['F#4', 'Cb5'] }), 12)).toEqual([
      'd/5',
      'f#/5',
      'cb/6',
    ])
    // the room it takes is its own line's: C flat 9 stands a line above B 8
    const high = (extra: Partial<NoteEvent>) => distance([plain, [q(119, extra), ...plain]])
    expect(high({ spelled: ['Cb9'] })).toBeGreaterThan(high({}))
  })

  it('music spacing: high notes, verses and dynamics push the next staff down so nothing overlaps', () => {
    const low: NoteEvent[] = [55, 57, 59, 60].map((pitch, i) =>
      q(pitch, {
        ...(i === 0 ? { dyn: 'ff' as const } : {}),
        lyric: [
          { text: `one${i}`, version: 'en', verse: 1 },
          { text: `two${i}`, version: 'en', verse: 2 },
          { text: `three${i}`, version: 'en', verse: 3 },
        ],
      }),
    )
    const high: NoteEvent[] = [96, 93, 98, 91].map((pitch) => q(pitch, { art: ['accent'] }))
    const spec = system([low, high, plain])
    const spaced = { ...spec, ...staffSpacing(spec) }
    const target = document.body.appendChild(document.createElement('div'))
    const bars: DrawnBar[] = drawSystem(target, spaced)
    const staves = bars[0]!.staves
    const svg = target.querySelector('svg')!
    // the first staff's lowest mark: its notes, its dynamic and its last verse
    const words = [...svg.querySelectorAll('.vf-music-lyrics text, .vf-annotation text')].map((t) =>
      Number(t.getAttribute('y')),
    )
    expect(words.length).toBeGreaterThan(4)
    const lowest = Math.max(
      ...words.map((y) => y + 4),
      ...staves[0]!.events.map((e) => e.box.y + e.box.h),
    )
    // the second staff's highest: its notes (with their ledger lines) and its name
    const highest = Math.min(staves[1]!.top - 28, ...staves[1]!.events.map((e) => e.box.y))
    expect(lowest + 14).toBeLessThanOrEqual(highest)
    const secondLowest = Math.max(
      staves[1]!.bottom,
      ...staves[1]!.events.map((e) => e.box.y + e.box.h),
    )
    expect(secondLowest + 14).toBeLessThanOrEqual(staves[2]!.top - 28)
    // the system ends below its last staff's room, and the drawing is that tall
    expect(spaced.height).toBeGreaterThan(staves[2]!.bottom + 20)
    expect(Number(svg.getAttribute('height'))).toBe(spaced.height)
    target.remove()
  })

  it("music spacing: a voice's rest moved clear of the other voice stays inside the drawing", () => {
    const rest: NoteEvent = { pitch: null, dur: { base: 4 } }
    const staves: NoteEvent[][] = [
      // voice 2 rests under middle C: its rest goes below the staff
      [
        q(60),
        q(60),
        q(60),
        q(60),
        { ...rest, voice: 2 },
        q(69, { voice: 2 }),
        q(69, { voice: 2, dur: { base: 2 } }),
      ],
      // voice 1 rests over voice 2's high A: its rest goes above the staff
      [
        rest,
        q(77),
        q(77, { dur: { base: 2 } }),
        ...[81, 81, 81, 81].map((p) => q(p, { voice: 2 })),
      ],
      // voices 2 and 4 rest under voices 1 and 3: voice 2's rest goes below voice 4's
      [
        ...[72, 72, 72, 72].map((p) => q(p)),
        ...[64, 64, 64, 64].map((p) => q(p, { voice: 3 })),
        { ...rest, voice: 2 },
        q(55, { voice: 2 }),
        q(55, { voice: 2, dur: { base: 2 } }),
        { ...rest, voice: 4 },
        q(53, { voice: 4 }),
        q(53, { voice: 4, dur: { base: 2 } }),
      ],
    ]
    for (const staff of staves) {
      const spec = system([staff])
      const spaced = { ...spec, ...staffSpacing(spec) }
      const target = document.body.appendChild(document.createElement('div'))
      const drawn = drawSystem(target, spaced)[0]!.staves[0]!
      const space = (drawn.bottom - drawn.top) / 4
      const rests = drawn.events.filter((e) => e.rest)
      expect(rests.length).toBeGreaterThan(0)
      for (const moved of rests) {
        const y = moved.heads[0]!
        expect(Math.abs(y - (drawn.top + drawn.bottom) / 2)).toBeGreaterThan(2 * space)
        // a quarter rest's ink is one and a half spaces each side of its line
        expect(y - 1.5 * space).toBeGreaterThanOrEqual(0)
        expect(y + 1.5 * space).toBeLessThanOrEqual(spaced.height)
      }
      target.remove()
    }
  })

  it('music spacing: a twelve-staff system of plain notes is at least a third shorter than with fixed spacing', () => {
    const doc: MusicDoc = newScore()
    const melody = doc.tracks.find((t) => t.kind === 'notes')!
    doc.tracks = Array.from({ length: 12 }, (_, k) => ({
      ...structuredClone(melody),
      id: `t${k}`,
      name: `Part ${k + 1}`,
    }))
    for (const bar of doc.sections[0]!.bars)
      bar.notes = Object.fromEntries(doc.tracks.map((t) => [t.id, plain]))
    const systems = layoutScore(doc, 960, false)
    expect(systems[0]!.spec.staves).toHaveLength(12)
    for (const s of systems) {
      expect(s.spec.staffTops).toHaveLength(12)
      expect(s.spec.height!).toBeLessThanOrEqual((fixedHeight(12) * 2) / 3)
    }
    // a melody alone is shorter than before too
    const one = newScore()
    one.tracks = one.tracks.filter((t) => t.kind === 'notes').slice(0, 1)
    for (const bar of one.sections[0]!.bars) bar.notes = { [one.tracks[0]!.id]: plain }
    expect(layoutScore(one, 960, false)[0]!.spec.height!).toBeLessThan(fixedHeight(1))
  })

  it('music spacing: on a coarse pointer the top band makes room for the 44 px bar-number strip', () => {
    const [system] = layoutScore(newScore(), 960, false)
    const lower = lowerStaves(system!, COARSE_HEADER)
    // the strip runs from 22 px to 66 px on touch, 48 px is the band at a fine pointer
    expect(22 + 44).toBeLessThanOrEqual(48 + COARSE_HEADER)
    expect(lower.spec.staffTops).toEqual(system!.spec.staffTops!.map((t) => t + COARSE_HEADER))
    expect(lower.spec.height).toBe(system!.spec.height! + COARSE_HEADER)
    // a changed drawing: the system is drawn again
    expect(lower.key).not.toBe(system!.key)
    expect(lowerStaves(system!, 0)).toBe(system)
  })
})

describe('music clefs (owner decision #5)', () => {
  it('alto and tenor staves draw notes and take clicks on their own lines', () => {
    const C = parseKey('C major')!
    // the middle line (four steps below the top line) of each clef
    expect(staffStepPitch('treble', 4, C)).toBe(71)
    expect(staffStepPitch('bass', 4, C)).toBe(50)
    expect(staffStepPitch('alto', 4, C)).toBe(60)
    expect(staffStepPitch('tenor', 4, C)).toBe(57)
    // the top line
    expect(staffStepPitch('alto', 0, C)).toBe(67)
    expect(staffStepPitch('tenor', 0, C)).toBe(64)
    // the score lays a track out in its own clef; a new cello starts in the bass clef
    const doc = newScore('Clefs')
    const result = applyMusicOps(doc, [
      { op: 'setTrackClef', track: 'melody', clef: 'alto' },
      { op: 'addTrack', preset: 'cello', id: 'cello' },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    const [first] = layoutScore(result.doc, 900, false)
    const clefs = Object.fromEntries(first!.spec.staves.map((s) => [s.track, s.clef]))
    expect(clefs).toMatchObject({ melody: 'alto', cello: 'bass' })
    // and VexFlow draws an alto staff with a note on it
    const spec = system([[q(60), q(62), q(64), q(65)]])
    spec.staves[0]!.clef = 'alto'
    const host = document.body.appendChild(document.createElement('div'))
    const drawn = drawSystem(host, spec)
    expect(drawn[0]!.staves[0]!.events.length).toBe(4)
    host.remove()
  })

  it('music layout: a bar is wide enough for the accidentals of its chords', () => {
    const doc = newScore()
    doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
    const dense = Array.from({ length: 16 }, (_, i) => {
      const pitch = 60 + (i % 2)
      return q(pitch, { dur: { base: 16 }, chord: [pitch + 3, pitch + 7, pitch + 10] })
    })
    const simple = Array.from({ length: 4 }, () => q(60))
    doc.sections[0]!.bars = [dense, simple, simple].map((melody) => ({ notes: { melody } }))
    const host = document.createElement('div')
    for (const { spec } of layoutScore(doc, 1000, false))
      for (const drawn of drawSystem(host, spec))
        for (const { box } of drawn.staves.flatMap((s) => s.events))
          expect(box.x + box.w).toBeLessThanOrEqual(drawn.x + drawn.width)
    // no accidentals: as wide as the notes' values make it
    doc.sections[0]!.bars = [{ notes: { melody: simple } }]
    expect(layoutScore(doc, 2000, false)[0]!.spec.bars[0]!.width).toBe(28 + 4 * 36 + 44 + 28)
  })

  it('music layout: changing the first syllable of a system changes the previous system’s key when its joining changes', () => {
    const split = (next: string) => {
      const doc = newScore()
      doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
      doc.lyrics = { default: 'ar', versions: { ar: { lang: 'ar' } } }
      const sing = (text: string, syllabic: 'begin' | 'end') => [{ text, version: 'ar', syllabic }]
      doc.sections[0]!.bars = [
        { notes: { melody: [q(67, { dur: { base: 1 }, lyric: sing('حب', 'begin') })] } },
        { notes: { melody: [q(69, { dur: { base: 1 }, lyric: sing(next, 'end') })] } },
      ]
      return layoutScore(doc, 200, false)
    }
    const joined = split('لو')
    const apart = split('ءا')
    expect(joined.length).toBe(2)
    // ل joins back, so حب draws with a tatweel; ء does not, so it draws without one
    expect(joined[0]!.key).not.toBe(apart[0]!.key)
    const host = document.createElement('div')
    const words = (spec: (typeof joined)[number]['spec']) => {
      drawSystem(host, spec)
      return [...host.querySelectorAll('.vf-music-lyrics text')].map((t) => t.textContent)
    }
    expect(words(joined[0]!.spec)).toEqual(['حب\u{640}'])
    expect(words(apart[0]!.spec)).toEqual(['حب'])
  })
})
