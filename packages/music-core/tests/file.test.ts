// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  MusicFileError,
  gladmusicJsonSchema,
  newScore,
  parseMusicFile,
  serialize,
  serializeText,
} from '../src'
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
    const base = JSON.parse(new TextDecoder().decode(sampleBytes()))
    const reject = (mutate: (doc: any) => void, message: RegExp) => {
      const doc = structuredClone(base)
      mutate(doc)
      expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(MusicFileError)
      expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(message)
    }
    reject((d) => (d.schema = 5), /unsupported schema version 5/)
    reject((d) => (d.format = 'other'), /not a \.gladmusic file/)
    reject(
      (d) => (d.sections[1].bars[0].notes.melody[0].dur = { base: 3 }),
      /sections\[1\]\.bars\[0\]\.notes\.melody\[0\]\.dur\.base/,
    )
    reject((d) => {
      d.schema = 2
      d.sections[1].bars[0].notes.melody[0].dur = { base: 32, dots: 2 }
    }, /two dots on whole to 16th/)
    reject((d) => (d.sections[1].bars[0].notes.melody[0].pitch = 128), /pitch/)
    reject((d) => (d.sections[1].bars[0].notes.pad = []), /"pad" is not a notes track/)
    reject((d) => (d.sections[1].bars[0].extra = 1), /extra|Unrecognized/i)
    reject((d) => (d.sections[1].bars[0].chords[0].beat = 5), /past the bar/)
    reject((d) => (d.form = ['nope']), /unknown section "nope"/)
    reject(
      (d) => (d.tracks[0].instrument.params.wobble = 1),
      /"wobble" is not a parameter of epiano/,
    )
    reject((d) => (d.sections[0].patterns.melody = null), /"melody" is not an auto track/)
    reject((d) => (d.tracks[3].pattern = { role: 'pad', low: 50 }), /pattern is for "pad"/)
    expect(() => parseMusicFile('{')).toThrow(/not JSON/)
  })

  it('music schema file matches the zod schema', () => {
    const path = fileURLToPath(new URL('../schema/gladmusic-4.json', import.meta.url))
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(gladmusicJsonSchema())
  })

  it('a section mix is schema 4 and names known tracks', () => {
    const doc = newScore()
    const track = doc.tracks[0]!.id
    doc.sections[0]!.mix = { [track]: { gainDb: -6, mute: true } }
    const text = serializeText(doc)
    expect(JSON.parse(text).schema).toBe(4)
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

  it('opens a score whose bars are not full, for check to report', () => {
    const doc = sample()
    doc.sections[1]!.bars[0]!.notes.melody!.pop()
    expect(() => parseMusicFile(serializeText(doc))).not.toThrow()
  })
})
