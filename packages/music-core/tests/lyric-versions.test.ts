// SPDX-License-Identifier: Apache-2.0
// Lyric versions (owner decision, 2026-12-03; docs/format/gladmusic.md, Lyric versions;
// docs/spec/music/format-ops.md, File format › Lyric versions and Op catalog).
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  exportMusicXml,
  importMusicXml,
  newScore,
  parseMusicFile,
  serializeText,
  type MusicDoc,
} from '../src'
import { gladmusicSchema } from '../src/file-schema'

const validate = new Ajv2020({ strict: true }).compile(gladmusicSchema('https://x/s.json'))
const VERSIONS = {
  default: 'en',
  versions: { en: { lang: 'en' }, de: { lang: 'de', name: 'Deutsch' } },
}

const run = (doc: MusicDoc, ops: unknown[]): MusicDoc => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
const fails = (doc: MusicDoc, ops: unknown[]): string => {
  const result = applyMusicOps(doc, ops)
  if (!('failure' in result)) throw new Error('expected a failure')
  return result.failure.error
}
/** A new score with two versions and one note sung in both. */
const sung = (): MusicDoc =>
  run(newScore(), [
    { op: 'addLyricVersion', lang: 'en' },
    { op: 'addLyricVersion', lang: 'de', name: 'Deutsch' },
    { op: 'setBarNotes', section: 'a', bar: 1, notes: 'C4/2 D4/2' },
    { op: 'setLyrics', section: 'a', bar: 1, text: 'Hel-lo' },
    { op: 'setLyrics', section: 'a', bar: 1, version: 'de', text: 'Hal-lo' },
  ])
const notesTrack = (doc: MusicDoc) => doc.tracks.find((t) => t.kind === 'notes')!.id
const melody = (doc: MusicDoc, bar = 1) => doc.sections[0]!.bars[bar - 1]!.notes[notesTrack(doc)]!
/** The score's file with `edit` applied to its JSON. */
const edited = (doc: MusicDoc, edit: (file: Record<string, any>) => void) => {
  const file = JSON.parse(serializeText(doc))
  edit(file)
  return JSON.stringify(file)
}

describe('lyric versions in the file', () => {
  it('a song without lyrics has no lyrics and stays 2.0', () => {
    const text = serializeText(newScore())
    expect(JSON.parse(text)).not.toHaveProperty('lyrics')
    expect(JSON.parse(text)).not.toHaveProperty('minor')
    expect(parseMusicFile(text)).not.toHaveProperty('lyrics')
  })

  it('lyric versions round-trip and make the file 2.1', () => {
    const doc = sung()
    expect(doc.lyrics).toEqual(VERSIONS)
    const text = serializeText(doc)
    const file = JSON.parse(text)
    expect(file.minor).toBe(1)
    expect(file.lyrics).toEqual(VERSIONS)
    expect(Object.keys(file)).toEqual([
      'format',
      'schema',
      'minor',
      'synth',
      'meta',
      'global',
      'lyrics',
      'seed',
      'form',
      'tracks',
      'master',
      'sections',
    ])
    expect(text).toContain('C4/2;lyric[en]=Hel-;lyric[de]=Hal- D4/2;lyric[en]=-lo;lyric[de]=-lo')
    const read = parseMusicFile(text)
    expect(read).toEqual(doc)
    expect(serializeText(read)).toBe(text)
    expect(validate(file)).toBe(true)
  })

  it('bad lyrics refuse the file with their path', () => {
    const doc = sung()
    const refused = (edit: (file: Record<string, any>) => void, message: string) =>
      expect(() => parseMusicFile(edited(doc, edit))).toThrow(message)
    refused((f) => (f.lyrics.default = 'fr'), 'lyrics.default: "fr" is not one of the versions')
    refused(
      (f) => (f.lyrics.versions.de.lang = 'not a tag'),
      'lyrics.versions.de.lang: expected a short BCP-47 language tag',
    )
    refused(
      (f) => (f.lyrics.versions.de.colour = 'red'),
      'lyrics.versions.de.colour: unknown field',
    )
    refused((f) => (f.lyrics.versions.de.name = ''), 'lyrics.versions.de.name')
    refused((f) => (f.lyrics.versions = {}), 'lyrics.versions: 1 to 32 versions')
    refused((f) => {
      f.lyrics.versions['bad id'] = { lang: 'en' }
    }, 'lyrics.versions.bad id: a version id is 1 to 24 letters, digits and hyphens')
    refused((f) => delete f.minor, 'lyrics needs "minor": 1')
    const noMinor = JSON.parse(edited(doc, (f) => delete f.minor))
    expect(validate(noMinor)).toBe(false)
    const badDefault = JSON.parse(edited(doc, (f) => (f.lyrics.versions.de.lang = 'not a tag')))
    expect(validate(badDefault)).toBe(false)
  })

  it('a lyric of an unknown version is refused', () => {
    const doc = sung()
    expect(() => parseMusicFile(edited(doc, (f) => delete f.lyrics.versions.de))).toThrow(
      'lyric version "de" is not in lyrics',
    )
    expect(() =>
      parseMusicFile(
        edited(doc, (f) => {
          delete f.lyrics
          delete f.minor
        }),
      ),
    ).toThrow('lyric version "en" is not in lyrics')
    // a lyric without a version is not a mark
    expect(() =>
      parseMusicFile(
        edited(doc, (f) => {
          f.sections[0].bars[0][notesTrack(doc)] = 'C4/1;lyric=la'
        }),
      ),
    ).toThrow(/"lyric" is not a mark|lyric=/)
  })

  it('two versions of one note keep their order', () => {
    const doc = sung()
    expect(melody(doc)[0]!.lyric).toEqual([
      { text: 'Hel', version: 'en', syllabic: 'begin' },
      { text: 'Hal', version: 'de', syllabic: 'begin' },
    ])
    // out of the order of lyrics.versions, or one version and verse twice: refused
    const swapped = edited(doc, (f) => {
      const track = Object.keys(f.sections[0].bars[0]).find((k) => k !== 'bar')!
      f.sections[0].bars[0][track] = 'C4/2;lyric[de]=Hal-;lyric[en]=Hel- D4/2'
    })
    expect(() => parseMusicFile(swapped)).toThrow('versions in order')
    const twice = edited(doc, (f) => {
      const track = Object.keys(f.sections[0].bars[0]).find((k) => k !== 'bar')!
      f.sections[0].bars[0][track] = 'C4/2;lyric[en]=Hel-;lyric[en]=Hal- D4/2'
    })
    expect(() => parseMusicFile(twice)).toThrow('versions in order')
  })
})

describe('lyric version ops', () => {
  it('setLyric and setLyrics write into the default version or the one named', () => {
    let doc = sung()
    doc = run(doc, [
      { op: 'setLyric', section: 'a', bar: 1, note: 2, text: 'lo', syllabic: 'end', verse: 2 },
      { op: 'setLyric', section: 'a', bar: 1, note: 1, version: 'de', text: null },
    ])
    expect(melody(doc)[0]!.lyric).toEqual([{ text: 'Hel', version: 'en', syllabic: 'begin' }])
    expect(melody(doc)[1]!.lyric).toEqual([
      { text: 'lo', version: 'en', syllabic: 'end' },
      { text: 'lo', version: 'en', verse: 2, syllabic: 'end' },
      { text: 'lo', version: 'de', syllabic: 'end' },
    ])
    expect(
      fails(doc, [{ op: 'setLyrics', section: 'a', bar: 1, version: 'fr', text: 'la' }]),
    ).toMatch(/no lyric version "fr"/)
  })

  it("pasted syllables of another song's version or of none go to the default version", () => {
    const clip = {
      format: 'gladmusic-clip',
      version: 1,
      kind: 'notes',
      events: [
        { pitch: 'E4', dur: '2', lyric: [{ text: 'one' }] },
        { pitch: 'F4', dur: '2', lyric: [{ text: 'two', version: 'xx', verse: 2 }] },
      ],
    }
    const doc = run(sung(), [
      { op: 'selectLyricVersion', version: 'de' },
      { op: 'paste', section: 'a', bar: 1, clip },
    ])
    expect(melody(doc)[0]!.lyric).toEqual([{ text: 'one', version: 'de' }])
    expect(melody(doc)[1]!.lyric).toEqual([{ text: 'two', version: 'de', verse: 2 }])
  })

  it('a song without versions refuses setLyrics', () => {
    const doc = run(newScore(), [{ op: 'setBarNotes', section: 'a', bar: 1, notes: 'C4/1' }])
    const refusal = fails(doc, [{ op: 'setLyrics', section: 'a', bar: 1, text: 'la' }])
    expect(refusal).toMatch(/addLyricVersion/)
    expect(refusal).toMatch(/\blang\b/)
  })

  it('setLyrics with lang finds or adds the version of that language', () => {
    // a song without versions: one call adds the version, the default as the first
    let doc = run(newScore(), [
      { op: 'setBarNotes', section: 'a', bar: 1, notes: 'C4/2 D4/2' },
      { op: 'setLyrics', section: 'a', bar: 1, lang: 'fr', text: 'Frè-re' },
    ])
    expect(doc.lyrics).toEqual({ default: 'fr', versions: { fr: { lang: 'fr' } } })
    expect(melody(doc)[0]!.lyric).toEqual([{ text: 'Frè', version: 'fr', syllabic: 'begin' }])
    // the song's version of that language is used; another language adds one, not the default
    doc = run(doc, [
      { op: 'setLyric', section: 'a', bar: 1, note: 2, lang: 'fr', text: 'Jacques' },
      { op: 'setLyrics', section: 'a', bar: 1, lang: 'en', text: 'Are you' },
      { op: 'setLyric', section: 'a', bar: 1, note: 1, version: 'party', lang: 'en', text: 'Hey' },
    ])
    expect(doc.lyrics).toEqual({
      default: 'fr',
      versions: { fr: { lang: 'fr' }, en: { lang: 'en' }, party: { lang: 'en' } },
    })
    expect(melody(doc)[1]!.lyric!.map((l) => `${l.version}:${l.text}`)).toEqual([
      'fr:Jacques',
      'en:you',
    ])
    // a version of another language is refused, and lang is checked as addLyricVersion's
    expect(
      fails(doc, [
        { op: 'setLyrics', section: 'a', bar: 1, version: 'fr', lang: 'de', text: 'la' },
      ]),
    ).toMatch(/"fr" is in fr, not de/)
    expect(
      fails(doc, [{ op: 'setLyrics', section: 'a', bar: 1, lang: 'x y', text: 'la' }]),
    ).toMatch(/BCP-47/)
  })

  it('addLyricVersion names the version after its language and copies another', () => {
    let doc = sung()
    doc = run(doc, [
      { op: 'addLyricVersion', lang: 'de', copyFrom: 'en' },
      { op: 'addLyricVersion', lang: 'zh-Hant', id: 'tw' },
    ])
    expect(Object.keys(doc.lyrics!.versions)).toEqual(['en', 'de', 'de-2', 'tw'])
    expect(doc.lyrics!.default).toBe('en')
    expect(melody(doc)[0]!.lyric!.map((l) => `${l.version}:${l.text}`)).toEqual([
      'en:Hel',
      'de:Hal',
      'de-2:Hel',
    ])
    expect(fails(doc, [{ op: 'addLyricVersion', lang: 'en', id: 'de' }])).toMatch(/already/)
    expect(fails(doc, [{ op: 'addLyricVersion', lang: 'not a tag' }])).toMatch(/BCP-47/)
    expect(fails(doc, [{ op: 'addLyricVersion', lang: 'en', copyFrom: 'xx' }])).toMatch(
      /no lyric version "xx"/,
    )
    // the first version of a song is its default
    const first = run(newScore(), [{ op: 'addLyricVersion', lang: 'fr' }])
    expect(first.lyrics).toEqual({ default: 'fr', versions: { fr: { lang: 'fr' } } })
  })

  it('deleting the default version moves the default and the last one removes lyrics', () => {
    let doc = run(sung(), [{ op: 'deleteLyricVersion', version: 'en' }])
    expect(doc.lyrics).toEqual({ default: 'de', versions: { de: { lang: 'de', name: 'Deutsch' } } })
    expect(melody(doc)[0]!.lyric).toEqual([{ text: 'Hal', version: 'de', syllabic: 'begin' }])
    doc = run(doc, [{ op: 'deleteLyricVersion', version: 'de' }])
    expect(doc).not.toHaveProperty('lyrics')
    expect(melody(doc)[0]!.lyric).toBeUndefined()
    expect(JSON.parse(serializeText(doc))).not.toHaveProperty('minor')
  })

  it('renameLyricVersion and selectLyricVersion are checked as the file is', () => {
    let doc = run(sung(), [
      { op: 'renameLyricVersion', version: 'de', name: null, lang: 'de-AT' },
      { op: 'renameLyricVersion', version: 'en', name: 'Party' },
      { op: 'selectLyricVersion', version: 'de' },
    ])
    expect(doc.lyrics).toEqual({
      default: 'de',
      versions: { en: { lang: 'en', name: 'Party' }, de: { lang: 'de-AT' } },
    })
    expect(fails(doc, [{ op: 'selectLyricVersion', version: 'fr' }])).toMatch(/no lyric version/)
    expect(fails(doc, [{ op: 'renameLyricVersion', version: 'en', lang: 'x y' }])).toMatch(/BCP-47/)
    expect(fails(doc, [{ op: 'renameLyricVersion', version: 'en', name: '' }])).toBeTruthy()
    doc = run(doc, [{ op: 'selectLyricVersion', version: 'en' }])
    expect(doc.lyrics!.default).toBe('en')
  })
})

describe('lyric versions in MusicXML', () => {
  it('MusicXML writes the default version with its language and reads each language as a version', async () => {
    const doc = run(sung(), [{ op: 'selectLyricVersion', version: 'de' }])
    const xml = exportMusicXml(doc).text
    expect(xml).toContain(
      '<lyric number="1"><syllabic>begin</syllabic><text xml:lang="de">Hal</text>',
    )
    expect(xml).not.toContain('>Hel<')
    // a file with two languages comes back as two versions, the first the default
    const both = xml.replace(
      '<lyric number="1"><syllabic>begin</syllabic><text xml:lang="de">Hal</text></lyric>',
      '<lyric number="1"><syllabic>begin</syllabic><text xml:lang="de">Hal</text></lyric>' +
        '<lyric number="2"><syllabic>begin</syllabic><text xml:lang="en">Hel</text></lyric>',
    )
    const imported = (await importMusicXml(both)).doc
    expect(imported.lyrics).toEqual({
      default: 'de',
      versions: { de: { lang: 'de' }, en: { lang: 'en' } },
    })
    const first = imported.sections[0]!.bars[0]!.notes[imported.tracks[0]!.id]![0]!
    expect(first.lyric).toEqual([
      { text: 'Hal', version: 'de', syllabic: 'begin' },
      { text: 'Hel', version: 'en', syllabic: 'begin' },
    ])
    // lyrics without a language are one version "und"
    const plain = (await importMusicXml(xml.replaceAll(' xml:lang="de"', ''))).doc
    expect(plain.lyrics).toEqual({ default: 'und', versions: { und: { lang: 'und' } } })
  })
})
