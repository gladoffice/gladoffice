// SPDX-License-Identifier: Apache-2.0
// The .gladaudio fixes of the 2026-12-03 review (docs/format/gladaudio.md): the writer and the
// reader hold the same decoded-size limit, the timeline counts like a sound, a damaged FLAC
// fails at once, project.json is capped before it inflates, a folder ignores a file it does not
// know, a project keeps no video, and silent clips come back whole.
import { describe, expect, it, vi } from 'vitest'
import { zipSync } from 'fflate'
import { AudioDoc, MixTooLongError, silentClips } from '../src/model'
import { mix } from '../src/mix'
import { checkProject } from '../src/project-check'
import { decodeProject, readProject, writeProject } from '../src/project'
import { encodeFlacFile } from '../src/flac'
import { readFlac } from '../src/flac-decode'
import { isVideoBytes } from '../src/project-media'
import { keepSourceMedia } from '../src/source-media'
import { sine } from './helpers'
import { RATE, editJson, imported, jsonOf, mediaName, twoTracks } from './project-helpers'

const resampled = vi.hoisted(() => [] as number[])
vi.mock('../src/resample', async (original) => {
  const real = await original<typeof import('../src/resample')>()
  return {
    ...real,
    resampleTo: (channels: Float32Array[], length: number) => {
      resampled.push(channels.length)
      return real.resampleTo(channels, length)
    },
  }
})

const INFO = { bits: 16 as const }
const DAY = 86_400 * RATE
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
/** an MP4 box with a 32-bit size */
const box = (type: string, body: ArrayLike<number>) => {
  const out = new Uint8Array(8 + body.length)
  new DataView(out.buffer).setUint32(0, out.length)
  out.set(ascii(type), 4)
  out.set(body, 8)
  return out
}
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const FTYP = box('ftyp', ascii('isom\0\0\0\0isom'))
const VIDEO_HDLR = box('hdlr', [0, 0, 0, 0, 0, 0, 0, 0, ...ascii('vide'), 0, 0, 0, 0])

describe('.gladaudio limits and damaged input', () => {
  it('the writer refuses a project whose sounds would decode past 4 GiB, as its reader would', async () => {
    // an MP3 the decoder gave 2^28 frames of 8 kHz: 48 GiB at 48 kHz on eight channels
    const mp3 = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0, 0, 0, 0, 0])
    const channels = [new Float32Array(10)]
    keepSourceMedia(channels, { bytes: mp3, rate: 8000, channels: 1, frames: 2 ** 28 })
    const doc = new AudioDoc(RATE, 8, [
      AudioDoc.newTrack('A', [{ source: channels, offset: 0, length: 10, at: 0 }]),
    ])
    await expect(writeProject(doc, INFO)).rejects.toThrow(
      /Cannot save as \.gladaudio: .*max_decoded/,
    )
  })

  it('a timeline too long to mix in memory opens, edits and saves; its mix, render and check are refused before allocating', async () => {
    const late = new AudioDoc(RATE, 2, [AudioDoc.newTrack('A', silentClips(DAY - 20, 10))])
    // a valid project: the format holds no limit of today's mixer
    const entries = editJson(await writeProject(twoTracks(), INFO), (j) => {
      ;(j.tracks as { clips: unknown[] }[])[0]!.clips.push({ id: 'far', at: DAY - 20, length: 10 })
    })
    const { doc } = await decodeProject(await readProject(entries))
    doc.addTrack('B')
    expect((await writeProject(doc, INFO)).has('project.json')).toBe(true)
    expect(() => mix(late)).toThrow(MixTooLongError)
    expect(() => mix(doc)).toThrow('This project is too long to mix in memory')
    await expect(checkProject(entries)).rejects.toThrow(MixTooLongError)
    expect(() => late.renderTrack(late.tracks[0]!.id, 0, DAY)).toThrow(MixTooLongError)
    // a part of it still mixes
    expect(mix(doc, DAY - 20, DAY - 10)[0]).toHaveLength(10)
  })

  it('a FLAC cut short fails at once instead of reading past its end', () => {
    const flac = encodeFlacFile([sine(330, 0.2, RATE, 0.3)], RATE, 16)
    // STREAMINFO says more metadata follows, and the file ends there
    const cut = flac.slice(0, 42)
    cut[4]! &= 0x7f
    expect(() => readFlac(cut)).toThrow()
    // a frame cut in the middle of its residual
    expect(() => readFlac(flac.subarray(0, 42 + 40))).toThrow()
  })

  it('a project.json that declares more than 64 MiB is refused before it is inflated', async () => {
    const big = new Uint8Array(65 * 1024 ** 2).fill(32)
    const zip = zipSync({
      mimetype: [new TextEncoder().encode('application/vnd.gladoffice.audio+zip'), { level: 0 }],
      'project.json': [big, { level: 6 }],
    })
    await expect(readProject(zip)).rejects.toThrow('project.json declares more than 64 MiB')
  })

  it('a file the project does not own is refused; a sound project.json does not name is warned about, never counted', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const note = new Map(entries).set('notes.txt', new Uint8Array([104, 105]))
    await expect(readProject(note)).rejects.toThrow('notes.txt: not an entry of an audio project')
    // a sound a save cut short left behind: not counted against the 2 GiB, and named
    const left = new Uint8Array(8)
    Object.defineProperty(left, 'length', { value: 2 * 1024 ** 3 - 1 })
    const pkg = await readProject(new Map(entries).set('media/00000000000000ff.wav', left))
    expect(pkg.warnings.map((w) => [w.code, w.file])).toContainEqual([
      'unknown_entry',
      'media/00000000000000ff.wav',
    ])
    const badSound = new Map(entries).set('media/take.wav', new Uint8Array(12))
    await expect(readProject(badSound)).rejects.toThrow(
      'media/take.wav: not an entry of an audio project',
    )
  })

  it('an MP4 with a video track is a video wherever its movie box sits', () => {
    const pad = new Uint8Array(5 << 20)
    const middle = join(FTYP, box('mdat', pad), box('moov', VIDEO_HDLR), box('free', pad))
    expect(isVideoBytes(middle)).toBe(true)
    const audioOnly = join(FTYP, box('mdat', pad), box('moov', box('hdlr', new Uint8Array(16))))
    expect(isVideoBytes(audioOnly)).toBe(false)
  })

  it("a project's incoming MP4 with a video track is saved as a render source, never as the video", async () => {
    const mp4 = join(FTYP, box('moov', VIDEO_HDLR), box('mdat', new Uint8Array(64)))
    const file = mediaName(mp4, 'm4a')
    const entries = editJson(await writeProject(twoTracks(), INFO), (j) => {
      ;(j.sources as unknown[]).push({ file, rate: RATE, channels: 1, frames: 100 })
      ;(j.tracks as { clips: unknown[] }[])[0]!.clips.push({
        id: 'v1',
        at: 3 * RATE,
        length: 100,
        src: file,
        in: 0,
      })
    })
    entries.set(file, mp4)
    const { doc, info } = await decodeProject(await readProject(entries), {
      decode: async () => ({ channels: [new Float32Array(100).fill(0.1)], sampleRate: RATE }),
    })
    const saved = [...(await writeProject(doc, info)).keys()]
    expect(saved).not.toContain(file)
    expect(saved.filter((n) => n.endsWith('.flac'))).toHaveLength(1)
  })

  it('a source with more channels than the project is mixed down before it is resampled', async () => {
    const eight = imported(0.1, 440, 'eight.wav', 8000, 8)
    const doc = new AudioDoc(RATE, 1, [
      AudioDoc.newTrack('A', [{ source: eight.channels, offset: 0, length: 4800, at: 0 }]),
    ])
    const pkg = await readProject(await writeProject(doc, INFO))
    resampled.length = 0
    await decodeProject(pkg)
    expect(resampled).toEqual([1])
  })

  it('in a newer minor a FLAC whose header this version refuses is silent and the rest opens', async () => {
    const odd = new Uint8Array([...ascii('fLaC'), 0x80, 0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0])
    const file = mediaName(odd, 'flac')
    const entries = editJson(await writeProject(twoTracks(), INFO), (j) => {
      j.minor = 2
      ;(j.sources as unknown[]).push({ file, rate: RATE, channels: 1, frames: 10 })
      ;(j.tracks as { clips: unknown[] }[])[0]!.clips.push({
        id: 'odd',
        at: 3 * RATE,
        length: 10,
        src: file,
        in: 0,
      })
    })
    entries.set(file, odd)
    const { doc, warnings } = await decodeProject(await readProject(entries))
    expect(warnings).toContainEqual(expect.objectContaining({ code: 'unplayable_source', file }))
    const clip = doc.tracks[0]!.clips.find((c) => c.id === 'odd')!
    expect(clip.source[0]!.every((v) => v === 0)).toBe(true)
    expect(doc.tracks[1]!.clips).toHaveLength(1)
  })

  it('a silent clip keeps its volume and fades, and one under another clip comes back as one clip', async () => {
    const entries = editJson(await writeProject(twoTracks(), INFO), (j) => {
      const clips = (j.tracks as { clips: Record<string, unknown>[] }[])[0]!.clips
      clips.push({
        id: 'quiet',
        at: 3 * RATE,
        length: 70_000,
        volume: 0.5,
        fadeIn: { length: 100, curve: 'x.ramp' },
      })
      // under c1 and c2, longer than one block of the editor's silence
      clips.push({ id: 'bed', at: 0, length: 200_000 })
    })
    const { doc, info } = await decodeProject(await readProject(entries))
    const text = jsonOf(await writeProject(doc, info))
    expect(text).toContain(
      `{"id": "quiet", "at": ${3 * RATE}, "length": 70000, "volume": 0.5, "fadeIn": {"length": 100, "curve": "x.ramp"}}`,
    )
    expect(text).toContain('{"id": "bed", "at": 0, "length": 200000}')
    expect(text).not.toMatch(/"id": "c\d+", "at": \d+, "length": \d+}/)
  })
})
