// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  arrange,
  barTicks,
  checkScore,
  chordSpans,
  exportMidi,
  importMidi,
  durationTicks,
  musicOpCatalogBody,
  newScore,
  normalizeChordSymbol,
  parseMusicFile,
  scoreText,
  serialize,
  type MusicDoc,
} from '../src'
import { MAX_BARS, MAX_FORM, MAX_SECTIONS } from '../src/file'
import { rejected, sample, undoable } from './helpers'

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
  it('music ops keep the bars a batch leaves as they were, and never write into the score given', () => {
    const doc = sample()
    const text = JSON.stringify(doc)
    const after = ok(doc, [
      { op: 'transpose', section: 'a', bar: 2, toBar: 2, track: 'melody', steps: 1 },
      { op: 'addBar', section: 'a', at: 1 },
    ])
    const [was, is] = [doc, after].map((d) => d.sections.find((s) => s.id === 'a')!.bars)
    expect(is!.map((bar) => was!.indexOf(bar))).toEqual([
      -1,
      0,
      -1,
      ...was!.slice(2).map((_, i) => i + 2),
    ])
    expect(JSON.stringify(doc)).toBe(text)
  })

  it('music ops keep every bar exactly full', () => {
    let doc = sample()
    // lengthen the first quarter to a half: it consumes the two eighths
    doc = undoable(doc, [{ op: 'setNote', section: 'a', bar: 1, note: 1, dur: '2' }])
    expect(melody(doc, 'a', 1).map((e) => [e.pitch, e.dur.base])).toEqual([
      [78, 2],
      [69, 4],
      [74, 4],
    ])
    // lengthen into a partly consumed note: the rest of it becomes a rest
    doc = undoable(doc, [{ op: 'setNote', section: 'a', bar: 2, note: 2, dur: '4' }])
    expect(melody(doc, 'a', 2).map((e) => [e.pitch, e.dur.base, e.dur.dots ?? 0])).toEqual([
      [73, 4, 1],
      [71, 4, 0],
      [null, 8, 0],
      [76, 4, 0],
    ])
    // a new pitch keeps the duration and the notes around it, and survives the file
    doc = undoable(doc, [{ op: 'setNote', section: 'a', bar: 1, note: 2, pitch: 'B4' }])
    expect(melody(doc, 'a', 1).map((e) => [e.pitch, e.dur.base])).toEqual([
      [78, 2],
      [71, 4],
      [74, 4],
    ])
    // shorten: rests follow; delete: a rest; insert: the overflow is cut
    doc = undoable(doc, [
      { op: 'setNote', section: 'a', bar: 3, note: 2, dur: '16' },
      { op: 'deleteNote', section: 'a', bar: 4, note: 1 },
      { op: 'insertNote', section: 'a', bar: 5, note: 1, pitch: 'B4', dur: '2.' },
      { op: 'setGlobal', timeSig: [3, 4] },
    ])
    expect(melody(doc, 'a', 4)[0]!.pitch).toBeNull()
    full(doc)
    // a note may not cross the bar line
    const crossing = applyMusicOps(doc, [
      { op: 'setNote', section: 'a', bar: 1, note: 2, dur: '1' },
    ])
    expect('failure' in crossing && crossing.failure.error).toMatch(/crosses the bar line/)
    full(ok(newScore(), [{ op: 'setNote', section: 'a', bar: 1, note: 1, pitch: 60, dur: '8.' }]))
  })

  it('music ops transpose diatonically within the key', () => {
    const doc = undoable(sample(), [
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
    const chromatic = undoable(doc, [
      { op: 'transpose', section: 'a', bar: 3, note: 1, toNote: 1, steps: 1 },
    ])
    expect(melody(chromatic, 'a', 3)[0]!.pitch).toBe(77)
    // a whole section: every melody note moves, the bars outside it and the chords stay
    const before = sample()
    const section = undoable(before, [{ op: 'transpose', section: 'b', semitones: 12 }])
    const pitches = (d: MusicDoc, id: string) =>
      d.sections.find((s) => s.id === id)!.bars.map((b) => b.notes.melody?.map((e) => e.pitch))
    expect(pitches(section, 'b')).toEqual(
      pitches(before, 'b').map((bar) => bar?.map((p) => (p === null ? null : p! + 12))),
    )
    expect(pitches(section, 'a')).toEqual(pitches(before, 'a'))
    const chords = (d: MusicDoc) => d.sections.map((s) => s.bars.map((b) => b.chords))
    expect(chords(section)).toEqual(chords(before))
  })

  it('setForm sets the play order, and playback and the MIDI export follow it', () => {
    const before = sample()
    const doc = undoable(before, [{ op: 'setForm', form: ['b', 'intro', 'b'] }])
    expect(doc.form).toEqual(['b', 'intro', 'b'])
    expect(before.form).toEqual(['intro', 'a', 'b', 'a2'])
    expect(parseMusicFile(serialize(doc)).form).toEqual(['b', 'intro', 'b'])
    // playback: the sections in the new order, each bar once per pass
    const played = arrange(doc)
    const order: string[] = []
    for (const bar of played.bars)
      if (bar.bar === 1 || order.at(-1) !== bar.section.id) order.push(bar.section.id)
    expect(order).toEqual(['b', 'intro', 'b'])
    expect(played.bars).toHaveLength(8 + 2 + 8)
    const first = played.tracks.find((t) => t.track.id === 'melody')!.events[0]!
    const b1 = doc.sections.find((s) => s.id === 'b')!.bars[0]!.notes.melody![0]!
    expect(first).toMatchObject({ start: 0, pitches: [b1.pitch] })
    // the MIDI export writes the form out: the reimported score is those 18 bars, B first
    const back = importMidi(exportMidi(doc).bytes).doc
    const bars = back.sections.flatMap((s) => s.bars)
    expect(bars).toHaveLength(18)
    const melodyOf = (bar: (typeof bars)[number]) =>
      Object.values(bar.notes)
        .flat()
        .filter((e) => e.pitch !== null)
        .map((e) => e.pitch)
    expect(melodyOf(bars[0]!)).toEqual(expect.arrayContaining([b1.pitch]))
    expect(melodyOf(bars[0]!)).toEqual(melodyOf(bars[10]!))
  })

  it('music ops reject an unknown chord symbol with the op index and usage', () => {
    const result = applyMusicOps(sample(), [
      { op: 'setChord', section: 'a', bar: 1, symbol: 'Em7' },
      { op: 'setChord', section: 'a', bar: 2, beat: 3, symbol: 'Hmaj9' },
    ])
    expect('failure' in result).toBe(true)
    if (!('failure' in result)) return
    expect(result.failure).toMatchObject({ index: 1, op: 'setChord', reason: 'op_rejected' })
    expect(result.failure.error).toMatch(/unknown chord symbol "Hmaj9"/)
    expect(result.failure.usage).toMatch(/^Usage: setChord \{section, bar, beat\?, symbol\}$/)
    const set = ok(sample(), [{ op: 'setChord', section: 'a', bar: 2, beat: 3, symbol: 'Cmaj7/E' }])
    expect(set.sections[1]!.bars[1]!.chords).toEqual([
      { beat: 1, symbol: 'A' },
      { beat: 3, symbol: 'Cmaj7/E' },
    ])
  })

  it('N.C. is a chord symbol: setChord writes it, the check passes it, the accompaniment rests', () => {
    for (const symbol of ['N.C.', 'n.c.', 'NC']) {
      const set = ok(sample(), [{ op: 'setChord', section: 'a', bar: 1, symbol }])
      expect(set.sections[1]!.bars[0]!.chords?.[0]).toEqual({ beat: 1, symbol: 'N.C.' })
      expect(checkScore(set).filter((i) => i.code === 'unknown-chord')).toEqual([])
      const { bars } = arrange(set)
      const bar = bars.find((b) => b.section.id === 'a')!
      expect(chordSpans(set, bars).find((s) => s.start === bar.start)?.chord).toBeNull()
    }
  })

  it('setChord writes the root and the bass in upper case', () => {
    const set = ok(sample(), [
      { op: 'setChord', section: 'a', bar: 2, beat: 3, symbol: 'am' },
      { op: 'setChord', section: 'a', bar: 1, beat: 1, symbol: ' bbm7/f ' },
    ])
    expect(set.sections[1]!.bars[1]!.chords?.at(-1)).toEqual({ beat: 3, symbol: 'Am' })
    expect(set.sections[1]!.bars[0]!.chords?.[0]).toEqual({ beat: 1, symbol: 'Bbm7/F' })
    expect(normalizeChordSymbol('Cmaj7/E')).toBe('Cmaj7/E')
    expect(normalizeChordSymbol('f#m')).toBe('F#m')
  })

  it('music ops are atomic', () => {
    const doc = sample()
    const before = JSON.stringify(doc)
    const result = applyMusicOps(doc, [
      { op: 'setNote', section: 'a', bar: 1, note: 1, pitch: 60 },
      { op: 'setNote', section: 'a', bar: 99, note: 1, pitch: 60 },
    ])
    expect('failure' in result && result.failure).toMatchObject({
      index: 1,
      reason: 'out_of_range',
      valid_range: [1, 8],
    })
    expect(JSON.stringify(doc)).toBe(before)
    const typo = applyMusicOps(doc, [{ op: 'set_nte' }])
    expect('failure' in typo && typo.failure.did_you_mean).toBe('setNote')
    // a synonym of the verb comes before a name spelt alike (moveTrack)
    const synonym = applyMusicOps(doc, [{ op: 'removeTrack' }])
    expect('failure' in synonym && synonym.failure.did_you_mean).toBe('deleteTrack')
    const section = applyMusicOps(doc, [{ op: 'deleteBar', section: 'B', bar: 1 }])
    expect('failure' in section && section.failure.did_you_mean).toBe('b')
  })

  it('music ops enforce bar limits atomically and round-trip at capacity', () => {
    for (const op of ['addBar', 'duplicateBar']) {
      const doc = newScore()
      doc.sections[0]!.bars = Array.from({ length: MAX_BARS }, () => ({ notes: {} }))
      expect(parseMusicFile(serialize(doc))).toEqual(doc)
      const before = structuredClone(doc)
      const growth = op === 'addBar' ? { op, section: 'a' } : { op, section: 'a', bar: 1 }
      const result = applyMusicOps(doc, [{ op: 'setMeta', title: 'Changed' }, growth])
      expect('failure' in result && result.failure).toMatchObject({
        index: 1,
        op,
        reason: 'op_rejected',
        error: expect.stringContaining(`${MAX_BARS} bars`),
        usage: expect.stringContaining(`Usage: ${op}`),
      })
      expect(doc).toEqual(before)
      doc.sections[0]!.bars.pop()
      const grown = ok(doc, [growth])
      expect(grown.sections[0]!.bars).toHaveLength(MAX_BARS)
      expect(parseMusicFile(serialize(grown))).toEqual(grown)
    }
  })

  it('music ops enforce section limits atomically and round-trip at capacity', () => {
    for (const op of ['addSection', 'duplicateSection']) {
      for (const inForm of [true, false]) {
        const doc = newScore()
        doc.sections = Array.from({ length: MAX_SECTIONS }, (_, i) => ({
          id: `s${i}`,
          name: `Section ${i}`,
          bars: [{ notes: {} }],
        }))
        doc.form = ['s0']
        expect(parseMusicFile(serialize(doc))).toEqual(doc)
        const before = structuredClone(doc)
        const growth =
          op === 'addSection' ? { op, name: 'Added', inForm } : { op, section: 's0', inForm }
        const result = applyMusicOps(doc, [{ op: 'setMeta', title: 'Changed' }, growth])
        expect('failure' in result && result.failure).toMatchObject({
          index: 1,
          op,
          reason: 'op_rejected',
          error: expect.stringContaining(`${MAX_SECTIONS} sections`),
          usage: expect.stringContaining(`Usage: ${op}`),
        })
        expect(doc).toEqual(before)
        doc.sections.pop()
        const grown = ok(doc, [growth])
        expect(grown.sections).toHaveLength(MAX_SECTIONS)
        expect(parseMusicFile(serialize(grown))).toEqual(grown)
      }
    }
  })

  it('music ops enforce implicit form growth atomically and round-trip at capacity', () => {
    for (const op of ['addSection', 'duplicateSection']) {
      const doc = newScore()
      doc.form = Array.from({ length: MAX_FORM }, () => 'a')
      expect(parseMusicFile(serialize(doc))).toEqual(doc)
      const before = structuredClone(doc)
      const growth = op === 'addSection' ? { op, name: 'Added' } : { op, section: 'a' }
      const result = applyMusicOps(doc, [{ op: 'setMeta', title: 'Changed' }, growth])
      expect('failure' in result && result.failure).toMatchObject({
        index: 1,
        op,
        reason: 'op_rejected',
        error: expect.stringContaining(`${MAX_FORM} form entries`),
        usage: expect.stringContaining(`Usage: ${op}`),
      })
      expect(doc).toEqual(before)
      const outsideForm = ok(doc, [{ ...growth, inForm: false }])
      expect(outsideForm.sections).toHaveLength(doc.sections.length + 1)
      expect(outsideForm.form).toEqual(doc.form)
      expect(parseMusicFile(serialize(outsideForm))).toEqual(outsideForm)
      doc.form.pop()
      const grown = ok(doc, [growth])
      expect(grown.form).toHaveLength(MAX_FORM)
      expect(grown.form.at(-1)).toBe(grown.sections[1]!.id)
      expect(parseMusicFile(serialize(grown))).toEqual(grown)
    }
  })

  it('music ops enforce the form limit atomically and round-trip at capacity', () => {
    const doc = newScore()
    const form = Array.from({ length: MAX_FORM }, () => 'a')
    const before = structuredClone(doc)
    const result = applyMusicOps(doc, [
      { op: 'setMeta', title: 'Changed' },
      { op: 'setForm', form: [...form, 'a'] },
    ])
    expect('failure' in result && result.failure).toMatchObject({
      index: 1,
      op: 'setForm',
      reason: 'op_rejected',
    })
    expect(doc).toEqual(before)
    doc.form = form.slice(1)
    const grown = ok(doc, [{ op: 'setForm', form }])
    expect(grown.form).toHaveLength(MAX_FORM)
    expect(parseMusicFile(serialize(grown))).toEqual(grown)
  })

  it('music ops allow adding a section with the maximum bar count', () => {
    const doc = ok(newScore(), [{ op: 'addSection', name: 'Long', bars: MAX_BARS }])
    expect(doc.sections.at(-1)!.bars).toHaveLength(MAX_BARS)
    expect(parseMusicFile(serialize(doc))).toEqual(doc)
  })

  it('duplicateBar copies a run of bars as one block', () => {
    const doc = newScore()
    const bars = doc.sections[0]!.bars
    bars.forEach((bar, i) => (bar.chords = [{ beat: 1, symbol: ['C', 'F', 'G', 'Am'][i % 4]! }]))
    const symbols = (d: typeof doc) => d.sections[0]!.bars.map((b) => b.chords?.[0]?.symbol)
    const before = symbols(doc)
    const copied = ok(doc, [{ op: 'duplicateBar', section: 'a', bar: 2, toBar: 3 }])
    expect(symbols(copied)).toEqual([...before.slice(0, 3), 'F', 'G', ...before.slice(3)])
    const wrong = applyMusicOps(doc, [{ op: 'duplicateBar', section: 'a', bar: 3, toBar: 2 }])
    expect('failure' in wrong && wrong.failure.reason).toBe('op_rejected')
  })

  it('edits structure, sound and patterns', () => {
    const doc = ok(sample(), [
      { op: 'duplicateBar', section: 'intro', bar: 2 },
      { op: 'addSection', name: 'Bridge', bars: 2 },
      { op: 'setForm', form: ['intro', 'a', 'bridge', 'a2'] },
      { op: 'setTrackInstrument', track: 'melody', preset: 'bell', params: { ratio: 2 } },
      { op: 'setTrackMix', track: 'pad', mute: true, gainDb: -12 },
      { op: 'setTrackPattern', track: 'kick', section: 'b', pattern: 'inherit' },
      { op: 'setTrackPattern', track: 'hat', section: 'a', bar: 2, pattern: null },
      { op: 'setMaster', reverb: { wet: 0.5 }, limiter: false },
      { op: 'setGlobal', bpm: 120, key: 'e minor' },
      { op: 'setMeta', title: 'New' },
    ])
    expect(doc.sections[0]!.bars).toHaveLength(3)
    expect(doc.form).toEqual(['intro', 'a', 'bridge', 'a2'])
    const copied = ok(doc, [{ op: 'duplicateSection', section: 'a', name: 'A again' }])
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
      { op: 'setTrackInstrument', track: 'melody', params: { ratio: 99 } },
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

describe('music section mix', () => {
  const sectionOf = (doc: MusicDoc, id: string) => doc.sections.find((s) => s.id === id)!

  it("setSectionMix sets and clears a track's level and mute in one section", () => {
    let doc = undoable(sample(), [
      { op: 'setSectionMix', section: 'intro', track: 'kick', mute: true },
      { op: 'setSectionMix', section: 'b', track: 'pad', gainDb: 4 },
      { op: 'setSectionMix', section: 'b', track: 'melody', gainDb: -6, mute: true },
    ])
    expect(sectionOf(doc, 'intro').mix).toEqual({ kick: { mute: true } })
    expect(sectionOf(doc, 'b').mix).toEqual({
      pad: { gainDb: 4 },
      melody: { gainDb: -6, mute: true },
    })
    // the track's own mix is untouched
    expect(doc.tracks.find((t) => t.id === 'pad')!.mix).toEqual(
      sample().tracks.find((t) => t.id === 'pad')!.mix,
    )
    // 0 dB and mute: false clear the entry, and an empty mix goes
    doc = undoable(doc, [
      { op: 'setSectionMix', section: 'intro', track: 'kick', mute: false },
      { op: 'setSectionMix', section: 'b', track: 'melody', gainDb: 0 },
    ])
    expect(sectionOf(doc, 'intro').mix).toBeUndefined()
    expect(sectionOf(doc, 'b').mix).toEqual({ pad: { gainDb: 4 }, melody: { mute: true } })
    // out of range, unknown track or section, or nothing to set: rejected
    expect(
      rejected(doc, [{ op: 'setSectionMix', section: 'b', track: 'pad', gainDb: 20 }]),
    ).toBeTruthy()
    expect(
      rejected(doc, [{ op: 'setSectionMix', section: 'b', track: 'nope', mute: true }]),
    ).toBeTruthy()
    expect(
      rejected(doc, [{ op: 'setSectionMix', section: 'zz', track: 'pad', mute: true }]),
    ).toBeTruthy()
    expect(rejected(doc, [{ op: 'setSectionMix', section: 'b', track: 'pad' }])).toBeTruthy()
    expect(musicOpCatalogBody().ops.some((o) => o.op === 'setSectionMix')).toBe(true)
  })

  it('a section mix follows its track when it is deleted, duplicated or frozen', () => {
    const doc = ok(sample(), [
      { op: 'setSectionMix', section: 'b', track: 'pad', gainDb: 4 },
      { op: 'setSectionMix', section: 'b', track: 'melody', mute: true },
    ])
    const copied = ok(doc, [{ op: 'duplicateTrack', track: 'pad' }])
    const copy = copied.tracks[copied.tracks.findIndex((t) => t.id === 'pad') + 1]!.id
    expect(sectionOf(copied, 'b').mix![copy]).toEqual({ gainDb: 4 })
    expect(sectionOf(ok(doc, [{ op: 'deleteTrack', track: 'melody' }]), 'b').mix).toEqual({
      pad: { gainDb: 4 },
    })
    expect(sectionOf(ok(doc, [{ op: 'freezeTrack', track: 'pad' }]), 'b').mix!.pad).toEqual({
      gainDb: 4,
    })
    const twice = ok(doc, [{ op: 'duplicateSection', section: 'b' }])
    expect(sectionOf(twice, 'b-2').mix).toEqual(sectionOf(doc, 'b').mix)
  })

  it("the score text lists a section's mix", () => {
    const doc = ok(sample(), [
      { op: 'setSectionMix', section: 'intro', track: 'kick', mute: true },
      { op: 'setSectionMix', section: 'intro', track: 'pad', gainDb: 4 },
    ])
    expect(scoreText(doc)).toContain('  mix in this section: kick muted, pad +4 dB')
  })
})
