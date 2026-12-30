// SPDX-License-Identifier: Apache-2.0
// The Audio editor's project in the CLI (docs/format/gladaudio.md, Interop).
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'
import { unzipSync } from 'fflate'
import { AudioDoc, keepSourceMedia } from '@gladoffice/audio-core'
import { newScore } from '@gladoffice/music-core'
import { serialize } from '@gladoffice/music-core/file'
import { packProject, writeProject } from '@gladoffice/audio-core/project'
import { infoItem, withTags } from '@gladoffice/audio-core/tags'
import { projectTags } from '@gladoffice/audio-core/text-tags'
import { readWav, writeWav } from '@gladoffice/audio-core/wav'
import { sha256Hex } from '@gladoffice/platform/sha256'
import { encodeSound } from '../src/formats/audio'
import { run, tempDir } from './helpers'

// no local browser in this file: the MP3 source cannot be decoded
vi.mock('../src/browser-path', async (original) => ({
  ...(await original<typeof import('../src/browser-path')>()),
  findBrowser: () => null,
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const REPO = resolve(__dirname, '../../..')
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const RATE = 8000

/** a stereo tone of `seconds` at `amp` */
function tone(dir: string, name: string, seconds: number, amp: number) {
  const left = Float32Array.from(
    { length: seconds * RATE },
    (_, i) => amp * Math.sin((2 * Math.PI * 440 * i) / RATE),
  )
  const path = join(dir, name)
  writeFileSync(path, writeWav([left, left.slice()], RATE))
  return path
}

const peak = (channels: Float32Array[]) =>
  Math.max(...channels.map((c) => c.reduce((m, x) => Math.max(m, Math.abs(x)), 0)))

/** a batch that changes nothing (a batch has at least one op) */
const KEEP = [{ op: 'setTrack', track: 't1', solo: false }]

function ops(dir: string, name: string, list: unknown[]) {
  const path = join(dir, name)
  writeFileSync(path, JSON.stringify(list))
  return path
}

describe('audio projects in the CLI', () => {
  it('a score goes in as a track, is kept as itself and is replaced by its next version', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const song = join(dir, 'song.gladmusic')
    const score = newScore('Song')
    score.sections[0]!.bars.length = 1
    score.sections[0]!.bars[0]!.notes.melody = [{ pitch: 60, dur: { base: 1 } }]
    writeFileSync(song, serialize(score))
    const project = join(dir, 'film.gladaudio')
    const add = [{ op: 'addTrack', name: 'Song', file: song, at: 1 }]
    const made = await cli(
      ['audio', 'apply', voice, '--ops', ops(dir, 'add.json', add), '--out', project],
      dir,
    )
    expect(made.code, made.stderr).toBe(0)
    const media = () =>
      Object.entries(unzipSync(readFileSync(project))).find(([n]) => n.endsWith('.gladmusic'))![1]
    expect(Buffer.from(media()).equals(readFileSync(song))).toBe(true)

    const track = async () => {
      const read = await cli(['audio', 'read', project], dir)
      return JSON.parse(read.stdout).detail.tracks[1]
    }
    const [clip] = (await track()).clips
    expect(clip).toMatchObject({ from: 1, score: 'song.gladmusic' })

    // half as fast, so longer
    score.global.bpm /= 2
    writeFileSync(song, serialize(score))
    const swap = [{ op: 'replaceSound', track: 't2', at: 1, file: song }]
    const again = await cli(['audio', 'apply', project, '--ops', ops(dir, 'swap.json', swap)], dir)
    expect(again.code, again.stderr).toBe(0)
    expect((await track()).clips[0].to).toBeGreaterThan(clip.to + 1)
    expect(Buffer.from(media()).equals(readFileSync(song))).toBe(true)
  })

  it('audio apply keeps a .gladaudio a project, file or folder, and renders its mix', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 2, 0.25)
    const bed = tone(dir, 'bed.wav', 1, 0.5)
    const project = join(dir, 'session.gladaudio')
    const made = await cli(
      [
        'audio',
        'apply',
        voice,
        '--ops',
        ops(dir, 'make.json', [
          { op: 'addTrack', name: 'Bed', file: bed, at: 0.5 },
          { op: 'setTrack', volume: 0.5, pan: -0.5, colour: 'violet' },
          { op: 'addLabel', text: 'Intro', at: 0, to: 1 },
        ]),
        '--out',
        project,
      ],
      dir,
    )
    expect(made.code, made.stdout).toBe(0)
    // both imported WAVs are kept byte for byte, under their hash
    const zip = unzipSync(readFileSync(project))
    for (const path of [voice, bed]) {
      const bytes = readFileSync(path)
      expect(Buffer.compare(zip[`media/${sha256Hex(bytes).slice(0, 16)}.wav`]!, bytes)).toBe(0)
    }
    // a second apply on the project, in place, finds what the first left
    const again = await cli(
      [
        'audio',
        'apply',
        project,
        '--ops',
        ops(dir, 'mute.json', [{ op: 'setTrack', track: 't2', mute: true }]),
      ],
      dir,
    )
    expect(again.code, again.stdout).toBe(0)
    const read = (await cli(['audio', 'read', project], dir)).json().detail
    expect(read.format).toBe('gladaudio')
    expect(read.tracks.map((t: { name: string }) => t.name)).toEqual(['voice', 'Bed'])
    expect(read.tracks[1]).toMatchObject({ volume: 0.5, mute: true, pan: -0.5, colour: 'violet' })
    expect(read.tracks[0].clips[0].id).toBe('c1')
    expect(read.labels).toEqual([{ id: 'l1', from: 0, to: 1, text: 'Intro' }])
    expect(read.project).toMatchObject({ form: 'zip', bits: 16 })

    // the folder form, then an edit in place keeps it a folder
    const folder = join(dir, 'session-src.gladaudio')
    const asFolder = await cli(
      [
        'audio',
        'apply',
        project,
        '--ops',
        ops(dir, 'none.json', KEEP),
        '--out',
        folder,
        '--folder',
      ],
      dir,
    )
    expect(asFolder.code, asFolder.stdout).toBe(0)
    expect(readFileSync(join(folder, 'mimetype'), 'utf8')).toBe(
      'application/vnd.gladoffice.audio+zip',
    )
    expect(existsSync(join(folder, 'project.json'))).toBe(true)
    const json = JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8'))
    json.meta = { title: 'Session', authors: [{ name: 'Ana', role: 'artist' }] }
    writeFileSync(join(folder, 'project.json'), `${JSON.stringify(json, null, 2)}\n`)
    const inFolder = await cli(
      [
        'audio',
        'apply',
        folder,
        '--ops',
        ops(dir, 'vol.json', [{ op: 'setTrack', track: 't1', volume: 0.5 }]),
      ],
      dir,
    )
    expect(inFolder.code, inFolder.stdout).toBe(0)
    expect(readFileSync(join(folder, 'project.json'), 'utf8')).toContain('"title": "Session"')

    // the mix: the muted bed left out; the folder's tags in the rendered WAV
    const out = join(dir, 'mix.wav')
    const r = await cli(['audio', 'render', project, '--out', out], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(peak(readWav(readFileSync(out)).channels)).toBeCloseTo(0.25, 2)
    const tagged = join(dir, 'tagged.wav')
    expect((await cli(['audio', 'render', folder, '--out', tagged], dir)).code).toBe(0)
    const text = readFileSync(tagged).toString('latin1')
    expect(text).toContain('INFOINAM')
    expect(text).toContain('Session')
    expect(peak(readWav(readFileSync(tagged)).channels)).toBeCloseTo(0.125, 2)
  })

  it('a project made from a sound file keeps its text tags, and a render has them again', async () => {
    const dir = tempDir()
    const tags = { TRACKNUMBER: '3', GENRE: 'Podcast' }
    const items = [infoItem('ITRK', '3'), infoItem('IGNR', 'Podcast')]
    const chunks = [Uint8Array.from('acid\x02\0\0\0\x01\x02', (c) => c.charCodeAt(0))]
    const file = tone(dir, 'tagged.wav', 1, 0.25)
    writeFileSync(file, withTags(new Uint8Array(readFileSync(file)), {}, { items, chunks }))
    const project = join(dir, 'tagged.gladaudio')
    const keep = ops(dir, 'keep.json', KEEP)
    const made = await cli(['audio', 'apply', file, '--ops', keep, '--out', project], dir)
    expect(made.code, made.stdout).toBe(0)
    expect(made.stdout).toContain('a project cannot hold acid')
    const read = await cli(['audio', 'read', project], dir)
    expect(read.json().detail.project.tags).toEqual(tags)
    const out = join(dir, 'tagged.flac')
    const rendered = await cli(['audio', 'render', project, '--out', out], dir)
    expect(rendered.code, rendered.stdout).toBe(0)
    expect(projectTags(new Uint8Array(readFileSync(out)))).toEqual({ tags, left: [] })
  })

  it("audio check names a refused project's fault", async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const folder = join(dir, 'p.gladaudio')
    expect(
      (
        await cli(
          ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', folder, '--folder'],
          dir,
        )
      ).code,
    ).toBe(0)
    const fine = await cli(['audio', 'check', folder], dir)
    expect(fine.code, fine.stdout).toBe(0)
    expect(fine.json().detail.checks).toContain('unused_source')
    const json = JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8'))
    json.tracks[0].gain = 2
    writeFileSync(join(folder, 'project.json'), JSON.stringify(json))
    const bad = await cli(['audio', 'check', folder], dir)
    expect(bad.code).not.toBe(0)
    expect(bad.json().message).toContain('tracks[0].gain: unknown field')
  })

  it('a project with an MP3 source and no browser is unavailable and names the source', async () => {
    const dir = tempDir()
    const samples = Float32Array.from({ length: RATE }, (_, i) => 0.2 * Math.sin(i / 5))
    const mp3 = await encodeSound([samples, samples], 32000, 'mp3', {})
    const decoded = [samples, samples]
    keepSourceMedia(decoded, { bytes: mp3, rate: 32000, channels: 2, frames: RATE })
    const doc = new AudioDoc(32000, 2, [
      AudioDoc.newTrack('A', [{ source: decoded, offset: 0, length: RATE, at: 0 }]),
    ])
    const path = join(dir, 'song.gladaudio')
    writeFileSync(path, packProject(await writeProject(doc, { bits: 16 })))
    const r = await cli(['audio', 'read', path], dir)
    expect(r.code).toBe(4)
    const file = `media/${sha256Hex(mp3).slice(0, 16)}.mp3`
    expect(r.json().message).toContain(file)
    expect(r.json().detail).toMatchObject({ needs: 'browser', sources: [file] })
  })

  it('a project of a newer minor is never written over, even with --force', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const newer = join(dir, 'newer.gladaudio')
    const folder = join(dir, 'newer-folder.gladaudio')
    for (const [out, extra] of [
      [newer, []],
      [folder, ['--folder']],
    ] as const)
      expect(
        (
          await cli(
            ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', out, ...extra],
            dir,
          )
        ).code,
      ).toBe(0)
    // the folder made newer: its project.json says minor 5
    const json = JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8'))
    json.minor = 5
    writeFileSync(join(folder, 'project.json'), JSON.stringify(json))
    // pack refuses a newer folder (it would lose what this version does not know): zipped here
    const zipped = join(dir, 'zipped.gladaudio')
    const zip = unzipSync(readFileSync(newer))
    zip['project.json'] = new TextEncoder().encode(JSON.stringify(json))
    writeFileSync(zipped, packProject(new Map(Object.entries(zip))))
    for (const target of [folder, zipped]) {
      const r = await cli(
        ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', target, '--force'],
        dir,
      )
      expect(r.code, r.stdout).not.toBe(0)
      expect(r.json().message).toContain('read-only')
    }
    const packed = await cli(['audio', 'pack', folder, zipped, '--force'], dir)
    expect(packed.json().message).toContain('read-only')
    const unpacked = await cli(['audio', 'unpack', newer, folder], dir)
    expect(unpacked.json().message).toContain('read-only')
    expect(JSON.parse(readFileSync(join(folder, 'project.json'), 'utf8')).minor).toBe(5)
    expect(existsSync(newer)).toBe(true)
  })

  it('audio unpack and pack give the same bytes back', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const project = join(dir, 'p.gladaudio')
    expect(
      (
        await cli(
          [
            'audio',
            'apply',
            voice,
            '--ops',
            ops(dir, 'o.json', [{ op: 'addLabel', text: 'A', at: 0 }]),
            '--out',
            project,
          ],
          dir,
        )
      ).code,
    ).toBe(0)
    const folder = join(dir, 'unpacked')
    const un = await cli(['audio', 'unpack', project, folder], dir)
    expect(un.code, un.stdout).toBe(0)
    const back = join(dir, 'back.gladaudio')
    const packed = await cli(['audio', 'pack', folder, back], dir)
    expect(packed.code, packed.stdout).toBe(0)
    expect(Buffer.compare(readFileSync(back), readFileSync(project))).toBe(0)
  })

  it('a project folder never writes through a link to a folder outside it', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const project = join(dir, 'p.gladaudio')
    const make = ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', project]
    expect((await cli(make, dir)).code).toBe(0)
    const folder = join(dir, 'unpacked')
    mkdirSync(join(folder))
    writeFileSync(join(folder, 'mimetype'), 'application/vnd.gladoffice.audio+zip')
    // a project of this version (one without project.json cannot be checked, and is refused)
    writeFileSync(join(folder, 'project.json'), unzipSync(readFileSync(project))['project.json']!)
    const outside = join(dir, 'outside')
    mkdirSync(outside)
    // a junction on Windows, which needs no administrator
    symlinkSync(outside, join(folder, 'media'), 'junction')
    const r = await cli(['audio', 'unpack', project, folder], dir)
    expect(r.code, r.stdout).not.toBe(0)
    expect(r.json().message).toContain('link')
    expect(readdirSync(outside)).toEqual([])
  })

  it('a project folder never reads, writes or removes a file it does not own; pack leaves it out', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const folder = join(dir, 'talk.gladaudio')
    const make = ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', folder]
    expect((await cli([...make, '--folder'], dir)).code).toBe(0)
    writeFileSync(join(folder, 'notes.txt'), 'mine')
    writeFileSync(join(folder, '1'), 'a numeric name')
    const read = await cli(['audio', 'read', folder], dir)
    expect(read.code, read.stdout).toBe(0)
    // edited in place: the note, edited meanwhile, stays as its owner left it
    writeFileSync(join(folder, 'notes.txt'), 'edited')
    const applied = await cli(['audio', 'apply', folder, '--ops', ops(dir, 'o.json', KEEP)], dir)
    expect(applied.code, applied.stdout).toBe(0)
    expect(readFileSync(join(folder, 'notes.txt'), 'utf8')).toBe('edited')
    expect(existsSync(join(folder, '1'))).toBe(true)
    const zipped = join(dir, 'talk-zip.gladaudio')
    const packed = await cli(['audio', 'pack', folder, zipped], dir)
    expect(packed.code, packed.stdout).toBe(0)
    expect(Object.keys(unzipSync(readFileSync(zipped)))).not.toContain('notes.txt')
    expect((await cli(['audio', 'read', zipped], dir)).code).toBe(0)
  })

  it('a project too long to mix in memory is still edited, and render and check say so', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const long = join(dir, 'long.gladaudio')
    const make = ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', long]
    expect((await cli(make, dir)).code).toBe(0)
    const zip = unzipSync(readFileSync(long))
    const json = JSON.parse(new TextDecoder().decode(zip['project.json']))
    json.tracks[0].clips.push({ id: 'far', at: 86_400 * RATE - 20, length: 10 })
    zip['project.json'] = new TextEncoder().encode(JSON.stringify(json))
    writeFileSync(long, packProject(new Map(Object.entries(zip))))
    const out = join(dir, 'mix.wav')
    for (const argv of [
      ['audio', 'render', long, '--out', out],
      ['audio', 'check', long],
    ]) {
      const r = await cli(argv, dir)
      expect(r.code, r.stdout).not.toBe(0)
      expect(r.json()).toMatchObject({
        code: 'resource_limit',
        message: 'This project is too long to mix in memory',
      })
    }
    expect(existsSync(out)).toBe(false)
    // it is still edited: apply writes it back, its mix checks skipped
    const edited = await cli(['audio', 'apply', long, '--ops', ops(dir, 'o.json', KEEP)], dir)
    expect(edited.code, edited.stdout).toBe(0)
    expect(edited.json().detail.check.skipped).toBe('This project is too long to mix in memory')
  })

  it('audio unpack and pack refuse a project of a newer minor: what this version does not know would be lost', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const newer = join(dir, 'newer.gladaudio')
    const make = ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', newer]
    expect((await cli(make, dir)).code).toBe(0)
    const zip = unzipSync(readFileSync(newer))
    const json = JSON.parse(new TextDecoder().decode(zip['project.json']))
    json.minor = 9
    json.automation = 'automation.json'
    zip['project.json'] = new TextEncoder().encode(JSON.stringify(json))
    zip['automation.json'] = new TextEncoder().encode('{"lanes":[]}')
    writeFileSync(newer, packProject(new Map(Object.entries(zip))))
    const folder = join(dir, 'unpacked.gladaudio')
    const unpacked = await cli(['audio', 'unpack', newer, folder], dir)
    expect(unpacked.code, unpacked.stdout).not.toBe(0)
    expect(unpacked.json().message).toContain('read-only')
    expect(existsSync(folder)).toBe(false)
    // a newer folder made by hand: pack refuses it as well
    mkdirSync(folder)
    for (const [name, bytes] of Object.entries(zip)) {
      mkdirSync(join(folder, name, '..'), { recursive: true })
      writeFileSync(join(folder, name), bytes)
    }
    const packed = await cli(['audio', 'pack', folder, join(dir, 'packed.gladaudio')], dir)
    expect(packed.code, packed.stdout).not.toBe(0)
    expect(packed.json().message).toContain('read-only')
    expect(existsSync(join(dir, 'packed.gladaudio'))).toBe(false)
  })

  it('a package of another kind is never written into an audio project folder', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const song = join(dir, 'Song.gladaudio')
    const make = ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', song]
    expect((await cli([...make, '--folder'], dir)).code).toBe(0)
    writeFileSync(join(song, 'notes.txt'), 'mine')
    // the audio project's folder under a document's name: its kind is what its mimetype says
    const named = join(dir, 'Song.gladdoc')
    renameSync(song, named)
    const docx = join(REPO, 'fixtures/docs/02-lists.docx')
    const r = await cli(
      ['convert', docx, '--to', 'gladdoc', '--folder', '--out', named, '--force'],
      dir,
    )
    expect(r.code, r.stdout).not.toBe(0)
    expect(r.json().message).toContain('another kind')
    expect(readFileSync(join(named, 'notes.txt'), 'utf8')).toBe('mine')
    expect(readdirSync(named).sort()).toEqual(['media', 'mimetype', 'notes.txt', 'project.json'])
  })

  // a FIFO needs a POSIX system; Windows has none to name mimetype
  it.skipIf(process.platform === 'win32')(
    'a folder whose mimetype is a FIFO is not taken for a package, and nothing waits on it',
    async () => {
      const dir = tempDir()
      for (const name of ['Pipe.gladaudio', 'Pipe.glad']) {
        const folder = join(dir, name)
        mkdirSync(folder)
        execFileSync('mkfifo', [join(folder, 'mimetype')])
        const r = await cli(['audio', 'read', folder], dir)
        expect(r.code, r.stdout).not.toBe(0)
      }
    },
    20_000,
  )

  it('a folder whose mimetype file is large is not taken for a package, nor read whole', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const folder = join(dir, 'Big.gladaudio')
    const make = ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', folder]
    expect((await cli([...make, '--folder'], dir)).code).toBe(0)
    // the right name, then 8 KiB of padding: more than a reader reads of a mimetype
    writeFileSync(
      join(folder, 'mimetype'),
      'application/vnd.gladoffice.audio+zip' + ' '.repeat(8192),
    )
    const r = await cli(['audio', 'read', folder], dir)
    expect(r.code, r.stdout).not.toBe(0)
  })

  it('audio render never writes over a project of a newer minor, whatever its format', async () => {
    const dir = tempDir()
    const voice = tone(dir, 'voice.wav', 1, 0.25)
    const newer = join(dir, 'newer.gladaudio')
    const make = ['audio', 'apply', voice, '--ops', ops(dir, 'o.json', KEEP), '--out', newer]
    expect((await cli(make, dir)).code).toBe(0)
    const zip = unzipSync(readFileSync(newer))
    const json = JSON.parse(new TextDecoder().decode(zip['project.json']))
    json.minor = 5
    zip['project.json'] = new TextEncoder().encode(JSON.stringify(json))
    writeFileSync(newer, packProject(new Map(Object.entries(zip))))
    const before = readFileSync(newer)
    const r = await cli(
      ['audio', 'render', voice, '--format', 'wav', '--out', newer, '--force'],
      dir,
    )
    expect(r.code, r.stdout).not.toBe(0)
    // a sound file is never written over a project, newer or not (sound-output.ts, review r15)
    expect(r.json().message).toContain('only a project is written over it')
    expect(Buffer.compare(readFileSync(newer), before)).toBe(0)
  })
})
