// SPDX-License-Identifier: Apache-2.0
// A .gladaudio's meta in the CLI (docs/format/gladaudio.md, Interop): read shows it, the
// setDocumentInfo op sets it with the common metadata's checks, and a sound file gets it as tags.
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { readWav, writeWav } from '@gladoffice/audio-core/wav'
import { encodeFlacFile } from '@gladoffice/audio-core/flac'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

function tone(dir: string): string {
  const path = join(dir, 'voice.wav')
  const left = Float32Array.from({ length: 8000 }, (_, i) => 0.25 * Math.sin(i / 3))
  writeFileSync(path, writeWav([left], 8000))
  return path
}

function ops(dir: string, list: unknown[]): string {
  const path = join(dir, `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(path, JSON.stringify(list))
  return path
}

const projectJson = (path: string) =>
  JSON.parse(new TextDecoder().decode(unzipSync(readFileSync(path))['project.json']!))

const META = {
  op: 'setDocumentInfo',
  title: 'Session',
  description: 'Take 2',
  keywords: ['talk'],
  authors: [
    { name: 'Ana', role: 'artist' },
    { name: 'Cy', role: 'composer' },
  ],
  license: 'CC-BY-4.0',
  language: ['de'],
  album: 'Talks',
  date: '2026-12-03',
}

/** a project made from a sound file, with META set */
async function project(dir: string): Promise<string> {
  const path = join(dir, 'session.gladaudio')
  const made = await cli(
    ['audio', 'apply', tone(dir), '--ops', ops(dir, [META]), '--out', path],
    dir,
  )
  expect(made.code, made.stdout).toBe(0)
  return path
}

describe('audio meta in the CLI', () => {
  it("audio read gives the project's meta", async () => {
    const dir = tempDir()
    const path = await project(dir)
    const { op: _, ...meta } = META
    expect(projectJson(path)).toMatchObject({ meta })
    expect(projectJson(path).minor).toBeUndefined()
    const read = (await cli(['audio', 'read', path], dir)).json().detail
    expect(read.meta).toEqual(meta)
  })

  it("setDocumentInfo sets a project's meta and keeps the fields it does not name", async () => {
    const dir = tempDir()
    const path = await project(dir)
    const r = await cli(
      [
        'audio',
        'apply',
        path,
        '--ops',
        ops(dir, [{ op: 'setDocumentInfo', title: 'Final', keywords: [], date: '' }]),
      ],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const { meta } = projectJson(path)
    expect(meta.title).toBe('Final')
    expect(meta.keywords).toBeUndefined()
    expect(meta.date).toBeUndefined()
    expect(meta.authors).toEqual(META.authors)
    expect(meta.album).toBe('Talks')
  })

  it("setDocumentInfo refuses a malformed field and Office's fields in audio", async () => {
    const dir = tempDir()
    const path = await project(dir)
    const before = readFileSync(path)
    for (const [op, words] of [
      [{ op: 'setDocumentInfo', license: 'not a license!' }, 'license'],
      [{ op: 'setDocumentInfo', company: 'Acme' }, 'unknown field "company"'],
      [{ op: 'setDocumentInfo', artist: 'Ana' }, 'unknown field "artist"'],
      [{ op: 'setDocumentInfo', album: 'x'.repeat(1001) }, 'album'],
      [{ op: 'setDocumentInfo', date: 2026 }, 'date'],
    ] as const) {
      const r = await cli(['audio', 'apply', path, '--ops', ops(dir, [op])], dir)
      expect(r.code).not.toBe(0)
      expect(r.stdout.replaceAll('\\"', '"')).toContain(words)
    }
    expect(Buffer.compare(readFileSync(path), before)).toBe(0)
    // the guide lists the op with album and date
    const guide = await cli(['guide', 'audio', 'setDocumentInfo'], dir)
    expect(guide.stdout).toContain('album')
  })

  it('setDocumentInfo on a sound file tags the file apply writes', async () => {
    const dir = tempDir()
    const out = join(dir, 'tagged.wav')
    const r = await cli(
      [
        'audio',
        'apply',
        tone(dir),
        '--ops',
        ops(dir, [{ op: 'setDocumentInfo', title: 'Session', authors: [{ name: 'Ana' }] }]),
        '--out',
        out,
      ],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const text = readFileSync(out).toString('latin1')
    expect(text).toContain('INAM')
    expect(text).toContain('Session')
    expect(text).toContain('IART')
  })

  it('a sound file opens with its own tags, so a second Info edit keeps the first', async () => {
    const dir = tempDir()
    const path = tone(dir)
    for (const op of [
      { op: 'setDocumentInfo', title: 'Session', authors: [{ name: 'Ana' }] },
      { op: 'setDocumentInfo', album: 'Talks' },
    ]) {
      const r = await cli(['audio', 'apply', path, '--ops', ops(dir, [op])], dir)
      expect(r.code, r.stdout).toBe(0)
    }
    const read = (await cli(['audio', 'read', path], dir)).json().detail
    expect(read.meta).toEqual({
      title: 'Session',
      authors: [{ name: 'Ana', role: 'artist' }],
      album: 'Talks',
    })
  })

  it('a sound file whose tags cannot be read refuses an Info edit and stays as it was', async () => {
    const dir = tempDir()
    const path = tone(dir)
    // a LIST INFO whose last item lacks its size (review r5)
    const wav = readFileSync(path)
    const damaged = Buffer.concat([wav, Buffer.from('LIST\x08\x00\x00\x00INFOISFT', 'latin1')])
    damaged.writeUInt32LE(damaged.length - 8, 4)
    writeFileSync(path, damaged)
    const read = (await cli(['audio', 'read', path], dir)).json()
    expect(read.detail.infoLocked).toMatch(/LIST INFO/)
    expect(read.summary).toContain('setDocumentInfo is refused')
    const r = await cli(
      ['audio', 'apply', path, '--ops', ops(dir, [{ op: 'setDocumentInfo', title: 'T' }])],
      dir,
    )
    expect(r.code).not.toBe(0)
    expect(r.stdout).toContain('could not be read with certainty')
    expect(Buffer.compare(readFileSync(path), damaged)).toBe(0)
  })

  it("an Info-only apply rewrites a FLAC's tags in place and keeps its audio frames", async () => {
    const dir = tempDir()
    const path = join(dir, 'voice.flac')
    const made = await cli(
      [
        'audio',
        'apply',
        tone(dir),
        '--ops',
        ops(dir, [{ op: 'setDocumentInfo', title: 'A' }]),
        '--out',
        path,
      ],
      dir,
    )
    expect(made.code, made.stdout).toBe(0)
    const before = readFileSync(path)
    const r = await cli(
      ['audio', 'apply', path, '--ops', ops(dir, [{ op: 'setDocumentInfo', album: 'Talks' }])],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const after = readFileSync(path)
    // the audio frames start where they did, the very bytes (the export's PADDING gave room)
    const audio = (b: Buffer) => {
      let at = 4
      for (let last = 0; !last; at += 4 + b.readUIntBE(at + 1, 3)) last = b[at]! & 0x80
      return at
    }
    expect(audio(after)).toBe(audio(before))
    expect(Buffer.compare(after.subarray(audio(after)), before.subarray(audio(before)))).toBe(0)
    expect(before.length - audio(before)).toBeGreaterThan(1000)
    expect((await cli(['audio', 'read', path], dir)).json().detail.meta).toEqual({
      title: 'A',
      album: 'Talks',
    })
  })

  it('an Info-only apply rewrites the tags and keeps every sample of a float WAV', async () => {
    const dir = tempDir()
    const path = join(dir, 'float.wav')
    const head = new Uint8Array(44)
    const v = new DataView(head.buffer)
    const samples = Float32Array.of(0.5, 1.25, -1.5, 0)
    head.set(new TextEncoder().encode('RIFF'))
    v.setUint32(4, 36 + samples.byteLength, true)
    head.set(new TextEncoder().encode('WAVEfmt '), 8)
    v.setUint32(16, 16, true)
    v.setUint16(20, 3, true)
    v.setUint16(22, 1, true)
    v.setUint32(24, 8000, true)
    v.setUint32(28, 32000, true)
    v.setUint16(32, 4, true)
    v.setUint16(34, 32, true)
    head.set(new TextEncoder().encode('data'), 36)
    v.setUint32(40, samples.byteLength, true)
    const wav = Buffer.concat([head, new Uint8Array(samples.buffer)])
    writeFileSync(path, wav)
    const r = await cli(
      ['audio', 'apply', path, '--ops', ops(dir, [{ op: 'setDocumentInfo', title: 'Float' }])],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const out = readFileSync(path)
    // the sound's bytes are the very bytes they were; only the tags follow them
    expect(Buffer.compare(out.subarray(8, wav.length), wav.subarray(8))).toBe(0)
    expect(out.toString('latin1')).toContain('INAM')
    expect((await cli(['audio', 'read', path], dir)).json().detail.meta).toEqual({ title: 'Float' })
    // review r7: the choice follows the resulting sound, not the ops' names: a selection
    // changes no sound, so the file is still retagged in place, never encoded
    const tagged = readFileSync(path)
    const both = await cli(
      [
        'audio',
        'apply',
        path,
        '--ops',
        ops(dir, [
          { op: 'select', from: 0, to: 0.0002 },
          { op: 'setDocumentInfo', title: 'Again' },
        ]),
      ],
      dir,
    )
    expect(both.code, both.stdout).toBe(0)
    const again = readFileSync(path)
    expect(Buffer.compare(again.subarray(8, wav.length), wav.subarray(8))).toBe(0)
    expect(again.length).toBe(tagged.length)
    expect(again.toString('latin1')).toContain('Again')
    // review r9: a sound op, a no-op or a neutral one (pan 0) too, encodes; the encode is
    // faithful, a float WAV in float, so the 1.25 sample is never clipped
    const noop = await cli(
      [
        'audio',
        'apply',
        path,
        '--ops',
        ops(dir, [
          { op: 'setTrack', mute: false, pan: 0 },
          { op: 'addLabel', text: 'x', at: 0 },
          { op: 'removeLabel', label: 'l1' },
          { op: 'setDocumentInfo', title: 'Same' },
        ]),
      ],
      dir,
    )
    expect(noop.code, noop.stdout).toBe(0)
    const same = readFileSync(path)
    expect([...readWav(same).channels[0]!]).toEqual([...samples])
    expect(same.toString('latin1')).toContain('Same')
  })

  it('review r9: a write into the source takes every field asked, checked before writing, whatever the options and however the path is spelt', async () => {
    const dir = tempDir()
    const path = tone(dir)
    const before = readFileSync(path)
    const asked = ops(dir, [{ op: 'setDocumentInfo', title: 'T', language: ['fr'] }])
    // --bits 24 into the source: never an encode into it (review r13), nothing is written
    const bits = await cli(['audio', 'apply', path, '--ops', asked, '--bits', '24'], dir)
    expect(bits.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(path), before)).toBe(0)
    // a sound edit beside the Info: the same
    const edited = ops(dir, [
      { op: 'gain', db: -1 },
      { op: 'setDocumentInfo', title: 'T', language: ['fr'] },
    ])
    const both = await cli(['audio', 'apply', path, '--ops', edited], dir)
    expect(both.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(path), before)).toBe(0)
    // the source through a symlinked folder is the source
    const alias = join(dir, 'alias')
    symlinkSync(dir, alias, 'dir')
    const through = await cli(
      ['audio', 'apply', path, '--ops', asked, '--out', join(alias, basename(path)), '--force'],
      dir,
    )
    expect(through.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(path), before)).toBe(0)
    // into another file the language is left out, named
    const other = await cli(
      ['audio', 'apply', path, '--ops', asked, '--bits', '24', '--out', join(dir, 'o.wav')],
      dir,
    )
    expect(other.code, other.stdout).toBe(0)
    expect(other.json().warnings?.[0]?.code).toBe('info_dropped')
  })

  it('a same-format --out is another file, still an Info-only retag: no room refuses it, --bits encodes it', async () => {
    // review r8: a FLAC without padding and --out copy.flac was refused as if in place
    const dir = tempDir()
    const path = join(dir, 'plain.flac')
    const left = Float32Array.from({ length: 8000 }, (_, i) => 0.25 * Math.sin(i / 3))
    const plain = encodeFlacFile([left], 8000, 16)
    writeFileSync(path, plain)
    const titled = ops(dir, [{ op: 'setDocumentInfo', title: 'Copy' }])
    // into the source itself: no room in place, refused, the file untouched
    const own = await cli(['audio', 'apply', path, '--ops', titled], dir)
    expect(own.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(path), plain)).toBe(0)
    // the same path given as --out is the source too
    const named = await cli(
      ['audio', 'apply', path, '--ops', titled, '--out', path, '--force'],
      dir,
    )
    expect(named.code).not.toBe(0)
    // into another file of its encoding: an Info-only write is a retag, never an encode, so
    // it is refused as well (review r11); with --bits the encode is asked for and written
    const copy = join(dir, 'copy.flac')
    const retag = await cli(['audio', 'apply', path, '--ops', titled, '--out', copy], dir)
    expect(retag.code).not.toBe(0)
    const r = await cli(
      ['audio', 'apply', path, '--ops', titled, '--out', copy, '--bits', '16', '--force'],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    expect((await cli(['audio', 'read', copy], dir)).json().detail.meta).toEqual({ title: 'Copy' })
    expect(Buffer.compare(readFileSync(path), plain)).toBe(0)
  })

  it('an apply into the source writes all the Info or nothing; another file leaves out what its format cannot hold and names it', async () => {
    // review r6: a title written and the source left out was reported a success
    const dir = tempDir()
    const path = tone(dir)
    const before = readFileSync(path)
    const asked = { op: 'setDocumentInfo', title: 'T', source: 'https://example.com' }
    const r = await cli(['audio', 'apply', path, '--ops', ops(dir, [asked])], dir)
    expect(r.code).not.toBe(0)
    expect(r.stdout).toContain('source')
    expect(Buffer.compare(readFileSync(path), before)).toBe(0)
    // review r8 (product rule): another file is written, the fields its format cannot hold
    // left out and named in a warning
    const other = join(dir, 'other.wav')
    const trimmed = await cli(
      [
        'audio',
        'apply',
        path,
        '--ops',
        ops(dir, [{ op: 'setDocumentInfo', title: 'T', language: ['de'] }]),
        '--out',
        other,
      ],
      dir,
    )
    expect(trimmed.code, trimmed.stdout).toBe(0)
    expect(trimmed.json().warnings).toEqual([
      expect.objectContaining({
        code: 'info_dropped',
        message: expect.stringContaining('language'),
      }),
    ])
    expect((await cli(['audio', 'read', other], dir)).json().detail.meta).toEqual({ title: 'T' })
    // encoded into another format: a FLAC holds no keywords
    const flac = join(dir, 'other.flac')
    const converted = await cli(
      [
        'audio',
        'apply',
        path,
        '--ops',
        ops(dir, [{ op: 'setDocumentInfo', title: 'T', keywords: ['radio'] }]),
        '--out',
        flac,
      ],
      dir,
    )
    expect(converted.code, converted.stdout).toBe(0)
    expect(converted.json().warnings?.[0]?.message).toMatch(/keywords/)
    expect((await cli(['audio', 'read', flac], dir)).json().detail.meta).toEqual({ title: 'T' })
    // a project keeps everything, and its render to a WAV names the source it leaves out
    const project = join(dir, 'p.gladaudio')
    const kept = await cli(
      ['audio', 'apply', path, '--ops', ops(dir, [asked]), '--out', project],
      dir,
    )
    expect(kept.code, kept.stdout).toBe(0)
    const wav = join(dir, 'p.wav')
    const rendered = await cli(['audio', 'render', project, '--out', wav], dir)
    expect(rendered.code, rendered.stdout).toBe(0)
    expect(rendered.json().warnings?.[0]?.message).toMatch(/source/)
    expect((await cli(['audio', 'read', wav], dir)).json().detail.meta).toEqual({ title: 'T' })
  })

  it('review r10: every audio write goes through one destination: a render over its source, a file symlink, a 64-bit float WAV refused', async () => {
    const dir = tempDir()
    const path = tone(dir)
    // keywords set: a FLAC cannot hold them, so a render over the source is refused
    const tagged = await cli(
      ['audio', 'apply', path, '--ops', ops(dir, [{ op: 'setDocumentInfo', keywords: ['k'] }])],
      dir,
    )
    expect(tagged.code, tagged.stdout).toBe(0)
    const before = readFileSync(path)
    const over = await cli(
      ['audio', 'render', path, '--format', 'flac', '--out', path, '--force'],
      dir,
    )
    expect(over.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(path), before)).toBe(0)
    // --out through a file symlink writes its target; the link stays a link
    const alias = join(dir, 'alias.wav')
    symlinkSync(path, alias)
    const titled = ops(dir, [{ op: 'setDocumentInfo', title: 'Linked' }])
    const through = await cli(
      ['audio', 'apply', path, '--ops', titled, '--out', alias, '--force'],
      dir,
    )
    expect(through.code, through.stdout).toBe(0)
    expect(lstatSync(alias).isSymbolicLink()).toBe(true)
    expect((await cli(['audio', 'read', path], dir)).json().detail.meta.title).toBe('Linked')
    // a 64-bit float WAV after a neutral edit: no exact writer (the mix is 32-bit float), so
    // refused, never narrowed under its name (review r11)
    const f64 = join(dir, 'f64.wav')
    const head = Buffer.alloc(44)
    const samples = Buffer.from(Float64Array.of(0.5, 1.25, -1.5, 0).buffer)
    head.write('RIFF', 0, 'latin1')
    head.writeUInt32LE(36 + samples.length, 4)
    head.write('WAVEfmt ', 8, 'latin1')
    head.writeUInt32LE(16, 16)
    head.writeUInt16LE(3, 20)
    head.writeUInt16LE(1, 22)
    head.writeUInt32LE(8000, 24)
    head.writeUInt32LE(64000, 28)
    head.writeUInt16LE(8, 32)
    head.writeUInt16LE(64, 34)
    head.write('data', 36, 'latin1')
    head.writeUInt32LE(samples.length, 40)
    const wav64 = Buffer.concat([head, samples])
    writeFileSync(f64, wav64)
    const neutral = await cli(
      ['audio', 'apply', f64, '--ops', ops(dir, [{ op: 'setTrack', mute: false }])],
      dir,
    )
    expect(neutral.code).not.toBe(0)
    expect(neutral.json().message).toMatch(/64-bit float WAV/)
    expect(Buffer.compare(readFileSync(f64), wav64)).toBe(0)
  })

  it('review r11: an Info-only write keeps the samples of any WAV, every field filtered once; one canonical destination for every render', async () => {
    const dir = tempDir()
    // an 8-bit WAV, copied with a title and a keyword holding the list separator: the title
    // written, the keyword named, the samples byte for byte, never an encoder asked for
    const pcm8 = Buffer.alloc(48)
    pcm8.write('RIFF', 0, 'latin1')
    pcm8.writeUInt32LE(40, 4)
    pcm8.write('WAVEfmt ', 8, 'latin1')
    pcm8.writeUInt32LE(16, 16)
    pcm8.writeUInt16LE(1, 20)
    pcm8.writeUInt16LE(1, 22)
    pcm8.writeUInt32LE(8000, 24)
    pcm8.writeUInt32LE(8000, 28)
    pcm8.writeUInt16LE(1, 32)
    pcm8.writeUInt16LE(8, 34)
    pcm8.write('data', 36, 'latin1')
    pcm8.writeUInt32LE(4, 40)
    pcm8.set([128, 200, 50, 128], 44)
    const eight = join(dir, 'eight.wav')
    writeFileSync(eight, pcm8)
    const info = ops(dir, [{ op: 'setDocumentInfo', title: 'T', keywords: ['a, b'] }])
    const copy = join(dir, 'copy.wav')
    const r = await cli(['audio', 'apply', eight, '--ops', info, '--out', copy], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().warnings.map((w: { code: string }) => w.code)).toContain('info_dropped')
    const written = readFileSync(copy)
    expect(written.readUInt16LE(34)).toBe(8)
    expect([...written.subarray(44, 48)]).toEqual([128, 200, 50, 128])
    expect((await cli(['audio', 'read', copy], dir)).json().detail.meta).toEqual({ title: 'T' })
    // a symlink to nothing is refused, never replaced by a file
    const dangling = join(dir, 'alias.wav')
    symlinkSync(join(dir, 'gone.wav'), dangling)
    const titled = ops(dir, [{ op: 'setDocumentInfo', title: 'X' }])
    const nowhere = await cli(
      ['audio', 'apply', eight, '--ops', titled, '--out', dangling, '--force'],
      dir,
    )
    expect(nowhere.code).not.toBe(0)
    expect(lstatSync(dangling).isSymbolicLink()).toBe(true)
    // a label part whose name is the project itself: refused before any part is written
    const session = await project(dir)
    const labelled = await cli(
      [
        'audio',
        'apply',
        session,
        '--ops',
        ops(dir, [
          { op: 'setDocumentInfo', keywords: ['a, b'] },
          { op: 'addLabel', at: 0, to: 0.5, text: 'Intro' },
        ]),
      ],
      dir,
    )
    expect(labelled.code, labelled.stdout).toBe(0)
    const before = readFileSync(session)
    const part = join(dir, 'mix 01 Intro.wav')
    symlinkSync(session, part)
    const parts = await cli(
      ['audio', 'render', session, '--labels', '--out', join(dir, 'mix.wav'), '--force'],
      dir,
    )
    expect(parts.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(session), before)).toBe(0)
    // a render over its own project: refused
    const over = await cli(
      ['audio', 'render', session, '--format', 'wav', '--out', session, '--force'],
      dir,
    )
    expect(over.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(session), before)).toBe(0)
  })

  it('review r12: the source is known by file identity: a hard link, a folder project inside, a project through its symlink', async () => {
    const dir = tempDir()
    // a hard link to the source is the source, whatever its name says
    const path = tone(dir)
    await cli(
      ['audio', 'apply', path, '--ops', ops(dir, [{ op: 'setDocumentInfo', keywords: ['k'] }])],
      dir,
    )
    // linked after the apply, whose atomic rename gave the source a new inode
    const hard = join(dir, 'hard.wav')
    linkSync(path, hard)
    const before = readFileSync(path)
    const linked = await cli(
      ['audio', 'render', path, '--format', 'flac', '--out', hard, '--force'],
      dir,
    )
    expect(linked.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(path), before)).toBe(0)
    // a folder-form project: a render to a file inside it is a render over the project
    const folder = join(dir, 'folder.gladaudio')
    const made = await cli(
      ['audio', 'apply', tone(dir), '--ops', ops(dir, [META]), '--out', folder, '--folder'],
      dir,
    )
    expect(made.code, made.stdout).toBe(0)
    const manifest = readFileSync(join(folder, 'project.json'))
    const inside = await cli(
      [
        'audio',
        'render',
        folder,
        '--format',
        'wav',
        '--out',
        join(folder, 'project.json'),
        '--force',
      ],
      dir,
    )
    expect(inside.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(join(folder, 'project.json')), manifest)).toBe(0)
    // a ZIP project applied through a symlink: the target is written, the link stays
    const zip = await project(dir)
    const alias = join(dir, 'alias.gladaudio')
    symlinkSync(zip, alias)
    const titled = ops(dir, [{ op: 'setDocumentInfo', title: 'Through' }])
    const through = await cli(['audio', 'apply', alias, '--ops', titled], dir)
    expect(through.code, through.stdout).toBe(0)
    expect(lstatSync(alias).isSymbolicLink()).toBe(true)
    expect(projectJson(zip).meta.title).toBe('Through')
  })

  it('review r13: a write into the source is of its own kind only: a project save or the sound in its own encoding', async () => {
    const dir = tempDir()
    const titled = ops(dir, [{ op: 'setDocumentInfo', title: 'Kind' }])
    // a ZIP project named .wav, reached through a .gladaudio link: never a mix over it
    const zip = await project(dir)
    const take = join(dir, 'take.wav')
    writeFileSync(take, readFileSync(zip))
    const link = join(dir, 'take.gladaudio')
    symlinkSync(take, link)
    const before = readFileSync(take)
    const mixed = await cli(
      ['audio', 'apply', link, '--ops', titled, '--out', link, '--force', '--bits', '24'],
      dir,
    )
    expect(mixed.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(take), before)).toBe(0)
    // a member of a folder project: never written over, --bits or not
    const folder = join(dir, 'folder.gladaudio')
    const made = await cli(
      ['audio', 'apply', tone(dir), '--ops', ops(dir, [META]), '--out', folder, '--folder'],
      dir,
    )
    expect(made.code, made.stdout).toBe(0)
    const member = join(folder, 'media', readdirSync(join(folder, 'media'))[0]!)
    const held = readFileSync(member)
    for (const more of [['--bits', '24'], []]) {
      const r = await cli(
        ['audio', 'apply', folder, '--ops', titled, '--out', member, '--force', ...more],
        dir,
      )
      expect(r.code).not.toBe(0)
      expect(Buffer.compare(readFileSync(member), held)).toBe(0)
    }
    // a sound file: --bits into itself, or another format under a hard link's name, refused
    const path = tone(dir)
    const sound = readFileSync(path)
    const bits = await cli(['audio', 'apply', path, '--ops', titled, '--bits', '24'], dir)
    expect(bits.code).not.toBe(0)
    const flac = join(dir, 'same.flac')
    linkSync(path, flac)
    const other = await cli(
      ['audio', 'apply', path, '--ops', titled, '--out', flac, '--force'],
      dir,
    )
    expect(other.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(path), sound)).toBe(0)
    // the sound edited in its own encoding, and an Info-only retag, are written in place
    const gain = await cli(
      ['audio', 'apply', path, '--ops', ops(dir, [{ op: 'gain', db: -1 }])],
      dir,
    )
    expect(gain.code, gain.stdout).toBe(0)
    expect(readFileSync(path).readUInt16LE(34)).toBe(16)
    const retag = await cli(['audio', 'apply', path, '--ops', titled], dir)
    expect(retag.code, retag.stdout).toBe(0)
  })

  it('review r13: an output outside the allowed roots is refused before anything there is looked at', async () => {
    const dir = tempDir()
    const root = join(dir, 'root')
    const outside = join(dir, 'outside')
    mkdirSync(root)
    mkdirSync(outside)
    const path = tone(root)
    symlinkSync(join(outside, 'gone.wav'), join(outside, 'dangling.wav'))
    const titled = ops(root, [{ op: 'setDocumentInfo', title: 'X' }])
    const rooted = { ...env, GLADOFFICE_ALLOWED_ROOTS: root }
    const codes = []
    for (const name of ['dangling.wav', 'missing.wav']) {
      const r = await run(
        ['audio', 'apply', path, '--ops', titled, '--out', join(outside, name), '--json'],
        { cwd: root, env: rooted },
      )
      expect(r.code).not.toBe(0)
      codes.push(r.json().code)
    }
    expect(codes).toEqual(['outside_allowed_roots', 'outside_allowed_roots'])
    // review r14: a link outside the roots into them is outside too: its last name is not
    // followed by the first check
    const inward = join(outside, 'in.wav')
    symlinkSync(path, inward)
    const before = readFileSync(path)
    const r = await run(
      ['audio', 'apply', path, '--ops', titled, '--out', inward, '--force', '--json'],
      { cwd: root, env: rooted },
    )
    expect(r.json().code).toBe('outside_allowed_roots')
    expect(Buffer.compare(readFileSync(path), before)).toBe(0)
  })

  it('review r14: an existing destination must be of the kind written: never a sound over a project, through any name or link', async () => {
    const dir = tempDir()
    const titled = ops(dir, [{ op: 'setDocumentInfo', title: 'Kind' }])
    const path = tone(dir)
    // a folder project named .wav: an Info-only apply of a WAV over it is refused, its media kept
    const archive = join(dir, 'archive')
    mkdirSync(archive)
    const take = join(archive, 'take.wav')
    const made = await cli(
      ['audio', 'apply', tone(archive), '--ops', ops(dir, [META]), '--out', take, '--folder'],
      dir,
    )
    expect(made.code, made.stdout).toBe(0)
    const media = readdirSync(join(take, 'media'))
    expect(media.length).toBeGreaterThan(0)
    const over = await cli(['audio', 'apply', path, '--ops', titled, '--out', take, '--force'], dir)
    expect(over.code).not.toBe(0)
    expect(readdirSync(join(take, 'media'))).toEqual(media)
    const toFolder = join(dir, 'folder-link.wav')
    symlinkSync(take, toFolder)
    const linked = await cli(
      ['audio', 'apply', path, '--ops', titled, '--out', toFolder, '--force'],
      dir,
    )
    expect(linked.code).not.toBe(0)
    expect(readdirSync(join(take, 'media'))).toEqual(media)
    // a render through a .wav link to a ZIP project: refused, the project as it was
    const zip = await project(dir)
    const zipBytes = readFileSync(zip)
    const mix = join(dir, 'mix.wav')
    symlinkSync(zip, mix)
    const render = await cli(['audio', 'render', path, '--out', mix, '--force'], dir)
    expect(render.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(zip), zipBytes)).toBe(0)
    // any other file is replaced with --force, whatever it holds (review r15): only a project
    // is protected
    const other = join(dir, 'take.flac')
    writeFileSync(other, encodeFlacFile([new Float32Array(800)], 8000, 16))
    const asWav = join(dir, 'take-link.wav')
    symlinkSync(other, asWav)
    const wav = await cli(['audio', 'render', path, '--out', asWav, '--force'], dir)
    expect(wav.code, wav.stdout).toBe(0)
    expect(readFileSync(other).subarray(0, 4).toString('latin1')).toBe('RIFF')
    // a project's in-place apply with --bits: refused, the project as it was
    const bits = await cli(['audio', 'apply', zip, '--ops', titled, '--bits', '24'], dir)
    expect(bits.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(zip), zipBytes)).toBe(0)
  })

  it('review r15: a folder where a file is written, or a file where a folder is, is refused before anything is written', async () => {
    const dir = tempDir()
    const path = tone(dir)
    // a render into an empty folder: refused at once
    const empty = join(dir, 'empty.wav')
    mkdirSync(empty)
    const r = await cli(['audio', 'render', path, '--out', empty, '--force'], dir)
    expect(r.code).not.toBe(0)
    expect(r.json().message).toMatch(/folder/)
    // --folder over a file: refused at once
    const plain = join(dir, 'plain.gladaudio')
    writeFileSync(plain, '')
    const titled = ops(dir, [{ op: 'setDocumentInfo', title: 'F' }])
    const f = await cli(
      ['audio', 'apply', path, '--ops', titled, '--out', plain, '--folder', '--force'],
      dir,
    )
    expect(f.code).not.toBe(0)
    expect(f.json().message).toMatch(/file/)
    // render --labels: the second part's place is a folder, so not even the first is written
    const labelled = await cli(
      [
        'audio',
        'apply',
        path,
        '--ops',
        ops(dir, [
          { op: 'addLabel', at: 0, to: 0.2, text: 'One' },
          { op: 'addLabel', at: 0.4, to: 0.6, text: 'Two' },
        ]),
      ],
      dir,
    )
    expect(labelled.code, labelled.stdout).toBe(0)
    mkdirSync(join(dir, 'mix 02 Two.wav'))
    const parts = await cli(
      ['audio', 'render', path, '--labels', '--out', join(dir, 'mix.wav'), '--force'],
      dir,
    )
    expect(parts.code).not.toBe(0)
    expect(existsSync(join(dir, 'mix 01 One.wav'))).toBe(false)
  })

  it('review r16: a project folder is written only over a project or an empty folder, and nothing inside a project folder is written', async () => {
    const dir = tempDir()
    const path = tone(dir)
    const titled = ops(dir, [{ op: 'setDocumentInfo', title: 'P' }])
    // an ordinary folder holding files a project would name: refused, --force or not
    const session = join(dir, 'Session')
    mkdirSync(join(session, 'media'), { recursive: true })
    writeFileSync(join(session, 'project.json'), '{"mine":true}')
    writeFileSync(join(session, 'media', '0123456789abcdef.wav'), 'kept')
    const over = await cli(
      ['audio', 'apply', path, '--ops', titled, '--out', session, '--folder', '--force'],
      dir,
    )
    expect(over.code).not.toBe(0)
    expect(readFileSync(join(session, 'project.json'), 'utf8')).toBe('{"mine":true}')
    expect(readFileSync(join(session, 'media', '0123456789abcdef.wav'), 'utf8')).toBe('kept')
    // a project saved through a link to its own manifest: refused, the folder opens as before
    const folder = join(dir, 'Own.gladaudio')
    const made = await cli(
      ['audio', 'apply', tone(dir), '--ops', ops(dir, [META]), '--out', folder, '--folder'],
      dir,
    )
    expect(made.code, made.stdout).toBe(0)
    const manifest = readFileSync(join(folder, 'project.json'))
    const backup = join(dir, 'backup.gladaudio')
    symlinkSync(join(folder, 'project.json'), backup)
    const into = await cli(
      ['audio', 'apply', folder, '--ops', titled, '--out', backup, '--force'],
      dir,
    )
    expect(into.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(join(folder, 'project.json')), manifest)).toBe(0)
    // inside another project's folder: refused too
    const inside = await cli(
      ['audio', 'render', path, '--out', join(folder, 'media', 'new.wav')],
      dir,
    )
    expect(inside.code).not.toBe(0)
    expect(existsSync(join(folder, 'media', 'new.wav'))).toBe(false)
  })

  it('review r14: an Info-only FLAC apply checks its frames only when its tags are rewritten', async () => {
    const dir = tempDir()
    // a FLAC with room for its tags, as every render writes one
    const path = join(dir, 'take.flac')
    expect((await cli(['audio', 'render', tone(dir), '--out', path], dir)).code).toBe(0)
    const titled = ops(dir, [{ op: 'setDocumentInfo', title: 'Same' }])
    expect((await cli(['audio', 'apply', path, '--ops', titled], dir)).code).toBe(0)
    // a damaged last frame (its CRC no longer matches): the same title asked again keeps the
    // file as it was without decoding a frame; a new title rewrites it, so it is checked
    const damaged = readFileSync(path)
    damaged[damaged.length - 1] = damaged[damaged.length - 1]! ^ 0xff
    writeFileSync(path, damaged)
    const same = await cli(['audio', 'apply', path, '--ops', titled], dir)
    expect(same.code, same.stdout).toBe(0)
    expect(Buffer.compare(readFileSync(path), damaged)).toBe(0)
    const other = ops(dir, [{ op: 'setDocumentInfo', title: 'Other' }])
    const changed = await cli(['audio', 'apply', path, '--ops', other], dir)
    expect(changed.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(path), damaged)).toBe(0)
  })

  it('review r13: an Info-only apply to a WAV never decodes its sound: a coding no reader here knows', async () => {
    const dir = tempDir()
    const fmt = Buffer.alloc(16)
    fmt.writeUInt16LE(0x1234, 0)
    fmt.writeUInt16LE(1, 2)
    fmt.writeUInt32LE(8000, 4)
    fmt.writeUInt32LE(8000, 8)
    fmt.writeUInt16LE(1, 12)
    fmt.writeUInt16LE(8, 14)
    const data = Buffer.from(Array.from({ length: 64 }, (_, i) => (i * 37) & 0xff))
    const chunk = (id: string, body: Buffer) => {
      const head = Buffer.alloc(8)
      head.write(id, 0, 'latin1')
      head.writeUInt32LE(body.length, 4)
      return Buffer.concat([head, body])
    }
    const body = Buffer.concat([
      Buffer.from('WAVE', 'latin1'),
      chunk('fmt ', fmt),
      chunk('data', data),
    ])
    const head = Buffer.alloc(8)
    head.write('RIFF', 0, 'latin1')
    head.writeUInt32LE(body.length, 4)
    const path = join(dir, 'odd.wav')
    writeFileSync(path, Buffer.concat([head, body]))
    // no browser to fall back on: the Info is written by chunks, the sound never read
    const r = await run(
      [
        'audio',
        'apply',
        path,
        '--ops',
        ops(dir, [{ op: 'setDocumentInfo', title: 'Odd' }]),
        '--json',
      ],
      { cwd: dir, env: { ...env, CHROME_PATH: join(dir, 'no-browser') } },
    )
    expect(r.code, r.stdout).toBe(0)
    const written = readFileSync(path)
    expect(written.includes(chunk('data', data))).toBe(true)
    expect(written.includes(Buffer.from('Odd', 'latin1'))).toBe(true)
  })
})
