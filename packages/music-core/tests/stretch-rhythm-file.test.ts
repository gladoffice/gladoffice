// SPDX-License-Identifier: Apache-2.0
// stretchRhythm keeps every score a readable file and loses nothing (docs/spec/music/format-ops.md, Song ops).
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  arrange,
  loadStretchRhythm,
  newScore,
  parseMusicFile,
  secondsAt,
  serializeText,
  timeline,
  type MusicDoc,
} from '../src'
import { writeEvents } from '../src/file-text'
import { rejected, undoable } from './helpers'

beforeAll(loadStretchRhythm)

const piece = (id: string): MusicDoc =>
  parseMusicFile(
    readFileSync(new URL(`../../music-library/library/pieces/${id}.gladmusic`, import.meta.url)),
  )
const score = (notes: string, ops: unknown[] = []): MusicDoc =>
  undoable(newScore(), [{ op: 'setBarNotes', section: 'a', bar: 1, notes }, ...ops])
const line = (doc: MusicDoc, bar: number) =>
  writeEvents(doc.sections[0]!.bars[bar - 1]!.notes.melody ?? [], 'C major')
const q = (pitch: number | null) => ({ pitch, dur: { base: 4 as const } })
const w = (pitch: number | null) => ({ pitch, dur: { base: 1 as const } })

describe('music ops stretchRhythm and the file', () => {
  it('music ops stretchRhythm results always open as a .gladmusic file', () => {
    // Ravel's Pavane, bar 7: a tempo change at tick 173 halves to the tick before 86.5
    const ravel = piece('classical-ravel-pavane')
    const section = ravel.sections[0]!.id
    const halved = undoable(ravel, [
      { op: 'stretchRhythm', factor: 0.5, section, bar: 7, toBar: 7 },
    ])
    expect(halved.sections[0]!.bars[6]!.tempoAt!.map((t) => t.at)).toEqual([72, 84, 86, 89])
    // five voices of 32nds in two bars of 16/4 merge into more events than a bar may hold
    const busy = 'C4/32 '.repeat(128).trim()
    const full = [busy, ...[2, 3, 4, 5].map((v) => `v${v}: ${busy}`)].join(' ')
    const crowded = undoable(newScore(), [
      { op: 'setGlobal', timeSig: [16, 4] },
      { op: 'setBarNotes', section: 'a', bar: 1, notes: `${full} | ${full}` },
    ])
    const before = serializeText(crowded)
    const failure = rejected(crowded, [
      { op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 1, toBar: 2 },
    ])
    expect(failure.error).toMatch(/would not open as a score/)
    expect(serializeText(crowded)).toBe(before)
    // 33 tempo changes in each of two bars merge into more than 64
    const tempos = (odd: number) =>
      Array.from({ length: 33 }, (_, i) => ({ at: 2 + i * 4 + odd * 2, bpm: 60 + i }))
    const busyTempo = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 1, tempoAt: tempos(0) },
      { op: 'setBar', section: 'a', bar: 2, tempoAt: tempos(1) },
    ])
    // (refused by the check every op ends with, which names the bar)
    expect(rejected(busyTempo, [{ op: 'stretchRhythm', factor: 0.5 }]).error).toMatch(
      /A bar 1: a bar keeps at most 64 tempo changes/,
    )
  })

  it('music ops stretchRhythm refuses to split a two-note tremolo across a bar line', () => {
    expect(
      rejected(score('C4/2;trem=2,pair D4/2'), [{ op: 'stretchRhythm', factor: 2 }]).error,
    ).toMatch(/two-note tremolo/)
    // Grieg's Morning Mood, bar 86
    const grieg = piece('classical-grieg-morning')
    const section = grieg.sections[0]!.id
    expect(
      rejected(grieg, [{ op: 'stretchRhythm', factor: 2, section, bar: 86, toBar: 86 }]).error,
    ).toMatch(/two-note tremolo/)
  })

  it('music ops stretchRhythm never drops grace notes and refuses an overfull bar', () => {
    const graced = newScore()
    graced.sections[0]!.bars[0]!.notes.melody = [
      w(60),
      { pitch: 62, dur: { base: 8 }, grace: 'acciaccatura' },
    ]
    graced.sections[0]!.bars[1]!.notes.melody = [w(64)]
    const doubled = undoable(graced, [{ op: 'stretchRhythm', factor: 2, section: 'a', bar: 1 }])
    const all = doubled.sections[0]!.bars.flatMap((b) => b.notes.melody ?? [])
    expect(all.filter((e) => e.grace).map((e) => [e.pitch, e.dur.base])).toEqual([[62, 4]])
    // where it was written: after the last note of the old bar, now the second new bar
    expect(doubled.sections[0]!.bars[1]!.notes.melody!.at(-1)).toMatchObject({
      pitch: 62,
      grace: 'acciaccatura',
    })
    expect(doubled.sections[0]!.bars[2]!.notes.melody![0]!.pitch).toBe(64)
    // halving merges it into the bar of the note after it, before that note
    const halved = undoable(graced, [{ op: 'stretchRhythm', factor: 0.5 }])
    expect(halved.sections[0]!.bars[0]!.notes.melody!.map((e) => e.pitch)).toEqual([60, 62, 64])
    const overfull = newScore()
    overfull.sections[0]!.bars[0]!.notes.melody = [w(60), q(62)]
    expect(rejected(overfull, [{ op: 'stretchRhythm', factor: 2 }]).error).toMatch(
      /fuller than its time signature/,
    )
  })

  it('music ops stretchRhythm keeps both notes of a two-note tremolo in one bar', () => {
    // the pair's second note would be cut by the new bar line
    expect(
      rejected(score('r/8 C4/4;trem=2,pair D4/4 r/4.'), [{ op: 'stretchRhythm', factor: 2 }]).error,
    ).toMatch(/two-note tremolo/)
  })

  it('music ops stretchRhythm keeps the written rests of every voice', () => {
    const doc = newScore()
    doc.sections[0]!.bars[0]!.notes.melody = [
      w(60),
      ...[0, 1, 2, 3].map(() => ({ ...q(null), voice: 2 as const })),
    ]
    const doubled = undoable(doc, [{ op: 'stretchRhythm', factor: 2, section: 'a', bar: 1 }])
    for (const b of [0, 1])
      expect(
        doubled.sections[0]!.bars[b]!.notes.melody!.filter((e) => e.voice === 2).map(
          (e) => e.dur.base,
        ),
      ).toEqual([2, 2])
  })

  it('music ops stretchRhythm refuses an underfull bar whose last note is tied', () => {
    const doc = newScore()
    doc.sections[0]!.bars[0]!.notes.melody = [{ ...q(60), tie: true }]
    doc.sections[0]!.bars[1]!.notes.melody = [w(60)]
    expect(
      rejected(doc, [{ op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 1, toBar: 1 }]).error,
    ).toMatch(/tied/)
  })

  it('music ops stretchRhythm refuses, never throws, a bar it cannot split on the grid', () => {
    // a readable 100-tick pickup: a new bar line would fall off the 64th grid
    const doc = newScore()
    doc.sections[0]!.bars[0]!.partial = 100
    doc.sections[0]!.bars[0]!.notes.melody = [{ pitch: 60, dur: { base: 64 } }]
    let result: ReturnType<typeof applyMusicOps> | undefined
    expect(() => {
      result = applyMusicOps(doc, [{ op: 'stretchRhythm', factor: 2, section: 'a', bar: 1 }])
    }).not.toThrow()
    const done = result as ReturnType<typeof applyMusicOps> | undefined
    expect(done && 'failure' in done && done.failure.op).toBe('stretchRhythm')
  })

  it('music ops stretchRhythm reads the whole score once at the end of its batch', () => {
    // another section already broken (no op does that any more; a bug could): the batch is
    // refused at the stretch, as the whole score is checked, not only the stretched section
    const doc = undoable(newScore(), [{ op: 'addSection', name: 'B', id: 'b' }])
    doc.sections[1]!.bars[0]!.tempoAt = [{ at: 999, bpm: 90 }]
    const failure = rejected(doc, [
      { op: 'stretchRhythm', factor: 2, section: 'a', bar: 1, toBar: 1 },
    ])
    expect(failure).toMatchObject({ index: 0, op: 'stretchRhythm' })
    expect(failure.error).toMatch(/B bar 1: a tempo change .* lies past the bar's end/)
    // every op leaves a score that opens: the damage is repaired before the stretch
    const repaired = undoable(doc, [
      { op: 'setBar', section: 'b', bar: 1, tempoAt: null },
      { op: 'stretchRhythm', factor: 2, section: 'a', bar: 1, toBar: 1 },
    ])
    expect(repaired.sections[0]!.bars).toHaveLength(5)
    // of two stretches, the one after which the score no longer opens is named
    const tempos = (odd: number) =>
      Array.from({ length: 33 }, (_, i) => ({ at: 2 + i * 4 + odd * 2, bpm: 60 + i }))
    const busy = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 1, tempoAt: tempos(0) },
      { op: 'setBar', section: 'a', bar: 2, tempoAt: tempos(1) },
    ])
    expect(
      rejected(busy, [
        { op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 1, toBar: 2 },
        { op: 'stretchRhythm', factor: 2, section: 'a', bar: 3, toBar: 3 },
      ]).index,
    ).toBe(0)
  })

  it('music ops stretchRhythm halves the bar a ramp ends in to its music alone', () => {
    // a 3-bar ramp over 4 bars of whole notes: bar 3, where it ends, keeps no rests after it
    const doc = score('C4/1 | D4/1 | E4/1 | F4/1', [
      { op: 'setBar', section: 'a', bar: 1, ramp: { bpm: 60, bars: 3 } },
    ])
    const halved = undoable(doc, [{ op: 'stretchRhythm', factor: 0.5 }])
    const bars = halved.sections[0]!.bars
    expect(bars).toHaveLength(3)
    expect(bars[1]!.partial).toBe(96)
    expect(line(halved, 2)).toBe('E4/2')
    expect(bars[0]!.ramp).toEqual({ bpm: 60, bars: 2 })
    // a ramp a bar tempo cut short: its written last bar (3) halves alone too, as playback
    // spreads the ramp over it; a tie out of it is no padding, so it holds
    const cut = score('C4/1 | D4/1 | E4/1~ | E4/1', [
      { op: 'setBar', section: 'a', bar: 1, ramp: { bpm: 60, bars: 3 } },
      { op: 'setBar', section: 'a', bar: 2, tempo: 110 },
    ])
    const tied = undoable(cut, [
      { op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 3, toBar: 4 },
    ])
    expect([line(tied, 3), line(tied, 4)]).toEqual(['E4/2~', 'E4/2 r/2'])
    expect(tied.sections[0]!.bars[2]!.partial).toBe(96)
  })

  it('music ops stretchRhythm puts a turnaround chord at the end of a halved song on the last beat', () => {
    // D on the last beat of the last bar: a common ending, not refused
    const doc = undoable(newScore(), [
      { op: 'deleteBar', section: 'a', bar: 4 },
      { op: 'deleteBar', section: 'a', bar: 3 },
      { op: 'setChord', section: 'a', bar: 2, beat: 4, symbol: 'D' },
    ])
    const halved = undoable(doc, [{ op: 'stretchRhythm', factor: 0.5 }])
    expect(halved.sections[0]!.bars[0]!.chords!.map((c) => `${c.beat}:${c.symbol}`)).toEqual([
      '1:C',
      '3:Am',
      '4:D',
    ])
  })

  it('music ops stretchRhythm keeps a tremolo after a tuplet that ends on the bar line', () => {
    const doc = undoable(score('E4/8;7:4/8 E4/8 E4/8 E4/8 E4/8 E4/8 E4/8 D4/4;trem=2,pair E4/4'), [
      { op: 'stretchRhythm', factor: 2, section: 'a', bar: 1, toBar: 1 },
    ])
    expect(line(doc, 2)).toMatch(/^D4\/2;trem=2,pair E4\/2/)
  })

  it("music ops stretchRhythm keeps a cut ramp's rate before the cut", () => {
    // a 2-bar ramp cut by a bar tempo at bar 2: playback spreads it over both written
    // bars, so bar 1 must take half its time once halved (its written last bar alone)
    const doc = score('C4/1 | D4/1 | E4/1 | F4/1', [
      { op: 'setBar', section: 'a', bar: 1, ramp: { bpm: 60, bars: 2 } },
      { op: 'setBar', section: 'a', bar: 2, tempo: 110 },
    ])
    const halved = undoable(doc, [{ op: 'stretchRhythm', factor: 0.5 }])
    // the seconds bar 1's music lasts, from the timeline's beats
    const firstBar = (d: MusicDoc) => {
      const at = arrange(d)
      const [b0, b1] = timeline(d)
      return secondsAt(at, b1!.start) - secondsAt(at, b0!.start)
    }
    // (to a thousandth of a second: the arranger steps through a ramp; a wrong ramp length
    // is off by a tenth of the bar)
    expect(firstBar(halved)).toBeCloseTo(firstBar(doc) / 2, 3)
  })

  it('music ops stretchRhythm halves every bar a cut ramp is spread over', () => {
    // bar 1 has no partner (bar 2 starts a ramp) and bar 2's mid-bar tempo hides that its
    // ramp cuts the first one: padded with rests, bar 1 would stretch its ramp by half
    const doc = score('C4/1 | D4/1 | E4/1 | F4/1', [
      { op: 'setBar', section: 'a', bar: 1, ramp: { bpm: 200, bars: 2 } },
      { op: 'setBar', section: 'a', bar: 2, ramp: { bpm: 60, bars: 2 } },
      { op: 'setBar', section: 'a', bar: 2, tempoAt: [{ at: 96, bpm: 110 }] },
    ])
    const halved = undoable(doc, [{ op: 'stretchRhythm', factor: 0.5 }])
    const seconds = (d: MusicDoc, beats: number) => secondsAt(arrange(d), beats)
    for (const beat of [4, 8, 12])
      expect(seconds(halved, beat / 2)).toBeCloseTo(seconds(doc, beat) / 2, 2)
  })

  it('music ops stretchRhythm never pairs the bar a ramp ends in', () => {
    const doc = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 1, ramp: { bpm: 60, bars: 3 } },
      { op: 'stretchRhythm', factor: 0.5 },
    ])
    const bars = doc.sections[0]!.bars
    // bars 1 and 2 merge; bar 3, where the ramp ends, stays alone; bar 4 after it
    expect(bars).toHaveLength(3)
    expect(bars[0]!.ramp).toEqual({ bpm: 60, bars: 2 })
  })

  it('music ops stretchRhythm refuses a chord pushed onto the next bar of the range', () => {
    // D at bar 2 beat 4 lands on beat 4½ of the merged bar: the next beat is bar 3's F
    const doc = undoable(newScore(), [
      { op: 'setChord', section: 'a', bar: 2, beat: 4, symbol: 'D' },
    ])
    expect(
      rejected(doc, [{ op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 1, toBar: 2 }]).error,
    ).toMatch(/two chord symbols would land on beat 1 of A bar 2/)
  })

  it('music ops stretchRhythm adds no first voice a track does not write', () => {
    // voices 2 to 5 alone, 32 thirty-seconds each: the merged bar holds 256 events
    const busy = 'C4/32 '.repeat(32).trim()
    const full = [2, 3, 4, 5].map((v) => `v${v}: ${busy}`).join(' ')
    const doc = newScore()
    const voices = score(`${full} | ${full}`).sections[0]!.bars
    doc.sections[0]!.bars[0]!.notes.melody = voices[0]!.notes.melody!.filter((e) => e.voice)
    doc.sections[0]!.bars[1]!.notes.melody = voices[1]!.notes.melody!.filter((e) => e.voice)
    const merged = undoable(doc, [
      { op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 1, toBar: 2 },
    ]).sections[0]!.bars[0]!.notes.melody!
    expect(merged).toHaveLength(256)
    expect(merged.some((e) => !e.voice)).toBe(false)
  })

  it('music ops stretchRhythm keeps a mid-bar tempo that ended a ramp mid-bar', () => {
    const doc = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 1, tempo: 100, ramp: { bpm: 60, bars: 2 } },
      { op: 'setBar', section: 'a', bar: 1, tempoAt: [{ at: 1, bpm: 120 }] },
    ])
    const bar = undoable(doc, [{ op: 'stretchRhythm', factor: 0.5 }]).sections[0]!.bars[0]!
    expect(bar.tempo).toBe(100)
    expect(bar.tempoAt).toEqual([{ at: 1, bpm: 120 }])
  })

  it('music ops stretchRhythm refuses a ramp that would pass 512 bars', () => {
    const doc = undoable(newScore(), [
      ...Array.from({ length: 508 }, () => ({ op: 'addBar', section: 'a' })),
      { op: 'setBar', section: 'a', bar: 1, ramp: { bpm: 60, bars: 512 } },
    ])
    expect(
      rejected(doc, [{ op: 'stretchRhythm', factor: 2, section: 'a', bar: 2, toBar: 2 }]).error,
    ).toMatch(/more than 512 bars/)
  })

  it('music ops stretchRhythm refuses a ramp that starts mid-bar in the range', () => {
    const doc = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 2, ramp: { bpm: 60, bars: 2, at: 96 } },
    ])
    expect(
      rejected(doc, [{ op: 'stretchRhythm', factor: 2, section: 'a', bar: 2, toBar: 3 }]).error,
    ).toMatch(/A bar 2: a ramp that starts inside a bar cannot be stretched/)
    // one before the range keeps its place and grows with the music it covers
    const later = undoable(doc, [
      { op: 'stretchRhythm', factor: 2, section: 'a', bar: 3, toBar: 3 },
    ])
    expect(later.sections[0]!.bars[1]!.ramp).toEqual({ bpm: 60, bars: 3, at: 96 })
  })

  it('music ops stretchRhythm keeps onsets when halving an underfull bar', () => {
    const doc = newScore()
    doc.sections[0]!.bars[0]!.notes.melody = [q(60)]
    doc.sections[0]!.bars[1]!.notes.melody = [w(62)]
    const halved = undoable(doc, [{ op: 'stretchRhythm', factor: 0.5 }])
    expect(line(halved, 1)).toBe('C4/8 r/4. D4/2')
  })

  it('music ops stretchRhythm refuses to pad a bar inside a tied note', () => {
    const doc = score('C4/1~ | C4/1', [{ op: 'setBar', section: 'a', bar: 2, key: 'G major' }])
    expect(rejected(doc, [{ op: 'stretchRhythm', factor: 0.5 }]).error).toMatch(/tied/)
  })

  it('music ops stretchRhythm keeps written rests', () => {
    const doc = newScore()
    doc.sections[0]!.bars[0]!.notes.melody = [q(null), q(null), q(null), q(null)]
    const doubled = undoable(doc, [{ op: 'stretchRhythm', factor: 2, section: 'a', bar: 1 }])
    expect([line(doubled, 1), line(doubled, 2)]).toEqual(['r/2 r/2', 'r/2 r/2'])
    // a bar with no notes for the track stays without them
    expect(doubled.sections[0]!.bars[2]!.notes.melody).toBeUndefined()
  })

  it('music ops stretchRhythm refuses chords that round onto one beat across a bar line', () => {
    // E at bar 2 beat 4 lands on beat 4½ of the merged bar: the next beat is bar 3's F
    const doc = undoable(newScore(), [
      { op: 'setChord', section: 'a', bar: 2, beat: 4, symbol: 'E' },
    ])
    expect(rejected(doc, [{ op: 'stretchRhythm', factor: 0.5 }]).error).toMatch(/two chord symbols/)
  })

  it('music ops stretchRhythm scales a ramp that overlaps the range', () => {
    const doc = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 1, ramp: { bpm: 60, bars: 2 } },
      { op: 'stretchRhythm', factor: 2, section: 'a', bar: 2, toBar: 2 },
    ])
    // the ramp still ends where the old bar 2 ends: bar 3
    expect(doc.sections[0]!.bars[0]!.ramp).toEqual({ bpm: 60, bars: 3 })
  })

  it('music ops stretchRhythm keeps voltas and pattern overrides on every new bar', () => {
    const doc = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 2, ending: [2] },
      { op: 'setTrackPattern', track: 'bass', section: 'a', bar: 2, pattern: null },
      { op: 'stretchRhythm', factor: 2 },
    ])
    const bars = doc.sections[0]!.bars
    for (const b of [2, 3]) {
      expect(bars[b]!.ending).toEqual([2])
      expect(bars[b]!.patterns).toEqual({ bass: null })
    }
    expect(bars[1]!.ending).toBeUndefined()
    expect(bars[4]!.patterns).toBeUndefined()
  })
})
