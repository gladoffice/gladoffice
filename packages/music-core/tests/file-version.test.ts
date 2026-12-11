// SPDX-License-Identifier: Apache-2.0
// Schema 2's versions, JSON Schema and git merges (docs/spec/music/format-ops.md, File format).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readVersion } from '@gladoffice/gladformat/version'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it, vi } from 'vitest'
import { applyMusicOps, parseMusicFile, readMusicFile, serializeText, type MusicDoc } from '../src'
import { musicDocSchema } from '../src/file'
import { gladmusicSchema } from '../src/file-schema'
import { readMusicFileText } from '../src/file-text'
import { FILE_MINOR, FILE_SCHEMA } from '../src/file-version'
import { sample } from './helpers'

const json = () => JSON.parse(serializeText(sample()))
const text = (file: unknown) => JSON.stringify(file, null, 2)

describe('gladmusic versions', () => {
  it('a newer major is refused and an older schema is refused', () => {
    const file = json()
    file.schema = 3
    expect(() => parseMusicFile(text(file))).toThrow(
      expect.objectContaining({
        code: 'newer_format',
        format: 'gladmusic',
        fileSchema: 3,
        appSchema: 2,
        message:
          'This song was made with a newer GladOffice (file schema 3; this version reads 2). Update GladOffice to open it.',
      }),
    )
    file.schema = 1
    expect(() => parseMusicFile(text(file))).toThrow('schema is not 2')
    file.schema = '2'
    expect(() => parseMusicFile(text(file))).toThrow('schema is not a number')
    file.schema = 2
    file.minor = -1
    expect(() => parseMusicFile(text(file))).toThrow('minor is not a whole number of 0 or more')
  })

  it('gladmusic refuses and accepts versions exactly as readVersion does', () => {
    const song = json()
    delete song.schema
    const mine = { format: 'gladmusic', schema: FILE_SCHEMA, minor: FILE_MINOR }
    for (const version of [
      { schema: 3 },
      { schema: 1 },
      { schema: '2' },
      {},
      { schema: 2, minor: -1 },
      { schema: 2, minor: 1.5 },
      { schema: 2, minor: 'x' },
      { schema: 2, minor: 0 },
      { schema: 2, minor: 1 },
      { schema: 2 },
    ]) {
      const file = text({ ...song, ...version })
      try {
        readVersion(version, mine, (_code, message) => {
          throw new Error(message)
        })
      } catch (error) {
        // a newer major is the shared newer_format error, the rest the format's own
        const newer = (error as { code?: string }).code === 'newer_format'
        expect(() => readMusicFileText(file)).toThrow(
          expect.objectContaining({
            message: (error as Error).message,
            ...(newer ? { code: 'newer_format' } : { path: '' }),
          }),
        )
        continue
      }
      expect(readMusicFileText(file).minor).toBe(version.minor ?? 0)
    }
  })

  it("a track's part is written at 2.1 and refused at 2.0", () => {
    const doc = sample()
    doc.tracks[0]!.part = 'P1'
    const file = JSON.parse(serializeText(doc))
    expect([file.minor, file.tracks[0].part]).toEqual([1, 'P1'])
    expect(readMusicFile(text(file)).doc.tracks[0]!.part).toBe('P1')
    delete file.minor
    expect(() => parseMusicFile(text(file))).toThrow('needs "minor": 1')
    file.minor = 1
    file.tracks[0].part = ''
    expect(() => parseMusicFile(text(file))).toThrow()
  })

  it('a newer minor opens with unknown keys and marks ignored and says so', () => {
    const file = json()
    file.minor = 3
    file.lyricsFont = 'Serif'
    file.tracks[0].colour = '#c04040'
    file.sections[1].tempoMap = [1, 2]
    file.sections[1].bars[0].hologram = 'C4/4'
    file.sections[1].bars[0].melody += ';glow=2;shimmer'
    file.sections[1].bars[0].bar += ' swing=0.6'
    file.tracks[3].pattern += ' groove=late'
    const { doc, newer } = readMusicFile(text(file))
    expect(newer).toEqual({ schema: 2, minor: 3 })
    expect(doc).toEqual(sample())
    // written back, it is this version's file: schema 2.0, what it did not know left out
    expect(serializeText(doc)).toBe(serializeText(sample()))
    expect(readMusicFile(serializeText(sample())).newer).toBeNull()
  })

  it('a newer minor drops all its unknown keys in one pass, not one score check per key', () => {
    const file = json()
    file.minor = 3
    for (const track of file.tracks) track.colour = '#c04040'
    file.lyricsFont = 'Serif'
    const expected = sample()
    const check = vi.spyOn(musicDocSchema, 'safeParse')
    try {
      expect(readMusicFile(text(file)).doc).toEqual(expected)
      // one check finds every unknown key, the second passes
      expect(check).toHaveBeenCalledTimes(2)
    } finally {
      check.mockRestore()
    }
  })

  it('the synth version is written as 1, kept when higher, absent reads as 1 and must be a whole number', () => {
    expect(json().synth).toBe(1)
    const newer = json()
    newer.synth = 3
    expect(JSON.parse(serializeText(parseMusicFile(text(newer)))).synth).toBe(3)
    const old = json()
    delete old.synth
    expect(JSON.parse(serializeText(parseMusicFile(text(old)))).synth).toBe(1)
    for (const bad of [0, 1.5, '1']) {
      const file = json()
      file.synth = bad
      expect(() => parseMusicFile(text(file)), String(bad)).toThrow()
    }
  })

  it('unknown keys stay errors at minor 0', () => {
    const at = (mutate: (file: any) => void, message: string | RegExp) => {
      const file = json()
      mutate(file)
      expect(() => parseMusicFile(text(file))).toThrow(message)
      file.minor = 0
      expect(() => parseMusicFile(text(file))).toThrow(message)
    }
    at((f) => (f.lyricsFont = 'Serif'), 'lyricsFont: unknown field')
    at((f) => (f.tracks[0].colour = 'red'), 'tracks[0].colour: unknown field')
    at(
      (f) => (f.sections[1].bars[0].hologram = ''),
      'sections[1].bars[0].hologram: "hologram" is not a track',
    )
    at((f) => (f.sections[1].bars[0].melody += ';glow=2'), /"glow" is not a mark/)
    at((f) => (f.sections[1].bars[0].bar += ' swing=0.6'), /"swing" is not a bar mark/)
    at((f) => (f.tracks[3].pattern += ' groove=late'), /"groove" is not a field of a arp pattern/)
    at((f) => (f.tracks[0].id = 'bar'), /"bar" is the bar string's key, not a track id/)
  })

  it('file-schema.json is the generated schema', async () => {
    const written = await import('../src/file-schema.json')
    // run `bun run gen:gladmusic-schema` when this fails
    expect(JSON.parse(JSON.stringify(written.default))).toEqual(gladmusicSchema())
  })

  it("the JSON Schema accepts every library piece and the spec's examples and refuses a broken envelope", () => {
    const validate = new Ajv2020({ strict: true }).compile(
      gladmusicSchema('https://x/gladmusic.json'),
    )
    const folder = join(import.meta.dirname, '..', '..', 'music-library', 'library', 'pieces')
    const files = readdirSync(folder).filter((name) => name.endsWith('.gladmusic'))
    expect(files.length).toBeGreaterThan(1500)
    for (const name of files) {
      const ok = validate(JSON.parse(readFileSync(join(folder, name), 'utf8')))
      expect(ok, `${name} ${JSON.stringify(validate.errors)}`).toBe(true)
    }
    const doc = readFileSync(
      join(import.meta.dirname, '..', '..', '..', 'docs', 'format', 'gladmusic.md'),
      'utf8',
    )
    for (const [, example] of doc.matchAll(/```json\n([\s\S]*?)```/g))
      expect(validate(JSON.parse(example!))).toBe(true)
    const broken = [
      (f: any) => (f.schema = 1),
      (f: any) => (f.sections[0].bars[0] = 'D'),
      (f: any) => (f.sections[0].bars[0].bar = 3),
      (f: any) => (f.tracks[0].id = 'bar'),
      (f: any) => (f.extra = true),
      (f: any) => delete f.seed,
    ]
    for (const mutate of broken) {
      const file = json()
      mutate(file)
      expect(validate(file), mutate.toString()).toBe(false)
    }
  })

  it('a bar added on one branch and a track added on another merge in git into a valid file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gladmusic-merge-'))
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
        cwd: dir,
        encoding: 'utf8',
      })
    const write = (doc: MusicDoc) => writeFileSync(join(dir, 'song.gladmusic'), serializeText(doc))
    const apply = (doc: MusicDoc, ops: unknown[]) => {
      const result = applyMusicOps(doc, ops)
      if ('failure' in result) throw new Error(JSON.stringify(result.failure))
      return result.doc
    }
    try {
      const base = sample()
      git('init', '-q', '-b', 'main')
      write(base)
      git('add', '.')
      git('commit', '-qm', 'base')
      // a track that plays in every bar of section "a", at its end too
      git('checkout', '-qb', 'track')
      const withTrack = apply(base, [{ op: 'addTrack', id: 'flute', preset: 'flute' }])
      for (const bar of withTrack.sections.find((s) => s.id === 'a')!.bars)
        bar.notes.flute = [{ pitch: 74, dur: { base: 1 } }]
      write(withTrack)
      git('commit', '-qam', 'track')
      // a bar at the end of section "a" and one inside it
      git('checkout', '-q', 'main')
      write(
        apply(base, [
          { op: 'addBar', section: 'a' },
          { op: 'addBar', section: 'a', at: 3 },
        ]),
      )
      git('commit', '-qam', 'bars')
      git('merge', '-q', '--no-edit', 'track')
      const merged = parseMusicFile(readFileSync(join(dir, 'song.gladmusic')))
      const a = merged.sections.find((s) => s.id === 'a')!
      expect(a.bars.length).toBe(base.sections.find((s) => s.id === 'a')!.bars.length + 2)
      expect(merged.tracks.map((t) => t.id)).toContain('flute')
      // the new bars do not hold the new track: a full-bar rest there
      expect(a.bars.filter((bar) => bar.notes.flute).length).toBe(a.bars.length - 2)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
