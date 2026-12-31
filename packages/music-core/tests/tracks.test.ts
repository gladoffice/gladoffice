// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  arrange,
  defaultTracks,
  loadLateOps,
  musicOpCatalogBody,
  newScore,
  parseMusicFile,
  renderScore,
  serialize,
  trackClef,
  type MusicDoc,
} from '../src'
import { MAX_TRACKS } from '../src/file'
import { rejected, sample, undoable } from './helpers'

beforeAll(loadLateOps)

const ids = (doc: MusicDoc) => doc.tracks.map((t) => t.id)
const track = (doc: MusicDoc, id: string) => doc.tracks.find((t) => t.id === id)!

describe('music track ops', () => {
  it("music ops addTrack adds notes and auto tracks with their role's defaults", () => {
    const doc = undoable(newScore(), [
      { op: 'addTrack' },
      { op: 'addTrack', kind: 'notes', role: 'bass', name: 'Low line' },
      { op: 'addTrack', kind: 'notes', preset: 'cello' },
      { op: 'addTrack', kind: 'auto', role: 'drums', drum: 'snare', at: 1 },
      { op: 'addTrack', kind: 'auto', role: 'pad', preset: 'stringPad', id: 'strings' },
    ])
    const defaults = defaultTracks()
    expect(ids(doc)).toEqual([
      'snare-2',
      'melody',
      'pad',
      'arp',
      'bass',
      'kick',
      'snare',
      'hat',
      'melody-2',
      'low-line',
      'melody-3',
      'strings',
    ])
    const melody = track(doc, 'melody-2')
    expect(melody).toMatchObject({ name: 'Melody', kind: 'notes', mix: defaults[0]!.mix })
    expect(melody.instrument.preset).toBe('epiano')
    const low = track(doc, 'low-line')
    expect(low).toMatchObject({ name: 'Low line', kind: 'notes' })
    expect(low.instrument.preset).toBe('bass')
    expect(low.mix).toEqual(defaults.find((t) => t.id === 'bass')!.mix)
    expect(low.role).toBeUndefined()
    // a bowed string takes its seat from the default import mix
    expect(track(doc, 'melody-3').mix).toMatchObject({ pan: -0.2, gainDb: 0, reverbSend: 0.3 })
    const snare = track(doc, 'snare-2')
    expect(snare).toMatchObject({ kind: 'auto', role: 'drums', name: 'Snare' })
    expect(snare.pattern).toEqual(defaults.find((t) => t.id === 'snare')!.pattern)
    const strings = track(doc, 'strings')
    expect(strings.instrument.preset).toBe('stringPad')
    expect(strings.pattern).toEqual({ role: 'pad', low: 57 })
    // a drum row fits the global time signature
    const waltz = undoable(newScore(), [
      { op: 'setGlobal', timeSig: [3, 4] },
      { op: 'addTrack', kind: 'auto', role: 'drums' },
    ])
    expect(waltz.tracks.at(-1)!.pattern).toMatchObject({ role: 'drums' })
    expect((waltz.tracks.at(-1)!.pattern as { steps: number[] }).steps).toHaveLength(12)
    expect(rejected(newScore(), [{ op: 'addTrack', kind: 'auto' }]).error).toMatch(/role/)
    expect(rejected(newScore(), [{ op: 'addTrack', kind: 'auto', role: 'melody' }]).error).toMatch(
      /melody/,
    )
    expect(rejected(newScore(), [{ op: 'addTrack', id: 'pad' }]).error).toMatch(/taken/)
  })

  it('music ops addTrack and duplicateTrack respect the track limit', () => {
    const fill = Array.from({ length: MAX_TRACKS - 7 }, () => ({ op: 'addTrack' }))
    const full = undoable(newScore(), fill)
    expect(full.tracks).toHaveLength(MAX_TRACKS)
    expect(rejected(full, [{ op: 'addTrack' }]).error).toMatch(/64/)
    expect(rejected(full, [{ op: 'duplicateTrack', track: 'pad' }]).error).toMatch(/64/)
  })

  it('music ops deleteTrack removes its notes and overrides and keeps one track', () => {
    const before = sample()
    const doc = undoable(before, [
      { op: 'deleteTrack', track: 'low' },
      { op: 'deleteTrack', track: 'kick' },
    ])
    expect(ids(doc)).toEqual(['melody', 'pad', 'arp', 'bass', 'snare', 'hat'])
    for (const section of doc.sections) {
      expect(section.patterns?.kick).toBeUndefined()
      for (const bar of section.bars) {
        expect(bar.notes.low).toBeUndefined()
        expect(bar.patterns?.kick).toBeUndefined()
      }
    }
    const one = undoable(
      newScore(),
      ['pad', 'arp', 'bass', 'kick', 'snare', 'hat'].map((t) => ({ op: 'deleteTrack', track: t })),
    )
    expect(ids(one)).toEqual(['melody'])
    expect(rejected(one, [{ op: 'deleteTrack', track: 'melody' }]).error).toMatch(/at least one/)
  })

  it('music ops duplicateTrack copies notes, overrides, instrument and mix', () => {
    const doc = undoable(sample(), [
      { op: 'setTrackMix', track: 'melody', pan: 0.3, solo: true },
      { op: 'duplicateTrack', track: 'melody' },
      { op: 'duplicateTrack', track: 'kick', name: 'Kick 2' },
    ])
    expect(ids(doc).slice(0, 3)).toEqual(['melody', 'melody-2', 'low'])
    const copy = track(doc, 'melody-2')
    expect(copy.name).toBe('Melody')
    expect(copy.instrument).toEqual(track(doc, 'melody').instrument)
    expect(copy.mix).toEqual(track(doc, 'melody').mix)
    for (const section of doc.sections)
      for (const bar of section.bars) expect(bar.notes['melody-2']).toEqual(bar.notes.melody)
    expect(track(doc, 'kick-2').name).toBe('Kick 2')
    const intro = doc.sections.find((s) => s.id === 'intro')!
    expect(intro.patterns!['kick-2']).toEqual(intro.patterns!.kick)
  })

  it('music ops moveTrack reorders the tracks', () => {
    const doc = undoable(newScore(), [
      { op: 'moveTrack', track: 'hat', to: 1 },
      { op: 'moveTrack', track: 'melody', to: 7 },
    ])
    expect(ids(doc)).toEqual(['hat', 'pad', 'arp', 'bass', 'kick', 'snare', 'melody'])
    expect(rejected(doc, [{ op: 'moveTrack', track: 'hat', to: 8 }]).reason).toBe('out_of_range')
  })

  it('music ops setTrackName renames a track, trims the name and rejects a blank one', () => {
    const doc = undoable(newScore(), [
      { op: 'setTrackName', track: 'melody', name: '  Violin I  ' },
      { op: 'setTrackName', track: 'kick', name: 'Grosse Caisse — 低音鼓' },
    ])
    expect(track(doc, 'melody').name).toBe('Violin I')
    expect(track(doc, 'kick').name).toBe('Grosse Caisse — 低音鼓')
    expect(rejected(doc, [{ op: 'setTrackName', track: 'melody', name: '   ' }]).reason).toBe(
      'op_rejected',
    )
    expect(rejected(doc, [{ op: 'setTrackName', track: 'melody', name: '' }]).reason).toBe(
      'op_rejected',
    )
    expect(
      rejected(doc, [{ op: 'setTrackName', track: 'melody', name: 'x'.repeat(81) }]).reason,
    ).toBe('op_rejected')
    expect(
      track(
        undoable(doc, [{ op: 'setTrackName', track: 'melody', name: 'x'.repeat(80) }]),
        'melody',
      ).name,
    ).toHaveLength(80)
    expect(rejected(doc, [{ op: 'setTrackName', track: 'nope', name: 'A' }]).reason).toBe(
      'target_not_found',
    )
  })

  it("music ops setTrackName is one undoable step and keeps the track's id, notes and sound", () => {
    const before = sample()
    const doc = undoable(before, [{ op: 'setTrackName', track: 'melody', name: 'Lead voice' }])
    expect(ids(doc)).toEqual(ids(before))
    const renamed = (d: MusicDoc) => ({ ...d, tracks: d.tracks.map((t) => ({ ...t, name: '' })) })
    expect(renamed(doc)).toEqual(renamed(before))
    expect(track(doc, 'melody').name).toBe('Lead voice')
    // it is a tracks op in the agent's catalog
    const entry = musicOpCatalogBody().ops.find((o) => o.op === 'setTrackName')!
    expect(entry.group).toBe('tracks')
    expect(entry.examples?.length).toBeGreaterThan(0)
  })
})

describe('music freeze', () => {
  const eventsOf = (doc: MusicDoc, id: string) =>
    arrange(doc).tracks.find((t) => t.track.id === id)!.events

  it("music ops freezeTrack writes the arranger's events and renders bit-identically", () => {
    // a score with a melody, a repeated section and every kind of auto track
    let doc = undoable(newScore(), [
      { op: 'setNote', section: 'a', bar: 1, note: 1, pitch: 'E5', dur: '2' },
      { op: 'setChord', section: 'a', bar: 2, beat: 3, symbol: 'Dm7' },
      { op: 'setChord', section: 'a', bar: 3, symbol: null },
      { op: 'setForm', form: ['a', 'a'] },
      {
        op: 'setTrackPattern',
        track: 'bass',
        pattern: {
          role: 'bass',
          low: 38,
          hits: [
            { beat: 0, dur: 1.5, interval: 0 },
            { beat: 0, dur: 4, interval: 12 },
            { beat: 2, dur: 1, interval: 7 },
          ],
        },
      },
    ])
    const autos = doc.tracks.filter((t) => t.kind === 'auto').map((t) => t.id)
    const before = renderScore(doc)
    const events = Object.fromEntries(autos.map((id) => [id, eventsOf(doc, id)]))
    doc = undoable(
      doc,
      autos.map((track) => ({ op: 'freezeTrack', track })),
    )
    for (const id of autos) {
      const t = track(doc, id)
      expect(t.kind).toBe('notes')
      expect(t.role).toBeUndefined()
      expect(t.pattern).toBeUndefined()
      expect(eventsOf(doc, id)).toEqual(events[id])
    }
    // the pad's chords are blended notes; the overlapping bass hits take voice 2
    const bar1 = doc.sections[0]!.bars[0]!
    expect(bar1.notes.pad![0]).toMatchObject({ pitch: 60, chord: [64, 67], blend: true })
    expect(new Set(bar1.notes.bass!.map((e) => e.voice ?? 1))).toEqual(new Set([1, 2]))
    const after = renderScore(doc)
    expect(after.left.length).toBe(before.left.length)
    expect(Buffer.from(after.left.buffer).equals(Buffer.from(before.left.buffer))).toBe(true)
    expect(Buffer.from(after.right.buffer).equals(Buffer.from(before.right.buffer))).toBe(true)
  })

  it('music ops freezeTrack renders the sample bit-identically', () => {
    let doc = sample()
    const autos = doc.tracks.filter((t) => t.kind === 'auto').map((t) => t.id)
    const before = renderScore(doc)
    doc = undoable(
      doc,
      autos.map((track) => ({ op: 'freezeTrack', track })),
    )
    for (const section of doc.sections) {
      expect(section.patterns).toBeUndefined()
      for (const bar of section.bars) expect(bar.patterns).toBeUndefined()
    }
    const after = renderScore(doc)
    expect(Buffer.from(after.left.buffer).equals(Buffer.from(before.left.buffer))).toBe(true)
    expect(Buffer.from(after.right.buffer).equals(Buffer.from(before.right.buffer))).toBe(true)
  })

  it('music ops freezeTrack rejects off-grid events and bars that differ between passes', () => {
    const offGrid = undoable(newScore(), [
      {
        op: 'setTrackPattern',
        track: 'bass',
        pattern: { role: 'bass', low: 38, hits: [{ beat: 0.3, dur: 1, interval: 0 }] },
      },
    ])
    expect(rejected(offGrid, [{ op: 'freezeTrack', track: 'bass' }]).error).toMatch(/grid/)
    // section b starts without a chord: it continues A's last chord, then its own
    const passes = undoable(newScore(), [
      { op: 'addSection', name: 'B', bars: 2 },
      { op: 'setChord', section: 'b', bar: 2, symbol: 'Em' },
      { op: 'setForm', form: ['a', 'b', 'b'] },
    ])
    expect(rejected(passes, [{ op: 'freezeTrack', track: 'pad' }]).error).toMatch(/differently/)
    const silenced = undoable(newScore(), [
      { op: 'setForm', form: ['a', 'a'] },
      { op: 'setTrackPattern', track: 'kick', section: 'a', bar: 2, pattern: null },
    ])
    expect(
      undoable(silenced, [{ op: 'freezeTrack', track: 'kick' }]).sections[0]!.bars[1]!.notes.kick,
    ).toBeUndefined()
    expect(rejected(newScore(), [{ op: 'freezeTrack', track: 'melody' }]).error).toMatch(/auto/)
  })
})

describe('music editing ops', () => {
  it('music ops for editing are undoable and round-trip through the file', () => {
    const clip = {
      format: 'gladmusic-clip',
      version: 1,
      kind: 'notes',
      events: [{ pitch: 72, dur: { base: 4 } }],
    }
    const doc = undoable(newScore(), [
      { op: 'addTrack', name: 'Lead' },
      { op: 'duplicateTrack', track: 'lead' },
      { op: 'moveTrack', track: 'lead-2', to: 1 },
      { op: 'deleteTrack', track: 'lead-2' },
      { op: 'freezeTrack', track: 'arp' },
      { op: 'paste', section: 'a', bar: 1, track: 'lead', clip },
      { op: 'moveNotes', section: 'a', track: 'lead', notes: [{ bar: 1, note: 1 }], steps: 2 },
      { op: 'addLyricVersion', lang: 'en' },
      { op: 'setLyrics', section: 'a', bar: 1, track: 'lead', text: 'la' },
      { op: 'harmonize', section: 'a', track: 'lead' },
      { op: 'deleteNotes', section: 'a', bar: 1, track: 'lead' },
      { op: 'clearBars', section: 'a', bar: 2, chords: true },
    ])
    expect(ids(doc)).toContain('lead')
    // every op is in the agent's catalog, in a group, with its schema
    const catalog = musicOpCatalogBody()
    const added = [
      'addTrack',
      'deleteTrack',
      'duplicateTrack',
      'moveTrack',
      'freezeTrack',
      'moveNotes',
      'addNotesAt',
      'reshapeNotes',
      'paste',
      'deleteNotes',
      'clearBars',
      'setLyric',
      'setLyrics',
      'harmonize',
    ]
    for (const op of added) expect(catalog.ops.find((o) => o.op === op)?.schema).toBeTruthy()
    // and their examples apply to the sample score
    for (const entry of catalog.ops.filter((o) => added.includes(o.op)))
      for (const example of entry.examples ?? []) {
        // lyrics go into a lyric version (format-ops.md, Lyric versions)
        const result = applyMusicOps(sample(), [
          { op: 'addLyricVersion', lang: 'en' },
          JSON.parse(example),
        ])
        expect('failure' in result ? `${example}: ${result.failure.error}` : 'ok').toBe('ok')
      }
  })
})

describe('music track clefs (owner decision #5)', () => {
  it('setTrackClef sets, clears and rejects a clef', () => {
    const doc = undoable(newScore(), [{ op: 'setTrackClef', track: 'melody', clef: 'alto' }])
    expect(track(doc, 'melody').clef).toBe('alto')
    expect(trackClef(doc, 'melody')).toBe('alto')
    // stored and read back
    const bytes = serialize(doc)
    expect(parseMusicFile(bytes).tracks.find((t) => t.id === 'melody')!.clef).toBe('alto')
    const cleared = undoable(doc, [{ op: 'setTrackClef', track: 'melody', clef: null }])
    expect(track(cleared, 'melody').clef).toBeUndefined()
    // an auto track, a drum voice and an unknown clef are refused
    expect(rejected(doc, [{ op: 'setTrackClef', track: 'pad', clef: 'bass' }]).reason).toBe(
      'op_rejected',
    )
    const drums = undoable(newScore(), [{ op: 'addTrack', preset: 'snare', id: 'kit' }])
    expect(rejected(drums, [{ op: 'setTrackClef', track: 'kit', clef: 'bass' }]).reason).toBe(
      'op_rejected',
    )
    expect(trackClef(drums, 'kit')).toBe('percussion')
    expect(
      'failure' in
        applyMusicOps(newScore(), [{ op: 'setTrackClef', track: 'melody', clef: 'soprano' }]),
    ).toBe(true)
    expect(musicOpCatalogBody().ops.some((o) => o.op === 'setTrackClef')).toBe(true)
    // a clef on an auto track does not open
    const bad = JSON.parse(new TextDecoder().decode(serialize(newScore())))
    bad.tracks.find((t: { id: string }) => t.id === 'pad').clef = 'bass'
    expect(() => parseMusicFile(JSON.stringify(bad))).toThrow(/only a notes track has a clef/)
  })

  it('setTrackTranspose shows a part in its written key and moves no note', () => {
    const before = newScore()
    const doc = undoable(before, [{ op: 'setTrackTranspose', track: 'melody', semitones: -14 }])
    expect(track(doc, 'melody').transpose).toBe(-14)
    expect(doc.sections).toEqual(before.sections)
    const bytes = serialize(doc)
    expect(JSON.parse(new TextDecoder().decode(bytes)).minor).toBe(2)
    expect(parseMusicFile(bytes).tracks.find((t) => t.id === 'melody')!.transpose).toBe(-14)
    for (const semitones of [0, null]) {
      const cleared = undoable(doc, [{ op: 'setTrackTranspose', track: 'melody', semitones }])
      expect(new TextDecoder().decode(serialize(cleared))).toBe(
        new TextDecoder().decode(serialize(before)),
      )
    }
    expect(rejected(doc, [{ op: 'setTrackTranspose', track: 'pad', semitones: -2 }]).reason).toBe(
      'op_rejected',
    )
    const drums = undoable(newScore(), [{ op: 'addTrack', preset: 'snare', id: 'kit' }])
    expect(rejected(drums, [{ op: 'setTrackTranspose', track: 'kit', semitones: -2 }]).reason).toBe(
      'op_rejected',
    )
    // an older version's file cannot hold it
    const old = JSON.parse(new TextDecoder().decode(bytes))
    delete old.minor
    expect(() => parseMusicFile(JSON.stringify(old))).toThrow(/transpose, needs "minor": 2/)
  })

  it("a track without a clef takes it from its notes or its instrument's range", () => {
    // no notes: the instrument's range decides; a cello starts in the bass clef
    const doc = undoable(newScore(), [
      { op: 'addTrack', preset: 'cello', id: 'cello' },
      { op: 'addTrack', preset: 'violin', id: 'violin' },
    ])
    expect(trackClef(doc, 'cello')).toBe('bass')
    expect(trackClef(doc, 'violin')).toBe('treble')
    // with notes, most of them below middle C: bass; else treble
    const low = undoable(doc, [
      { op: 'setNote', section: doc.sections[0]!.id, bar: 1, note: 1, track: 'violin', pitch: 48 },
    ])
    expect(trackClef(low, 'violin')).toBe('bass')
    const high = undoable(doc, [
      { op: 'setNote', section: doc.sections[0]!.id, bar: 1, note: 1, track: 'cello', pitch: 72 },
    ])
    expect(trackClef(high, 'cello')).toBe('treble')
  })
})
