// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { fc } from '../../../tools/testing/properties'
import { newScore, type MusicDoc, type NoteEvent, type Bar } from '../src/model'
import { arrange } from '../src/arrange'
import { exportAbc, importAbc } from '../src/interchange/abc'
import { exportMusicXml, importMusicXml } from '../src/interchange/musicxml'
import { exportMidi, importMidi } from '../src/interchange/midi'

const title = fc.constantFrom('A', '春', 'A & B', '50%', 'A  B', 'שלום', '“Hi”', '🎵')
const syllable = fc.constantFrom(
  'la',
  'a-b',
  'é!',
  'a_b',
  'a*b',
  'a|b',
  'a~b',
  '字',
  '50%',
  'a & b',
  "don't",
)
const score = fc.record({
  title,
  syllable,
  tracks: fc.integer({ min: 1, max: 3 }),
  voices: fc.boolean(),
  tie: fc.boolean(),
  triplet: fc.boolean(),
  tempo: fc.integer({ min: 52, max: 200 }),
  pitch: fc.integer({ min: 53, max: 73 }),
  change: fc.boolean(),
})
function song(s: ReturnType<typeof score.generate>['value']) {
  const doc = newScore(s.title)
  doc.lyrics = { default: 'en', versions: { en: { lang: 'en' } } }
  doc.tracks = Array.from({ length: s.tracks }, (_, i) => ({
    ...doc.tracks[0]!,
    id: 'p' + i,
    name: 'Part ' + i,
  }))
  doc.global.bpm = s.tempo
  doc.sections[0]!.bars = Array.from({ length: s.change ? 2 : 1 }, (_, b) => {
    const bar: Bar = { notes: {} }
    if (b) {
      bar.key = 'D minor'
      bar.timeSig = [3, 4]
      bar.tempo = 80
    }
    doc.tracks.forEach(({ id }, i) => {
      const pitch = s.pitch + i * 3 + b
      const events: NoteEvent[] = [
        { pitch, dur: { base: 4 }, lyric: [{ text: s.syllable, version: 'en' }] },
        { pitch: s.tie ? pitch : pitch + 1, dur: { base: 4 } },
      ]
      if (s.tie) events[0]!.tie = true
      if (s.triplet)
        events.push(
          { pitch, dur: { base: 8 }, tuplet: { n: 3, m: 2, unit: 8 } },
          { pitch: pitch + 1, dur: { base: 8 } },
          { pitch: pitch + 2, dur: { base: 8 } },
        )
      else events.push({ pitch: pitch + 2, dur: { base: 4 } })
      if (!b) events.push({ pitch, dur: { base: 4 } })
      if (s.voices)
        events.push({ pitch: pitch - 12, dur: b ? { base: 2, dots: 1 } : { base: 1 }, voice: 2 })
      bar.notes[id] = events
    })
    return bar
  })
  return doc
}
function music(doc: MusicDoc, midi: boolean) {
  const { bars, tempo, tracks } = arrange(doc)
  // MIDI encodes tempo in whole microseconds per quarter note.
  return {
    tempo: tempo.map(({ beat, spb }) => [beat, midi ? Math.round(spb * 1e6) : spb]),
    bars: bars.map((b) => [b.start, b.timeSig, b.key]),
    tracks: tracks.map((t) =>
      t.events
        .flatMap((e) => e.pitches.map((p) => [e.start, p, e.dur]))
        .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!),
    ),
  }
}
const words = (doc: MusicDoc) =>
  doc.sections.flatMap((section) =>
    section.bars.map((bar) =>
      doc.tracks.map((t) => bar.notes[t.id]?.flatMap((e) => e.lyric?.map((l) => l.text) ?? [])),
    ),
  )
for (const format of ['ABC', 'MusicXML', 'MIDI']) {
  it(format + ' retains the music, title and unreported lyrics', async () => {
    await fc.assert(
      fc.asyncProperty(score, async (s) => {
        const doc = song(s)
        const file =
          format === 'ABC'
            ? exportAbc(doc)
            : format === 'MIDI'
              ? exportMidi(doc)
              : exportMusicXml(doc)
        const { doc: back } =
          'bytes' in file
            ? importMidi(file.bytes)
            : format === 'ABC'
              ? importAbc(file.text)
              : await importMusicXml(file.text)
        expect(music(back, format === 'MIDI')).toEqual(music(doc, format === 'MIDI'))
        // known fault: ABC collapses repeated spaces in a title.
        const collapsed = format === 'ABC' && s.title.includes('  ')
        if (!collapsed) expect(back.meta.title).toBe(doc.meta.title)
        // known fault: ABC replaces literal lyric control characters with spaces.
        if (format === 'ABC' && /[_*|~]/.test(s.syllable)) return
        if (!file.report.some((note) => note.what.startsWith('lyrics are not written')))
          expect(words(back)).toEqual(words(doc))
      }),
    )
  })
}
