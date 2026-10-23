// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  barTicks,
  durationTicks,
  musicOpCatalogBody,
  newScore,
  type MusicDoc,
} from '../src'
import { sample } from './helpers'

function ok(doc: MusicDoc, ops: unknown[]): MusicDoc {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.doc
}
const full = (doc: MusicDoc) => {
  const length = barTicks(doc.global.timeSig)
  for (const section of doc.sections)
    for (const bar of section.bars)
      for (const events of Object.values(bar.notes))
        expect(events.reduce((sum, e) => sum + durationTicks(e.dur), 0)).toBe(length)
}
const melody = (doc: MusicDoc, section: string, bar: number) =>
  doc.sections.find((s) => s.id === section)!.bars[bar - 1]!.notes.melody!

describe('music ops', () => {
  it('music ops keep every bar exactly full', () => {
    let doc = sample()
    // lengthen the first quarter to a half: it consumes the two eighths
    doc = ok(doc, [{ op: 'set_note', section: 'a', bar: 1, note: 1, dur: '2' }])
    expect(melody(doc, 'a', 1).map((e) => [e.pitch, e.dur.base])).toEqual([
      [78, 2],
      [69, 4],
      [74, 4],
    ])
    // lengthen into a partly consumed note: the rest of it becomes a rest
    doc = ok(doc, [{ op: 'set_note', section: 'a', bar: 2, note: 2, dur: '4' }])
    expect(melody(doc, 'a', 2).map((e) => [e.pitch, e.dur.base, e.dur.dots ?? 0])).toEqual([
      [73, 4, 1],
      [71, 4, 0],
      [null, 8, 0],
      [76, 4, 0],
    ])
    // shorten: rests follow; delete: a rest; insert: the overflow is cut
    doc = ok(doc, [
      { op: 'set_note', section: 'a', bar: 3, note: 2, dur: '16' },
      { op: 'delete_note', section: 'a', bar: 4, note: 1 },
      { op: 'insert_note', section: 'a', bar: 5, note: 1, pitch: 'B4', dur: '2.' },
      { op: 'set_global', timeSig: [3, 4] },
    ])
    expect(melody(doc, 'a', 4)[0]!.pitch).toBeNull()
    full(doc)
    // a note may not cross the bar line
    const crossing = applyMusicOps(doc, [
      { op: 'set_note', section: 'a', bar: 1, note: 2, dur: '1' },
    ])
    expect('failure' in crossing && crossing.failure.error).toMatch(/crosses the bar line/)
    full(ok(newScore(), [{ op: 'set_note', section: 'a', bar: 1, note: 1, pitch: 60, dur: '8.' }]))
  })

  it('music ops transpose diatonically within the key', () => {
    const doc = ok(sample(), [
      { op: 'transpose', section: 'a', bar: 1, toBar: 1, steps: 1 },
      { op: 'transpose', section: 'a', bar: 2, note: 1, toNote: 1, steps: -2 },
      { op: 'transpose', section: 'a', bar: 3, note: 1, toNote: 1, semitones: 1 },
    ])
    // D major: F#5 E5 D5 A4 D5 → G5 F#5 E5 B4 E5
    expect(melody(doc, 'a', 1).map((e) => e.pitch)).toEqual([79, 78, 76, 71, 76])
    // C#5 down two steps is A4
    expect(melody(doc, 'a', 2)[0]!.pitch).toBe(69)
    expect(melody(doc, 'a', 3)[0]!.pitch).toBe(75)
    // a chromatic note keeps its offset from the key: D#5 up a step is E#5 (F5)
    const chromatic = ok(doc, [
      { op: 'transpose', section: 'a', bar: 3, note: 1, toNote: 1, steps: 1 },
    ])
    expect(melody(chromatic, 'a', 3)[0]!.pitch).toBe(77)
  })

  it('music ops reject an unknown chord symbol with the op index and usage', () => {
    const result = applyMusicOps(sample(), [
      { op: 'set_chord', section: 'a', bar: 1, symbol: 'Em7' },
      { op: 'set_chord', section: 'a', bar: 2, beat: 3, symbol: 'Hmaj9' },
    ])
    expect('failure' in result).toBe(true)
    if (!('failure' in result)) return
    expect(result.failure).toMatchObject({ index: 1, op: 'set_chord', reason: 'op_rejected' })
    expect(result.failure.error).toMatch(/unknown chord symbol "Hmaj9"/)
    expect(result.failure.usage).toMatch(/^Usage: set_chord \{section, bar, beat\?, symbol\}$/)
    const set = ok(sample(), [
      { op: 'set_chord', section: 'a', bar: 2, beat: 3, symbol: 'Cmaj7/E' },
    ])
    expect(set.sections[1]!.bars[1]!.chords).toEqual([
      { beat: 1, symbol: 'A' },
      { beat: 3, symbol: 'Cmaj7/E' },
    ])
  })

  it('music ops are atomic', () => {
    const doc = sample()
    const before = JSON.stringify(doc)
    const result = applyMusicOps(doc, [
      { op: 'set_note', section: 'a', bar: 1, note: 1, pitch: 60 },
      { op: 'set_note', section: 'a', bar: 99, note: 1, pitch: 60 },
    ])
    expect('failure' in result && result.failure).toMatchObject({
      index: 1,
      reason: 'out_of_range',
      valid_range: [1, 8],
    })
    expect(JSON.stringify(doc)).toBe(before)
    const typo = applyMusicOps(doc, [{ op: 'set_nte' }])
    expect('failure' in typo && typo.failure.did_you_mean).toBe('set_note')
    const section = applyMusicOps(doc, [{ op: 'delete_bar', section: 'B', bar: 1 }])
    expect('failure' in section && section.failure.did_you_mean).toBe('b')
  })

  it('edits structure, sound and patterns', () => {
    const doc = ok(sample(), [
      { op: 'duplicate_bar', section: 'intro', bar: 2 },
      { op: 'add_section', name: 'Bridge', bars: 2 },
      { op: 'set_form', form: ['intro', 'a', 'bridge', 'a2'] },
      { op: 'set_track_instrument', track: 'melody', preset: 'bell', params: { ratio: 2 } },
      { op: 'set_track_mix', track: 'pad', mute: true, gainDb: -12 },
      { op: 'set_track_pattern', track: 'kick', section: 'b', pattern: 'inherit' },
      { op: 'set_track_pattern', track: 'hat', section: 'a', bar: 2, pattern: null },
      { op: 'set_master', reverb: { wet: 0.5 }, limiter: false },
      { op: 'set_global', bpm: 120, key: 'e minor' },
      { op: 'set_meta', title: 'New' },
    ])
    expect(doc.sections[0]!.bars).toHaveLength(3)
    const copied = ok(doc, [{ op: 'duplicate_section', section: 'a', name: 'A again' }])
    const copy = copied.sections[copied.sections.findIndex((s) => s.id === 'a') + 1]!
    expect(copy).toMatchObject({ id: 'a-2', name: 'A again' })
    expect(copy.bars).toEqual(copied.sections.find((s) => s.id === 'a')!.bars)
    expect(copied.form.at(-1)).toBe('a-2')
    expect(doc.sections.at(-1)!.id).toBe('bridge')
    expect(doc.tracks[0]!.instrument).toEqual({
      preset: 'bell',
      params: { ratio: 2, index: 4, indexDecay: 2, decay: 1.5, release: 1 },
    })
    expect(doc.tracks.find((t) => t.id === 'pad')!.mix).toMatchObject({ mute: true, gainDb: -12 })
    expect(doc.sections.find((s) => s.id === 'b')!.patterns).toBeUndefined()
    expect(doc.sections[1]!.bars[1]!.patterns).toEqual({ hat: null })
    expect(doc.master).toMatchObject({ limiter: false, reverb: { wet: 0.5, decay: 2.66 } })
    expect(doc.global).toMatchObject({ bpm: 120, key: 'E minor' })
    const bad = applyMusicOps(doc, [
      { op: 'set_track_instrument', track: 'melody', params: { ratio: 99 } },
    ])
    expect('failure' in bad && bad.failure).toMatchObject({
      reason: 'out_of_range',
      valid_range: [0.5, 12],
    })
  })

  it('describes every op in the catalog with a schema', () => {
    const catalog = musicOpCatalogBody()
    expect(catalog.ops.map((o) => o.op).sort()).toEqual(catalog.groups.flatMap((g) => g.ops).sort())
    for (const entry of catalog.ops) expect(entry.schema?.properties?.op).toBeTruthy()
  })
})
