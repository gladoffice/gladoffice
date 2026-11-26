// SPDX-License-Identifier: Apache-2.0
// Unknown fields and `extensions` (docs/spec/music/format-ops.md, File format).
import { describe, expect, it } from 'vitest'
import { MusicFileError, parseMusicFile, serializeText, type MusicDoc } from '../src'
import { sample, undoable } from './helpers'

const SMALL = { vendor: 'acme', on: true, n: null }
/** Too long for one line, nested, with numbers JSON writes differently from the score's. */
const BIG = {
  'acme.studio': {
    take: 3,
    gain: 1.23456789123,
    tiny: 1e-9,
    big: 1.2345678901234567e19,
    neg: -0.5,
    list: [1, 'two', [3, { four: 4 }], { five: [] }, {}],
    text: 'quotes " and \\ and é and 中文 and a newline\n',
  },
  other: [{ a: 1 }, { b: [true, false, null] }],
}

function withExtensions(): MusicDoc {
  const doc = sample()
  doc.extensions = BIG
  doc.tracks[0]!.extensions = SMALL
  doc.tracks[1]!.extensions = {}
  doc.sections[0]!.extensions = BIG
  doc.sections[1]!.extensions = SMALL
  return doc
}

const fileOf = (doc: MusicDoc) => JSON.parse(serializeText(doc))
const refuse = (file: unknown, path: string) => {
  const text = JSON.stringify(file)
  expect(() => parseMusicFile(text)).toThrow(MusicFileError)
  try {
    parseMusicFile(text)
  } catch (error) {
    expect((error as MusicFileError).path).toBe(path)
  }
}

describe('gladmusic extensions', () => {
  it('music parse refuses an unknown field and names its path', () => {
    const cases: [(f: any) => void, string][] = [
      [(f) => (f.extra = 1), 'extra'],
      [(f) => (f.tracks[2].extra = 1), 'tracks[2].extra'],
      [(f) => (f.sections[1].extra = 1), 'sections[1].extra'],
      [(f) => (f.master.reverb.extra = 1), 'master.reverb.extra'],
      [(f) => (f.meta.extensions = {}), 'meta.extensions'],
      [(f) => (f.tracks[0].instrument.extensions = {}), 'tracks[0].instrument.extensions'],
    ]
    for (const [mutate, path] of cases) {
      const file = fileOf(sample())
      mutate(file)
      refuse(file, path)
      expect(() => parseMusicFile(JSON.stringify(file))).toThrow(`${path}: unknown field`)
    }
  })

  it('music file round-trips extensions byte-identically at the envelope, track and section', () => {
    const doc = withExtensions()
    const text = serializeText(doc)
    const read = parseMusicFile(text)
    expect(read.extensions).toEqual(BIG)
    expect(read.tracks[0]!.extensions).toEqual(SMALL)
    expect(read.tracks[1]!.extensions).toEqual({})
    expect(read.sections[0]!.extensions).toEqual(BIG)
    expect(read.sections[1]!.extensions).toEqual(SMALL)
    expect(read).toEqual(doc)
    expect(serializeText(read)).toBe(text)
    // the numbers are written as JSON writes them, not rounded like the score's
    expect(text).toContain('"gain": 1.23456789123')
    expect(text).toContain('"tiny": 1e-9')
    // each object's last key, small ones on one line
    const file = JSON.parse(text)
    expect(Object.keys(file).at(-1)).toBe('extensions')
    expect(Object.keys(file.tracks[0]).at(-1)).toBe('extensions')
    expect(Object.keys(file.sections[0]).at(-1)).toBe('extensions')
    expect(text).toContain('"extensions": {"vendor": "acme", "on": true, "n": null}')
    // a file laid out by another tool reads to the same extensions and is rewritten
    const other = parseMusicFile(JSON.stringify(file))
    expect(other).toEqual(doc)
    expect(serializeText(other)).toBe(text)
  })

  it('music parse refuses extensions that are not a JSON object', () => {
    for (const value of [[1], 'x', 3, null, true]) {
      for (const [mutate, path] of [
        [(f: any) => (f.extensions = value), 'extensions'],
        [(f: any) => (f.tracks[1].extensions = value), 'tracks[1].extensions'],
        [(f: any) => (f.sections[0].extensions = value), 'sections[0].extensions'],
      ] as const) {
        const file = fileOf(sample())
        mutate(file)
        refuse(file, path)
      }
    }
  })

  it('music ops carry extensions through and duplicate_section and duplicate_track copy them', () => {
    const doc = withExtensions()
    const section = doc.sections[0]!
    const track = doc.tracks[0]!
    const out = undoable(doc, [
      { op: 'rename_section', section: section.id, name: 'Renamed' },
      { op: 'set_track_mix', track: track.id, gainDb: -2 },
      { op: 'set_track_name', track: track.id, name: 'Lead' },
      { op: 'set_global', bpm: 90 },
      { op: 'duplicate_section', section: section.id },
      { op: 'duplicate_track', track: track.id },
    ])
    expect(out.extensions).toEqual(BIG)
    expect(out.sections[0]!.extensions).toEqual(BIG)
    expect(out.sections[1]!.extensions).toEqual(BIG)
    expect(out.sections[2]!.extensions).toEqual(SMALL)
    expect(out.tracks[0]!.extensions).toEqual(SMALL)
    expect(out.tracks[1]!.extensions).toEqual(SMALL)
    expect(out.tracks[2]!.extensions).toEqual({})
    // copies, not shared objects
    expect(out.sections[1]!.extensions).not.toBe(out.sections[0]!.extensions)
    expect(out.tracks[1]!.extensions).not.toBe(out.tracks[0]!.extensions)
  })
})
