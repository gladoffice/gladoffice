// SPDX-License-Identifier: Apache-2.0
// The .gladaudio fixes of the second 2026-12-03 review round (docs/format/gladaudio.md): silent
// clips come back by their own blocks, never by where a block ends; a 24-hour project opens
// without spreading its clips into one call; a source is kept or rendered once, by the source,
// and a rendered one keeps its name and extensions.
import { describe, expect, it, vi } from 'vitest'
import { AudioDoc, silentClips } from '../src/model'
import { decodeProject, readProject, writeProject } from '../src/project'
import { keepSourceMedia } from '../src/source-media'
import { sine } from './helpers'
import { RATE, editJson, jsonOf, twoTracks } from './project-helpers'

const videoChecks = vi.hoisted(() => ({ count: 0 }))
vi.mock('../src/project-media', async (original) => {
  const real = await original<typeof import('../src/project-media')>()
  return {
    ...real,
    keepsNoPictures: (bytes: Uint8Array) => {
      videoChecks.count++
      return real.keepsNoPictures(bytes)
    },
  }
})

const INFO = { bits: 16 as const }

interface Written {
  id: string
  at: number
  length: number
  src?: string
  fadeIn?: { length: number }
  name?: string
}

const tracksOf = (json: string) => (JSON.parse(json) as { tracks: { clips: Written[] }[] }).tracks

/** an EBML (WebM) file of `size` bytes naming only an audio codec */
function audioOnlyWebm(): Uint8Array {
  const el = (id: number[], body: number[]) => [...id, 0x80 | body.length, ...body]
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
  const track = el([0xae], [...el([0x83], [2]), ...el([0x86], ascii('A_OPUS'))])
  return new Uint8Array([
    ...el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], ascii('webm'))),
    ...el([0x18, 0x53, 0x80, 0x67], el([0x16, 0x54, 0xae, 0x6b], track)),
  ])
}

/** an MP4 with a video track (`hdlr` of type `vide`) */
function videoMp4(): Uint8Array {
  const b = new Uint8Array(64)
  const text = (at: number, s: string) =>
    b.set(
      [...s].map((c) => c.charCodeAt(0)),
      at,
    )
  new DataView(b.buffer).setUint32(0, 16)
  text(4, 'ftyp')
  text(8, 'isom')
  new DataView(b.buffer).setUint32(16, 48)
  text(20, 'moov')
  text(24, 'hdlr')
  text(36, 'vide')
  return b
}

describe('gladaudio review round 2', () => {
  it('two overlapping silent clips from frame 0 come back with their own lengths and fades', async () => {
    const entries = editJson(await writeProject(twoTracks(), INFO), (j) => {
      const tracks = j.tracks as { clips: unknown[] }[]
      tracks[0]!.clips = [
        { id: 'a', at: 0, length: 70_000, fadeIn: { length: 68_000 } },
        { id: 'b', at: 0, length: 80_000 },
      ]
    })
    const { doc } = await decodeProject(await readProject(entries))
    const again = tracksOf(jsonOf(await writeProject(doc, INFO)))[0]!.clips
    expect(again.map((c) => [c.id, c.at, c.length, c.fadeIn?.length])).toEqual([
      ['a', 0, 70_000, 68_000],
      ['b', 0, 80_000, undefined],
    ])
  })

  it('a 24-hour silent clip at 192 kHz opens with its length and track end', async () => {
    const rate = 192_000
    const day = 86_400 * rate
    const entries = editJson(await writeProject(twoTracks(), INFO), (j) => {
      j.sampleRate = rate
      j.sources = []
      j.tracks = [{ id: 't1', name: 'Silence', clips: [{ id: 'c1', at: 0, length: day }] }]
      delete j.labels
    })
    const { doc } = await decodeProject(await readProject(entries))
    // one clip, never expanded into blocks
    expect(doc.tracks[0]!.clips.length).toBe(1)
    expect(doc.trackEnd('t1')).toBe(day)
    expect(doc.length).toBe(day)
    const again = tracksOf(jsonOf(await writeProject(doc, INFO)))[0]!.clips
    expect(again).toEqual([{ id: 'c1', at: 0, length: day }])
  })

  it('a video source rendered to FLAC keeps its name and extensions, decided once for its clips', async () => {
    const channels = [sine(440, 0.1, RATE, 0.25)]
    keepSourceMedia(channels, {
      bytes: videoMp4(),
      rate: RATE,
      channels: 1,
      frames: channels[0]!.length,
      name: 'clip.m4a',
      extensions: { 'com.example': { take: 3 } },
      file: 'media/0123456789abcdef.m4a',
    })
    const clips = Array.from({ length: 50 }, (_, i) => ({
      source: channels,
      offset: 0,
      length: 100,
      at: i * 100,
    }))
    const doc = new AudioDoc(RATE, 1, [AudioDoc.newTrack('A', clips)])
    videoChecks.count = 0
    const json = JSON.parse(jsonOf(await writeProject(doc, INFO))) as {
      sources: { file: string; name?: string; origin?: string; extensions?: unknown }[]
    }
    expect(videoChecks.count).toBe(1)
    expect(json.sources).toHaveLength(1)
    expect(json.sources[0]).toMatchObject({
      name: 'clip.m4a',
      origin: 'render',
      extensions: { 'com.example': { take: 3 } },
    })
    expect(json.sources[0]!.file).toMatch(/\.flac$/)
  })

  it('an audio-only WebM shared by 10,000 clips is checked once', async () => {
    const channels = [new Float32Array(1000)]
    keepSourceMedia(channels, {
      bytes: audioOnlyWebm(),
      rate: RATE,
      channels: 1,
      frames: 1000,
      name: 'take.webm',
      file: 'media/0123456789abcdef.weba',
    })
    const clips = Array.from({ length: 10_000 }, (_, i) => ({
      source: channels,
      offset: 0,
      length: 1,
      at: i,
    }))
    const doc = new AudioDoc(RATE, 1, [AudioDoc.newTrack('A', clips)])
    videoChecks.count = 0
    const json = JSON.parse(jsonOf(await writeProject(doc, INFO))) as {
      sources: { file: string }[]
    }
    expect(json.sources.map((s) => s.file)).toEqual(['media/0123456789abcdef.weba'])
    expect(videoChecks.count).toBe(1)
  })

  it('silent clips the editor makes stay apart when they overlap', async () => {
    const doc = new AudioDoc(RATE, 1, [
      AudioDoc.newTrack('A', [...silentClips(0, 70_000), ...silentClips(0, 80_000)]),
    ])
    const again = tracksOf(jsonOf(await writeProject(doc, INFO)))[0]!.clips
    expect(again.map((c) => [c.at, c.length])).toEqual([
      [0, 70_000],
      [0, 80_000],
    ])
  })
})
