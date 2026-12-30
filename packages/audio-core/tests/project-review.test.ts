// SPDX-License-Identifier: Apache-2.0
// The .gladaudio format decisions of the 2026-12-02 review (docs/format/gladaudio.md): the
// version read first, one limits table for the reader and the writer, extensions on labels and
// sources, the bytes a project keeps, and its sounds as views into the file.
import { describe, expect, it } from 'vitest'
import {
  AUDIO_MEDIA_PATH,
  AUDIO_SOURCE_PATH,
  GLADAUDIO_VERSION,
} from '@gladoffice/platform/audio-package'
import { AudioDoc, READ_ONLY, silentClips } from '../src/model'
import { applyAudioOps, applyAudioOpsSync } from '../src/ops'
import { decodeProject, projectBytes, readProject, writeProject } from '../src/project'
import { encodeFlacFile } from '../src/flac'
import {
  GLADAUDIO_MINOR,
  GLADAUDIO_SCHEMA,
  MEDIA_FILE,
  NEWER_MEDIA_FILE,
} from '../src/project-fields'
import { mediaExtOf } from '../src/project-media'
import { keepSourceMedia, sourceMediaOf } from '../src/source-media'
import { keepableSource } from '../src/source-keep'
import { readWav, writeWav } from '../src/wav'
import { sine } from './helpers'
import { RATE, editJson, jsonOf, mediaName, twoTracks } from './project-helpers'

const INFO = { bits: 16 as const }

/** a mono document of one clip playing `bytes`' decoded channels, noted with `bytes` */
function playing(bytes: Uint8Array, frames: number, name = 'take.wav'): AudioDoc {
  const channels = [sine(330, frames / RATE, RATE, 0.2)]
  keepSourceMedia(channels, { bytes, rate: RATE, channels: 1, frames, name })
  return new AudioDoc(RATE, 1, [
    AudioDoc.newTrack('A', [{ source: channels, offset: 0, length: frames, at: 0 }]),
  ])
}

/** the media entries a save writes */
const mediaOf = async (doc: AudioDoc) =>
  [...(await writeProject(doc, INFO)).keys()].filter((n) => n.startsWith('media/'))

/** a µ-law WAV of `frames` bytes: a WAV audio-core's reader does not decode */
function mulawWav(frames: number): Uint8Array {
  const out = new Uint8Array(44 + frames).fill(0xff, 44)
  const view = new DataView(out.buffer)
  const text = (at: number, s: string) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)))
  text(0, 'RIFF')
  view.setUint32(4, out.length - 8, true)
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 7, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true)
  text(36, 'data')
  view.setUint32(40, frames, true)
  return out
}

describe('.gladaudio review decisions', () => {
  it('a newer minor is read version first: unknown entries, extensions, source shapes and bits are tolerated, and its unplayable sources are silent with a warning', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const future = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    const futureName = mediaName(future, 'xyz')
    const newer = editJson(entries, (j) => {
      j.minor = 2
      j.bits = 32
      const sources = j.sources as Record<string, unknown>[]
      sources.push({ href: 'https://example.com/a.wav', rate: RATE, channels: 1, frames: 10 })
      sources.push({ file: futureName, rate: RATE, channels: 1, frames: 10 })
      const clips = (j.tracks as { clips: Record<string, unknown>[] }[])[1]!.clips
      clips.push({ id: 'n1', at: 3 * RATE, length: 10, src: 'link:a', in: 0 })
      clips.push({ id: 'n2', at: 4 * RATE, length: 10, src: futureName, in: 0 })
    })
    newer.set('notes/today.txt', new Uint8Array([104, 105]))
    newer.set(futureName, future)
    const pkg = await readProject(newer)
    expect(pkg.newer).toBe(true)
    expect(pkg.project.bits).toBeUndefined()
    expect(pkg.warnings.map((w) => [w.code, w.file])).toEqual(
      expect.arrayContaining([
        ['unknown_entry', 'notes/today.txt'],
        ['unplayable_source', 'link:a'],
        ['unplayable_source', futureName],
      ]),
    )
    const { doc, warnings } = await decodeProject(pkg)
    const placeholders = doc.tracks[1]!.clips.filter((c) => c.id === 'n1' || c.id === 'n2')
    expect(placeholders.map((c) => [c.id, c.at, c.length])).toEqual([
      ['n1', 3 * RATE, 10],
      ['n2', 4 * RATE, 10],
    ])
    expect(placeholders.every((c) => c.source[0]!.every((v) => v === 0))).toBe(true)
    expect(warnings.some((w) => w.code === 'unplayable_source')).toBe(true)
  })

  it('at this minor an unknown entry, a source without a file and bits outside 16 and 24 are still refused', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    await expect(readProject(editJson(entries, (j) => (j.bits = 32)))).rejects.toThrow(
      'bits: not 16 or 24',
    )
    await expect(
      readProject(
        editJson(entries, (j) =>
          (j.sources as unknown[]).push({ href: 'x', rate: RATE, channels: 1, frames: 1 }),
        ),
      ),
    ).rejects.toThrow('href: unknown field')
    await expect(readProject(new Map(entries).set('notes.txt', new Uint8Array(1)))).rejects.toThrow(
      'notes.txt: not an entry of an audio project',
    )
  })

  it('a clip or label past 24 hours at the project rate is refused before anything is decoded', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const day = 86_400 * RATE
    await expect(
      readProject(
        editJson(entries, (j) => {
          const clip = (j.tracks as { clips: Record<string, number>[] }[])[0]!.clips[0]!
          clip.at = day
        }),
      ),
    ).rejects.toThrow(/clips\[0\]\.at: .* is outside 0 to/)
    await expect(
      readProject(
        editJson(entries, (j) => {
          ;(j.tracks as { clips: unknown[] }[])[0]!.clips.push({
            id: 'z',
            at: day - 5,
            length: 10,
          })
        }),
      ),
    ).rejects.toThrow('ends past 24 hours')
    await expect(
      readProject(
        editJson(entries, (j) => ((j.labels as Record<string, number>[])[0]!.end = day + 1)),
      ),
    ).rejects.toThrow(/labels\[0\]\.end/)
  })

  it('the decoded-size limit counts every source at the project rate and channels', async () => {
    const low = writeWav([sine(440, 0.01, 8000, 0.2)], 8000)
    const channels = readWav(low).channels
    keepSourceMedia(channels, { bytes: low, rate: 8000, channels: 1, frames: 80 })
    const doc = new AudioDoc(RATE, 8, [
      AudioDoc.newTrack('A', [{ source: channels, offset: 0, length: 10, at: 0 }]),
    ])
    // 2^28 frames of 8 kHz mono are 1 GiB as decoded, 48 GiB at 48 kHz on eight channels
    const entries = editJson(await writeProject(doc, INFO), (j) => {
      ;(j.sources as Record<string, number>[])[0]!.frames = 2 ** 28
    })
    await expect(decodeProject(await readProject(entries))).rejects.toThrow('max_decoded')
  })

  it('the writer refuses what the reader would refuse, before it writes anything', async () => {
    const long = new AudioDoc(RATE, 1, [{ ...AudioDoc.newTrack('A'), name: 'x'.repeat(201) }])
    await expect(writeProject(long, INFO)).rejects.toThrow(
      /Cannot save as \.gladaudio: tracks\[0\]\.name: longer than 200 characters/,
    )
    const late = new AudioDoc(RATE, 1, [AudioDoc.newTrack('A', silentClips(86_400 * RATE - 5, 10))])
    await expect(writeProject(late, INFO)).rejects.toThrow(/Cannot save as \.gladaudio: .*24 hours/)
    const many = new AudioDoc(
      RATE,
      1,
      Array.from({ length: 65 }, (_, i) => AudioDoc.newTrack(`T${i}`, [], `t${i + 1}`)),
    )
    await expect(writeProject(many, INFO)).rejects.toThrow('tracks: more than 64')
  })

  it('a text is counted in code points, as the JSON Schema counts it', async () => {
    const name = '🎵'.repeat(200)
    const doc = new AudioDoc(RATE, 1, [AudioDoc.newTrack(name)])
    const { doc: back } = await decodeProject(await readProject(await writeProject(doc, INFO)))
    expect(back.tracks[0]!.name).toBe(name)
  })

  it('labels and sources keep their extensions, and silent clips their ids and extensions', async () => {
    const entries = editJson(await writeProject(twoTracks(), INFO), (j) => {
      ;(j.labels as Record<string, unknown>[])[0]!.extensions = { 'x.mark': { colour: 1 } }
      ;(j.sources as Record<string, unknown>[])[0]!.extensions = { 'x.take': 7 }
      const clips = (j.tracks as { clips: Record<string, unknown>[] }[])[0]!.clips
      clips.push({ id: 'gap1', at: 3 * RATE, length: 70_000, extensions: { 'x.room': 'a' } })
      clips.push({ id: 'gap2', at: 3 * RATE + 70_000, length: 10 })
    })
    const { doc, info } = await decodeProject(await readProject(entries))
    const text = jsonOf(await writeProject(doc, info))
    expect(text).toContain('"extensions": {"x.mark": {"colour": 1}}')
    expect(text).toContain('"extensions": {"x.take": 7}')
    expect(text).toContain(
      `{"id": "gap1", "at": ${3 * RATE}, "length": 70000, "extensions": {"x.room": "a"}}`,
    )
    expect(text).toContain(`{"id": "gap2", "at": ${3 * RATE + 70_000}, "length": 10}`)
  })

  it('a WAV or FLAC is kept only when audio-core reads it to the same length, and a video never', async () => {
    const wav = writeWav([sine(330, 0.1, RATE, 0.2)], RATE)
    expect(await mediaOf(playing(wav, 4800))).toEqual([mediaName(wav, 'wav')])
    // µ-law: the browser decodes it, audio-core does not; a render source is written instead
    const mulaw = mulawWav(4800)
    expect(keepableSource(mulaw, 4800)).toBe(false)
    expect(await mediaOf(playing(mulaw, 4800))).toEqual([
      expect.stringMatching(/^media\/[0-9a-f]{16}\.flac$/),
    ])
    // a FLAC whose header gives no total
    const flac = encodeFlacFile([sine(330, 0.1, RATE, 0.2)], RATE, 16)
    expect(keepableSource(flac, 4800)).toBe(true)
    const noTotal = flac.slice()
    noTotal[21]! &= 0xf0
    noTotal.fill(0, 22, 26)
    expect(keepableSource(noTotal, 4800)).toBe(false)
    // a WAV of another length than its decoder gave
    expect(keepableSource(wav, 4000)).toBe(false)
    // an MP4 with a video track, a Matroska file: the sound only
    const box = (type: string, body: number[]) => {
      const size = 8 + body.length
      return [0, 0, size >> 8, size & 0xff, ...[...type].map((c) => c.charCodeAt(0)), ...body]
    }
    const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
    const mp4 = new Uint8Array([
      ...box('ftyp', ascii('isom\0\0\0\0isom')),
      ...box('hdlr', [0, 0, 0, 0, 0, 0, 0, 0, ...ascii('vide'), 0, 0, 0, 0]),
    ])
    expect(mediaExtOf(mp4)).toBe('m4a')
    expect(keepableSource(mp4, 4800)).toBe(false)
    const mkv = new Uint8Array([
      0x1a,
      0x45,
      0xdf,
      0xa3,
      0x88,
      0x42,
      0x82,
      0x88,
      ...ascii('matroska'),
      // the DocType alone decides nothing: a video codec names the pictures (r3-webm.test.ts
      // walks a whole file to its Tracks)
      0x86,
      0x8f,
      ...ascii('V_MPEG4/ISO/AVC'),
    ])
    expect(keepableSource(mkv, 4800)).toBe(false)
  })

  it('an ID3 tag before FLAC or AAC does not make the file an MP3', () => {
    const id3 = [0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 10, ...new Array(10).fill(0)]
    const flac = encodeFlacFile([sine(330, 0.05, RATE, 0.2)], RATE, 16)
    expect(mediaExtOf(new Uint8Array([...id3, ...flac]))).toBe('flac')
    expect(
      mediaExtOf(new Uint8Array([...id3, 0xff, 0xf1, 0x50, 0x80, 0, 0x1f, 0xfc, 0, 0, 0])),
    ).toBe('aac')
    expect(mediaExtOf(new Uint8Array([...id3, 0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0]))).toBe(
      'mp3',
    )
  })

  it("a project's sounds are views into its file, and no sound holds a saved copy", async () => {
    const zip = await projectBytes(twoTracks(), INFO)
    const pkg = await readProject(zip)
    for (const bytes of pkg.media.values()) expect(bytes.buffer).toBe(zip.buffer)
    const { doc, info } = await decodeProject(pkg)
    const sounds = () => doc.tracks.flatMap((t) => t.clips.map((c) => c.source))
    // each edit leaves a sound only the undo history has, and each save is a copy of them all
    const undoable = new Set(sounds())
    const saves = new Set<ArrayBufferLike>()
    for (let i = 0; i < 4; i++) {
      saves.add((await projectBytes(doc, info)).buffer)
      const done = applyAudioOpsSync(doc, [{ op: 'gain', track: 't1', db: -1 }])
      expect(done).not.toHaveProperty('failure')
      for (const sound of sounds()) undoable.add(sound)
    }
    const held = [...undoable].flatMap((sound) => sourceMediaOf(sound)?.bytes.buffer ?? [])
    expect(held.length).toBeGreaterThan(4)
    expect(held.filter((buffer) => saves.has(buffer)).length).toBe(0)
  })

  it('the platform owns the sounds the reader takes, of any version, and writes this version', () => {
    expect(AUDIO_MEDIA_PATH.source).toBe(
      NEWER_MEDIA_FILE.source
        .replace(/\((?!\?)/g, '(?:')
        .replace('(?:[0-9a-f]{16})', '[0-9a-f]{16}')
        .replace('(?:[a-z0-9]{1,10})', '[a-z0-9]{1,10}'),
    )
    expect(GLADAUDIO_VERSION).toEqual([GLADAUDIO_SCHEMA, GLADAUDIO_MINOR])
    // the sounds a ZIP of this version may hold: the extensions this reader reads, one list
    expect(AUDIO_SOURCE_PATH.source).toBe(
      MEDIA_FILE.source.replace('([0-9a-f]{16})', '[0-9a-f]{16}').replace('\\.(', '\\.(?:'),
    )
  })

  it('a read-only document (a newer minor) refuses every edit, a batch of ops included', async () => {
    const doc = twoTracks()
    doc.readOnly = true
    expect(() => doc.addTrack('X')).toThrow(READ_ONLY)
    expect(applyAudioOpsSync(doc, [{ op: 'addTrack', name: 'X' }])).toMatchObject({
      failure: { index: 0, op: 'addTrack', error: READ_ONLY },
    })
    expect(await applyAudioOps(doc, [{ op: 'addTrack', name: 'X' }])).toMatchObject({
      failure: { error: READ_ONLY },
    })
    expect(doc.tracks).toHaveLength(2)
    expect(doc.canUndo).toBe(false)
  })

  it('hashing the sounds reports its progress and stops at a cancel', async () => {
    const zip = await projectBytes(twoTracks(), INFO)
    const shares: number[] = []
    await readProject(zip, { progress: (share) => shares.push(share) })
    expect(shares.at(-1)).toBe(1)
    const abort = new AbortController()
    abort.abort()
    await expect(readProject(zip, { signal: abort.signal })).rejects.toThrow(/abort/i)
  })
})
