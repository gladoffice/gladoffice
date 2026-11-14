// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  arrange,
  defaultTracks,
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

const ids = (doc: MusicDoc) => doc.tracks.map((t) => t.id)
const track = (doc: MusicDoc, id: string) => doc.tracks.find((t) => t.id === id)!

describe('music track ops', () => {
  it("music ops add_track adds notes and auto tracks with their role's defaults", () => {
    const doc = undoable(newScore(), [
      { op: 'add_track' },
      { op: 'add_track', kind: 'notes', role: 'bass', name: 'Low line' },
      { op: 'add_track', kind: 'notes', preset: 'cello' },
      { op: 'add_track', kind: 'auto', role: 'drums', drum: 'snare', at: 1 },
      { op: 'add_track', kind: 'auto', role: 'pad', preset: 'stringPad', id: 'strings' },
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
      { op: 'set_global', timeSig: [3, 4] },
      { op: 'add_track', kind: 'auto', role: 'drums' },
    ])
    expect(waltz.tracks.at(-1)!.pattern).toMatchObject({ role: 'drums' })
    expect((waltz.tracks.at(-1)!.pattern as { steps: number[] }).steps).toHaveLength(12)
    expect(rejected(newScore(), [{ op: 'add_track', kind: 'auto' }]).error).toMatch(/role/)
    expect(rejected(newScore(), [{ op: 'add_track', kind: 'auto', role: 'melody' }]).error).toMatch(
      /melody/,
    )
    expect(rejected(newScore(), [{ op: 'add_track', id: 'pad' }]).error).toMatch(/taken/)
  })

  it('music ops add_track and duplicate_track respect the track limit', () => {
    const fill = Array.from({ length: MAX_TRACKS - 7 }, () => ({ op: 'add_track' }))
    const full = undoable(newScore(), fill)
    expect(full.tracks).toHaveLength(MAX_TRACKS)
    expect(rejected(full, [{ op: 'add_track' }]).error).toMatch(/64/)
    expect(rejected(full, [{ op: 'duplicate_track', track: 'pad' }]).error).toMatch(/64/)
  })

  it('music ops delete_track removes its notes and overrides and keeps one track', () => {
    const before = sample()
    const doc = undoable(before, [
      { op: 'delete_track', track: 'low' },
      { op: 'delete_track', track: 'kick' },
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
      ['pad', 'arp', 'bass', 'kick', 'snare', 'hat'].map((t) => ({ op: 'delete_track', track: t })),
    )
    expect(ids(one)).toEqual(['melody'])
    expect(rejected(one, [{ op: 'delete_track', track: 'melody' }]).error).toMatch(/at least one/)
  })

  it('music ops duplicate_track copies notes, overrides, instrument and mix', () => {
    const doc = undoable(sample(), [
      { op: 'set_track_mix', track: 'melody', pan: 0.3, solo: true },
      { op: 'duplicate_track', track: 'melody' },
      { op: 'duplicate_track', track: 'kick', name: 'Kick 2' },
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

  it('music ops move_track reorders the tracks', () => {
    const doc = undoable(newScore(), [
      { op: 'move_track', track: 'hat', to: 1 },
      { op: 'move_track', track: 'melody', to: 7 },
    ])
    expect(ids(doc)).toEqual(['hat', 'pad', 'arp', 'bass', 'kick', 'snare', 'melody'])
    expect(rejected(doc, [{ op: 'move_track', track: 'hat', to: 8 }]).reason).toBe('out_of_range')
  })

  it('music ops set_track_name renames a track, trims the name and rejects a blank one', () => {
    const doc = undoable(newScore(), [
      { op: 'set_track_name', track: 'melody', name: '  Violin I  ' },
      { op: 'set_track_name', track: 'kick', name: 'Grosse Caisse — 低音鼓' },
    ])
    expect(track(doc, 'melody').name).toBe('Violin I')
    expect(track(doc, 'kick').name).toBe('Grosse Caisse — 低音鼓')
    expect(rejected(doc, [{ op: 'set_track_name', track: 'melody', name: '   ' }]).reason).toBe(
      'op_rejected',
    )
    expect(rejected(doc, [{ op: 'set_track_name', track: 'melody', name: '' }]).reason).toBe(
      'op_rejected',
    )
    expect(
      rejected(doc, [{ op: 'set_track_name', track: 'melody', name: 'x'.repeat(81) }]).reason,
    ).toBe('op_rejected')
    expect(
      track(
        undoable(doc, [{ op: 'set_track_name', track: 'melody', name: 'x'.repeat(80) }]),
        'melody',
      ).name,
    ).toHaveLength(80)
    expect(rejected(doc, [{ op: 'set_track_name', track: 'nope', name: 'A' }]).reason).toBe(
      'target_not_found',
    )
  })

  it("music ops set_track_name is one undoable step and keeps the track's id, notes and sound", () => {
    const before = sample()
    const doc = undoable(before, [{ op: 'set_track_name', track: 'melody', name: 'Lead voice' }])
    expect(ids(doc)).toEqual(ids(before))
    const renamed = (d: MusicDoc) => ({ ...d, tracks: d.tracks.map((t) => ({ ...t, name: '' })) })
    expect(renamed(doc)).toEqual(renamed(before))
    expect(track(doc, 'melody').name).toBe('Lead voice')
    // it is a tracks op in the agent's catalog
    const entry = musicOpCatalogBody().ops.find((o) => o.op === 'set_track_name')!
    expect(entry.group).toBe('tracks')
    expect(entry.examples?.length).toBeGreaterThan(0)
  })
})

describe('music freeze', () => {
  const eventsOf = (doc: MusicDoc, id: string) =>
    arrange(doc).tracks.find((t) => t.track.id === id)!.events

  it("music ops freeze_track writes the arranger's events and renders bit-identically", () => {
    // a score with a melody, a repeated section and every kind of auto track
    let doc = undoable(newScore(), [
      { op: 'set_note', section: 'a', bar: 1, note: 1, pitch: 'E5', dur: '2' },
      { op: 'set_chord', section: 'a', bar: 2, beat: 3, symbol: 'Dm7' },
      { op: 'set_chord', section: 'a', bar: 3, symbol: null },
      { op: 'set_form', form: ['a', 'a'] },
      {
        op: 'set_track_pattern',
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
      autos.map((track) => ({ op: 'freeze_track', track })),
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

  it('music ops freeze_track renders the sample bit-identically', () => {
    let doc = sample()
    const autos = doc.tracks.filter((t) => t.kind === 'auto').map((t) => t.id)
    const before = renderScore(doc)
    doc = undoable(
      doc,
      autos.map((track) => ({ op: 'freeze_track', track })),
    )
    for (const section of doc.sections) {
      expect(section.patterns).toBeUndefined()
      for (const bar of section.bars) expect(bar.patterns).toBeUndefined()
    }
    const after = renderScore(doc)
    expect(Buffer.from(after.left.buffer).equals(Buffer.from(before.left.buffer))).toBe(true)
    expect(Buffer.from(after.right.buffer).equals(Buffer.from(before.right.buffer))).toBe(true)
  })

  it('music ops freeze_track rejects off-grid events and bars that differ between passes', () => {
    const offGrid = undoable(newScore(), [
      {
        op: 'set_track_pattern',
        track: 'bass',
        pattern: { role: 'bass', low: 38, hits: [{ beat: 0.3, dur: 1, interval: 0 }] },
      },
    ])
    expect(rejected(offGrid, [{ op: 'freeze_track', track: 'bass' }]).error).toMatch(/grid/)
    // section b starts without a chord: it continues A's last chord, then its own
    const passes = undoable(newScore(), [
      { op: 'add_section', name: 'B', bars: 2 },
      { op: 'set_chord', section: 'b', bar: 2, symbol: 'Em' },
      { op: 'set_form', form: ['a', 'b', 'b'] },
    ])
    expect(rejected(passes, [{ op: 'freeze_track', track: 'pad' }]).error).toMatch(/differently/)
    const silenced = undoable(newScore(), [
      { op: 'set_form', form: ['a', 'a'] },
      { op: 'set_track_pattern', track: 'kick', section: 'a', bar: 2, pattern: null },
    ])
    expect(
      undoable(silenced, [{ op: 'freeze_track', track: 'kick' }]).sections[0]!.bars[1]!.notes.kick,
    ).toBeUndefined()
    expect(rejected(newScore(), [{ op: 'freeze_track', track: 'melody' }]).error).toMatch(/auto/)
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
      { op: 'add_track', name: 'Lead' },
      { op: 'duplicate_track', track: 'lead' },
      { op: 'move_track', track: 'lead-2', to: 1 },
      { op: 'delete_track', track: 'lead-2' },
      { op: 'freeze_track', track: 'arp' },
      { op: 'paste', section: 'a', bar: 1, track: 'lead', clip },
      { op: 'move_notes', section: 'a', track: 'lead', notes: [{ bar: 1, note: 1 }], steps: 2 },
      { op: 'set_lyrics', section: 'a', bar: 1, track: 'lead', text: 'la' },
      { op: 'harmonize', section: 'a', track: 'lead' },
      { op: 'delete_notes', section: 'a', bar: 1, track: 'lead' },
      { op: 'clear_bars', section: 'a', bar: 2, chords: true },
    ])
    expect(ids(doc)).toContain('lead')
    // every op is in the agent's catalog, in a group, with its schema
    const catalog = musicOpCatalogBody()
    const added = [
      'add_track',
      'delete_track',
      'duplicate_track',
      'move_track',
      'freeze_track',
      'move_notes',
      'paste',
      'delete_notes',
      'clear_bars',
      'set_lyric',
      'set_lyrics',
      'harmonize',
    ]
    for (const op of added) expect(catalog.ops.find((o) => o.op === op)?.schema).toBeTruthy()
    // and their examples apply to the sample score
    for (const entry of catalog.ops.filter((o) => added.includes(o.op)))
      for (const example of entry.examples ?? []) {
        const result = applyMusicOps(sample(), [JSON.parse(example)])
        expect('failure' in result ? `${example}: ${result.failure.error}` : 'ok').toBe('ok')
      }
  })
})

describe('music track clefs (owner decision #5)', () => {
  it('set_track_clef sets, clears and rejects a clef', () => {
    const doc = undoable(newScore(), [{ op: 'set_track_clef', track: 'melody', clef: 'alto' }])
    expect(track(doc, 'melody').clef).toBe('alto')
    expect(trackClef(doc, 'melody')).toBe('alto')
    // stored as schema 4 and read back
    const bytes = serialize(doc)
    expect(parseMusicFile(bytes).tracks.find((t) => t.id === 'melody')!.clef).toBe('alto')
    expect(JSON.parse(new TextDecoder().decode(bytes)).schema).toBe(4)
    const cleared = undoable(doc, [{ op: 'set_track_clef', track: 'melody', clef: null }])
    expect(track(cleared, 'melody').clef).toBeUndefined()
    // an auto track, a drum voice and an unknown clef are refused
    expect(rejected(doc, [{ op: 'set_track_clef', track: 'pad', clef: 'bass' }]).reason).toBe(
      'op_rejected',
    )
    const drums = undoable(newScore(), [{ op: 'add_track', preset: 'snare', id: 'kit' }])
    expect(rejected(drums, [{ op: 'set_track_clef', track: 'kit', clef: 'bass' }]).reason).toBe(
      'op_rejected',
    )
    expect(trackClef(drums, 'kit')).toBe('percussion')
    expect(
      'failure' in
        applyMusicOps(newScore(), [{ op: 'set_track_clef', track: 'melody', clef: 'soprano' }]),
    ).toBe(true)
    expect(musicOpCatalogBody().ops.some((o) => o.op === 'set_track_clef')).toBe(true)
    // a clef on an auto track does not open
    const bad = JSON.parse(new TextDecoder().decode(serialize(newScore())))
    bad.schema = 4
    bad.tracks.find((t: { id: string }) => t.id === 'pad').clef = 'bass'
    expect(() => parseMusicFile(JSON.stringify(bad))).toThrow(/only a notes track has a clef/)
  })

  it("a track without a clef takes it from its notes or its instrument's range", () => {
    // no notes: the instrument's range decides; a cello starts in the bass clef
    const doc = undoable(newScore(), [
      { op: 'add_track', preset: 'cello', id: 'cello' },
      { op: 'add_track', preset: 'violin', id: 'violin' },
    ])
    expect(trackClef(doc, 'cello')).toBe('bass')
    expect(trackClef(doc, 'violin')).toBe('treble')
    // with notes, most of them below middle C: bass; else treble
    const low = undoable(doc, [
      { op: 'set_note', section: doc.sections[0]!.id, bar: 1, note: 1, track: 'violin', pitch: 48 },
    ])
    expect(trackClef(low, 'violin')).toBe('bass')
    const high = undoable(doc, [
      { op: 'set_note', section: doc.sections[0]!.id, bar: 1, note: 1, track: 'cello', pitch: 72 },
    ])
    expect(trackClef(high, 'cello')).toBe('treble')
  })
})
