// SPDX-License-Identifier: Apache-2.0
// A .gladaudio's meta in the CLI (docs/format/gladaudio.md, Interop): read shows it, the
// setDocumentInfo op sets it with the common metadata's checks, and a sound file gets it as tags.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { writeWav } from '@gladoffice/audio-core/wav'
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
  })
})
