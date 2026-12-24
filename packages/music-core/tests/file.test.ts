// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { MusicFileError, newScore, parseMusicFile, serialize, serializeText } from '../src'
import { sample, sampleBytes } from './helpers'

describe('gladmusic file', () => {
  it('music file round-trips the sample score byte-identically', () => {
    const bytes = sampleBytes()
    expect(Buffer.from(serialize(parseMusicFile(bytes))).equals(Buffer.from(bytes))).toBe(true)
    // a new score too, and the text ends with one newline
    const text = serializeText(newScore('Test'))
    expect(serializeText(parseMusicFile(text))).toBe(text)
    expect(text.endsWith('}\n')).toBe(true)
  })

  it('music parse rejects unknown schema versions and malformed bars', () => {
    const reject = (mutate: (doc: any) => void, message: RegExp) => {
      const doc = sample() as any
      mutate(doc)
      const text = serializeText(doc)
      expect(() => parseMusicFile(text)).toThrow(MusicFileError)
      expect(() => parseMusicFile(text)).toThrow(message)
    }
    const rejectText = (mutate: (file: any) => void, message: RegExp) => {
      const file = JSON.parse(serializeText(sample()))
      mutate(file)
      expect(() => parseMusicFile(JSON.stringify(file))).toThrow(MusicFileError)
      expect(() => parseMusicFile(JSON.stringify(file))).toThrow(message)
    }
    // a newer major is the shared error every format gives (file-version.test.ts)
    const newer = JSON.parse(serializeText(sample()))
    newer.schema = 5
    expect(() => parseMusicFile(JSON.stringify(newer))).toThrow(
      /^This song was made with a newer GladOffice \(file schema 5; this version reads 2\)/,
    )
    rejectText((f) => (f.schema = 1), /schema is not 2/)
    rejectText((f) => (f.format = 'other'), /not a \.gladmusic file/)
    reject(
      (d) => (d.sections[1].bars[0].notes.melody[0].dur = { base: 3 }),
      /sections\[1\]\.bars\[0\]\.melody: "3" is not a duration/,
    )
    reject(
      (d) => (d.sections[1].bars[0].notes.melody[0].dur = { base: 32, dots: 2 }),
      /two dots on whole to 16th/,
    )
    reject((d) => (d.sections[1].bars[0].notes.melody[0].pitch = 128), /pitch/)
    reject(
      (d) => (d.sections[1].bars[0].notes.pad = []),
      /sections\[1\]\.bars\[0\]\.pad: "" is not a pattern/,
    )
    rejectText((f) => (f.sections[1].extra = 1), /extra|Unrecognized/i)
    reject((d) => (d.sections[1].bars[0].chords[0].beat = 5), /past the bar/)
    reject((d) => (d.form = ['nope']), /unknown section "nope"/)
    reject((d) => (d.sections[0].patterns.melody = null), /"melody" is not an auto track/)
    reject((d) => (d.tracks[3].pattern = { role: 'pad', low: 50 }), /pattern is for "pad"/)
    expect(() => parseMusicFile('{')).toThrow(/not JSON/)
  })

  it('a section mix names known tracks', () => {
    const doc = newScore()
    const track = doc.tracks[0]!.id
    doc.sections[0]!.mix = { [track]: { gainDb: -6, mute: true } }
    const text = serializeText(doc)
    expect(parseMusicFile(text).sections[0]!.mix).toEqual({ [track]: { gainDb: -6, mute: true } })
    doc.sections[0]!.mix = { ghost: { mute: true } }
    expect(() => parseMusicFile(serialize(doc))).toThrow('sections[0].mix.ghost')
    doc.sections[0]!.mix = { [track]: { gainDb: 30 } }
    expect(() => parseMusicFile(serialize(doc))).toThrow(MusicFileError)
  })

  it('music parse rejects duplicate chord beats with the bar path', () => {
    const doc = newScore()
    doc.sections[0]!.bars[0]!.chords = [
      { beat: 1, symbol: 'C' },
      { beat: 3, symbol: 'G' },
      { beat: 1, symbol: 'F' },
    ]
    expect(() => parseMusicFile(serialize(doc))).toThrow(MusicFileError)
    expect(() => parseMusicFile(serialize(doc))).toThrow(
      'sections[0].bars[0].chords: duplicate chord beats are not allowed in a bar',
    )
  })

  it('music parse opens a bar of 1,024 events and names the bar of one more', () => {
    const doc = newScore()
    const sixtyFourths = (voices: number) =>
      Array.from({ length: voices * 64 }, (_, i) => ({
        pitch: 60,
        dur: { base: 64 as const },
        ...(i >= 64 ? { voice: (Math.floor(i / 64) + 1) as 2 } : {}),
      }))
    doc.sections[0]!.bars[1]!.notes.melody = sixtyFourths(5)
    expect(parseMusicFile(serialize(doc)).sections[0]!.bars[1]!.notes.melody).toHaveLength(320)
    const long = doc.sections[0]!.bars[1]!
    long.partial = 16 * 192
    long.notes.melody = Array.from({ length: 1024 }, () => ({ pitch: 60, dur: { base: 64 } }))
    expect(() => parseMusicFile(serialize(doc))).not.toThrow()
    long.notes.melody.push({ pitch: 60, dur: { base: 64 } })
    expect(() => parseMusicFile(serialize(doc))).toThrow(
      'sections[0].bars[1].notes.melody: a track writes at most 1,024 events in a bar',
    )
  })

  it('opens a score whose bars are not full, for check to report', () => {
    const doc = sample()
    doc.sections[1]!.bars[0]!.notes.melody!.pop()
    expect(() => parseMusicFile(serializeText(doc))).not.toThrow()
  })
})
