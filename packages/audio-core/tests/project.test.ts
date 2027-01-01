// SPDX-License-Identifier: Apache-2.0
// The .gladaudio project (docs/format/gladaudio.md): its reader, writer and the mix it defines.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { packPackage, unpackPackage } from '@gladoffice/platform/package-folder'
import { AudioDoc, type Channels } from '../src/model'
import { mix } from '../src/mix'
import {
  decodeProject,
  packProject,
  projectBytes,
  readProject,
  writeProject,
  type ProjectEntries,
  type SourceDecoder,
} from '../src/project'
import { GLADAUDIO_MINOR } from '../src/project-fields'
import { readFlac } from '../src/flac-decode'
import { keepSourceMedia } from '../src/source-media'
import { readWav } from '../src/wav'
import { sine } from './helpers'
import { RATE, editJson, imported, jsonOf, mediaName, twoTracks } from './project-helpers'

const INFO = { bits: 16 as const }

async function roundTrip(doc: AudioDoc, decode?: SourceDecoder) {
  const bytes = await projectBytes(doc, INFO)
  return decodeProject(await readProject(bytes), decode ? { decode } : {})
}

const refused = async (entries: ProjectEntries, words: string | RegExp) =>
  expect(readProject(entries).then((pkg) => decodeProject(pkg))).rejects.toThrow(words)

describe('the .gladaudio project', () => {
  it('a project keeps tracks, clips, sources, gains, pans, fades, ducking and labels through a save and an open', async () => {
    const doc = twoTracks()
    const { doc: back, info, warnings } = await roundTrip(doc)
    expect(warnings).toEqual([])
    expect(info).toEqual({ bits: 16 })
    expect(back.sampleRate).toBe(RATE)
    expect(back.channelCount).toBe(2)
    const shape = (d: AudioDoc) =>
      d.tracks.map(({ clips, ...t }) => ({
        ...t,
        clips: clips.map(({ source, ...c }) => ({ ...c, frames: source[0]!.length })),
      }))
    expect(shape(back)).toEqual(shape(doc))
    expect(back.labels).toEqual(doc.labels)
    // both clips of the voice play one source, stored once
    const entries = await writeProject(doc, INFO)
    expect([...entries.keys()].filter((n) => n.startsWith('media/'))).toHaveLength(2)
  })

  it('saving the same project twice gives the same bytes, and the ZIP and the folder the same entries', async () => {
    const doc = twoTracks()
    const a = await projectBytes(doc, INFO)
    const b = await projectBytes(doc, INFO)
    const same = (x: Uint8Array, y: Uint8Array) => Buffer.compare(x, y) === 0
    expect(same(a, b)).toBe(true)
    const entries = await writeProject(doc, INFO)
    // the shared folder code packs the very same bytes, and unpacks them to the same entries
    expect(same(packPackage(entries), packProject(entries))).toBe(true)
    const unpacked = unpackPackage(a)
    expect([...unpacked.keys()]).toEqual([...entries.keys()])
    for (const [name, bytes] of entries) expect(same(unpacked.get(name)!, bytes)).toBe(true)
    // mimetype first and stored, readable at offset 30
    expect(new TextDecoder().decode(a.subarray(30, 38))).toBe('mimetype')
    expect(new TextDecoder().decode(a.subarray(38, 38 + 36))).toBe(
      'application/vnd.gladoffice.audio+zip',
    )
    const json = jsonOf(entries)
    expect(json.endsWith('}\n')).toBe(true)
    expect(json).not.toMatch(/\r|[ \t]\n/)
  })

  it('an imported MP3 is kept byte for byte and stored once however many clips play it', async () => {
    const { encodeMp3 } = await import('../src/encoders/mp3')
    const wasm = readFileSync(new URL('../src/encoders/rusty_mp3.wasm', import.meta.url))
    const tone = sine(440, 0.5, RATE, 0.3)
    const mp3 = await encodeMp3({ left: tone, right: tone, sampleRate: RATE }, wasm)
    const decoded: Channels = [tone, tone]
    keepSourceMedia(decoded, {
      bytes: mp3,
      rate: RATE,
      channels: 2,
      frames: tone.length,
      name: 'take.mp3',
    })
    const doc = new AudioDoc(RATE, 2, [
      AudioDoc.newTrack('A', [
        { source: decoded, offset: 0, length: 1000, at: 0 },
        { source: decoded, offset: 2000, length: 1000, at: 5000 },
      ]),
      { ...AudioDoc.newTrack('B', [{ source: decoded, offset: 0, length: 9000, at: 0 }], 't2') },
    ])
    const entries = await writeProject(doc, INFO)
    const file = mediaName(mp3, 'mp3')
    expect(entries.get(file)).toEqual(mp3)
    expect([...entries.keys()].filter((n) => n.startsWith('media/'))).toEqual([file])
    expect(jsonOf(entries)).toContain('"name": "take.mp3"')
    // the browser decodes it; without a decoder the open says which source needs one
    await expect(decodeProject(await readProject(entries))).rejects.toMatchObject({
      code: 'unavailable',
      files: [file],
    })
    const back = await decodeProject(await readProject(entries), {
      decode: async () => ({ channels: [tone, tone], sampleRate: RATE }),
    })
    expect(
      back.doc.tracks.map((t) => t.clips.map((c) => [c.id, c.at, c.offset, c.length])),
    ).toEqual([
      [
        ['c1', 0, 0, 1000],
        ['c2', 5000, 2000, 1000],
      ],
      [['c3', 0, 0, 9000]],
    ])
    // saved again: the very same bytes, nothing re-encoded
    expect(await writeProject(back.doc, INFO)).toEqual(entries)
  })

  it('an edit changes only the lines of the clips it touched and writes no media', async () => {
    const { doc } = await roundTrip(twoTracks())
    const before = await writeProject(doc, INFO)
    // a fade on one clip, then moving another: two lines
    doc.commit(
      doc.tracks.map((t) =>
        t.id === 't1'
          ? {
              ...t,
              clips: t.clips.map((c) => (c.id === 'c1' ? { ...c, fadeIn: { length: 480 } } : c)),
            }
          : { ...t, clips: t.clips.map((c) => ({ ...c, at: c.at + 100 })) },
      ),
    )
    const after = await writeProject(doc, INFO)
    const a = jsonOf(before).split('\n')
    const b = jsonOf(after).split('\n')
    expect(b).toHaveLength(a.length)
    expect(a.filter((line, i) => line !== b[i])).toHaveLength(2)
    for (const [name, bytes] of before)
      if (name.startsWith('media/')) expect(after.get(name)).toBe(bytes)
  })

  it('an applied effect adds a FLAC of its range only, and a float WAV when a sample passes 1', async () => {
    const { doc } = await roundTrip(twoTracks())
    doc.effect('t2', RATE / 2, RATE, (c) => c.map((x) => x.map((v) => v * 0.5)))
    let entries = await writeProject(doc, INFO)
    const flac = [...entries].find(([n]) => n.endsWith('.flac'))!
    expect(flac).toBeDefined()
    expect(readFlac(flac[1]).channels[0]).toHaveLength(RATE / 2)
    expect(readFlac(flac[1]).bits).toBe(24)
    expect(jsonOf(entries)).toContain('"origin": "render"')
    // the music's first half and its last half still play the imported WAV
    expect(jsonOf(entries).match(/"src": "media\/[0-9a-f]{16}\.wav"/g)).toHaveLength(4)
    doc.effect('t1', 0, RATE / 2, (c) => c.map((x) => x.map((v) => v * 8)))
    entries = await writeProject(doc, INFO)
    const wav = [...entries].find(
      ([n, b]) =>
        n.endsWith('.wav') && new DataView(b.buffer, b.byteOffset).getUint16(20, true) === 3,
    )!
    expect(wav).toBeDefined()
    expect(Math.max(...readWav(wav[1]).channels[0]!)).toBeGreaterThan(1)
  })

  it('a source no clip plays is left out at the next save', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const extra = imported(0.1, 1000, 'unused.wav')
    const file = mediaName(extra.bytes, 'wav')
    const withExtra = editJson(new Map([...entries, [file, extra.bytes]]), (json) => {
      ;(json.sources as unknown[]).push({ file, rate: RATE, channels: 1, frames: RATE / 10 })
    })
    const pkg = await readProject(withExtra)
    expect(pkg.warnings.map((w) => w.code)).toEqual(['unused_source'])
    const { doc } = await decodeProject(pkg)
    expect((await writeProject(doc, INFO)).has(file)).toBe(false)
  })

  it('a source at another rate plays at the project rate with the length round(frames × rate ratio)', async () => {
    const slow = imported(1, 440, 'slow.wav', 22050)
    const entries = await writeProject(new AudioDoc(RATE, 1, [AudioDoc.newTrack('A', [])]), INFO)
    const file = mediaName(slow.bytes, 'wav')
    const length = Math.round((22050 * RATE) / 22050)
    const json = editJson(new Map([...entries, [file, slow.bytes]]), (j) => {
      j.sources = [{ file, rate: 22050, channels: 1, frames: 22050 }]
      ;(j.tracks as { clips: unknown[] }[])[0]!.clips = [
        { id: 'c1', at: 0, length, src: file, in: 0 },
      ]
    })
    const { doc } = await decodeProject(await readProject(json))
    const clip = doc.tracks[0]!.clips[0]!
    expect(clip.source[0]).toHaveLength(RATE)
    expect(clip.length).toBe(length)
    // one frame more is past the end of its source
    await refused(
      editJson(json, (j) => {
        ;(j.tracks as { clips: { length: number }[] }[])[0]!.clips[0]!.length = RATE + 1
      }),
      `tracks[0].clips[0].in: past the end of its source (${RATE} frames)`,
    )
  })

  it('the mix of a project is the same in the editor, the CLI and the render', async () => {
    const doc = twoTracks()
    const { doc: back } = await roundTrip(doc)
    const [a, b] = [mix(back), mix(doc)]
    expect(a.length).toBe(b.length)
    a.forEach((channel, c) =>
      expect(Buffer.compare(Buffer.from(channel.buffer), Buffer.from(b[c]!.buffer))).toBe(0),
    )
  })

  it('a track pan lowers the far side linearly and leaves the near side, 0 the mix as before', () => {
    const one = imported(0.1, 440, 'pan.wav')
    const track = AudioDoc.newTrack('A', [{ source: one.channels, offset: 0, length: 4800, at: 0 }])
    const level = (pan: number) => {
      const [l, r] = mix(new AudioDoc(RATE, 2, [{ ...track, pan }]))
      return [Math.max(...l!), Math.max(...r!)]
    }
    const [l0, r0] = level(0)
    expect(level(0.5)).toEqual([l0! * 0.5, r0])
    expect(level(-1)).toEqual([l0, 0])
    expect(mix(new AudioDoc(RATE, 2, [track]))).toEqual(
      mix(new AudioDoc(RATE, 2, [{ ...track, pan: 0 }])),
    )
    // a mono project ignores it
    expect(mix(new AudioDoc(RATE, 1, [{ ...track, pan: 1 }]))).toEqual(
      mix(new AudioDoc(RATE, 1, [track])),
    )
  })

  it('unknown fields are refused with their path at the same minor', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    await refused(
      editJson(entries, (j) => {
        ;(j.tracks as { clips: Record<string, unknown>[] }[])[1]!.clips[0]!.gain = 2
      }),
      'tracks[1].clips[0].gain: unknown field',
    )
    await refused(
      editJson(entries, (j) => (j.loop = true)),
      'loop: unknown field',
    )
  })

  it('a newer minor opens read-only and ignores what it does not know; a newer major is refused as newer_format', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const newer = editJson(entries, (j) => {
      j.minor = GLADAUDIO_MINOR + 1
      j.tempo = 120
      ;(j.tracks as Record<string, unknown>[])[0]!.effects = [{ id: 'eq' }]
    })
    const pkg = await readProject(newer)
    expect(pkg.newer).toBe(true)
    const { info, doc } = await decodeProject(pkg)
    expect(info.newer).toEqual({ schema: 1, minor: GLADAUDIO_MINOR + 1 })
    expect(doc.tracks).toHaveLength(2)
    await expect(readProject(editJson(entries, (j) => (j.schema = 2)))).rejects.toMatchObject({
      code: 'newer_format',
      fileSchema: 2,
      appSchema: 1,
    })
  })

  it('extensions on the project, a track and a clip are kept verbatim, and a split clip copies them', async () => {
    const entries = editJson(await writeProject(twoTracks(), INFO), (j) => {
      j.extensions = { 'com.example.a': { z: 1, a: [2] } }
      const t = (j.tracks as Record<string, unknown>[])[1]!
      t.extensions = { 'com.example.t': true }
      ;(t.clips as Record<string, unknown>[])[0]!.extensions = { 'com.example.c': 'x' }
    })
    const { doc, info } = await decodeProject(await readProject(entries))
    expect(info.extensions).toEqual({ 'com.example.a': { z: 1, a: [2] } })
    doc.split('t2', RATE)
    const json = jsonOf(await writeProject(doc, info))
    expect(json).toContain('"extensions": {"com.example.a": {"z": 1, "a": [2]}}')
    expect(json).toContain('"extensions": {"com.example.t": true}')
    expect(json.match(/"extensions": \{"com\.example\.c": "x"\}/g)).toHaveLength(2)
    // the head keeps its id and fade in; the tail takes the first free id
    expect(json).toContain('{"id": "c3", "at": 0, "length": 48000')
    expect(json).toContain('{"id": "c4", "at": 48000, "length": 48000')
  })

  it('an unknown colour, curve or origin is kept and written back', async () => {
    const entries = editJson(await writeProject(twoTracks(), INFO), (j) => {
      const t = (j.tracks as Record<string, unknown>[])[1]!
      t.colour = 'aubergine'
      ;(t.clips as Record<string, unknown>[])[0]!.fadeIn = { length: 10, curve: 'log' }
      ;(j.sources as Record<string, unknown>[])[0]!.origin = 'stems'
    })
    const { doc, info } = await decodeProject(await readProject(entries))
    const json = jsonOf(await writeProject(doc, info))
    expect(json).toContain('"colour": "aubergine"')
    expect(json).toContain('"fadeIn": {"length": 10, "curve": "log"}')
    expect(json).toContain('"origin": "stems"')
  })

  it('a damaged or foreign project is refused saying what is wrong', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const without = (name: string) => new Map([...entries].filter(([n]) => n !== name))
    await refused(without('project.json'), 'project.json is missing')
    await refused(
      new Map([...entries, ['mimetype', new TextEncoder().encode('application/zip')]]),
      'mimetype: not application/vnd.gladoffice.audio+zip',
    )
    await refused(
      new Map([...entries, ['project.json', new TextEncoder().encode('{"format": ')]]),
      'project.json is not JSON',
    )
    await refused(
      new Map([
        ...entries,
        [
          'project.json',
          new TextEncoder().encode(
            jsonOf(entries).replace('"channels": 2,', '"channels": 2, "channels": 1,'),
          ),
        ],
      ]),
      'channels: the key is given twice',
    )
    const deep = `${'['.repeat(40)}${']'.repeat(40)}`
    await refused(
      editJson(entries, (j) => (j.extensions = { x: 1 })).set(
        'project.json',
        new TextEncoder().encode(
          jsonOf(entries).replace('"sources"', `"extensions": {"deep": ${deep}}, "sources"`),
        ),
      ),
      'nested deeper than 32',
    )
    await refused(
      editJson(entries, (j) => (j.format = 'gladmusic')),
      'format: not "gladaudio"',
    )
    await refused(
      editJson(entries, (j) => (j.sampleRate = 1000)),
      'project.sampleRate: 1000 is outside',
    )
    await refused(
      editJson(entries, (j) => ((j.tracks as Record<string, unknown>[])[1]!.pan = 2)),
      'tracks[1].pan: 2 is outside -1 to 1',
    )
    await refused(
      editJson(entries, (j) => {
        ;(j.tracks as { clips: Record<string, unknown>[] }[])[0]!.clips[0]!.at = 1.5
      }),
      'tracks[0].clips[0].at: not a whole number of frames',
    )
    await refused(
      editJson(entries, (j) => {
        ;(j.tracks as { clips: Record<string, unknown>[] }[])[0]!.clips[0]!.fadeIn = {
          length: 24000,
        }
        ;(j.tracks as { clips: Record<string, unknown>[] }[])[0]!.clips[0]!.fadeOut = {
          length: 24000,
        }
      }),
      'tracks[0].clips[0]: its fades are longer than the clip',
    )
    await refused(
      editJson(entries, (j) => ((j.labels as Record<string, unknown>[])[0]!.end = -1)),
      'labels[0].end: -1 is outside',
    )
    await expect(readProject(new TextEncoder().encode('PK\u0003\u0004 not a zip'))).rejects.toThrow(
      'the first entry is not a stored mimetype of an audio project',
    )
  })

  it('a media file whose bytes do not match its name, or its extension, is refused', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const [name, bytes] = [...entries].find(([n]) => n.startsWith('media/'))!
    const changed = bytes.slice()
    changed[100]! ^= 1
    await refused(new Map([...entries, [name, changed]]), `${name} does not match its contents`)
    const renamed = name.replace('.wav', '.mp3')
    await refused(
      editJson(new Map([...[...entries].filter(([n]) => n !== name), [renamed, bytes]]), (j) => {
        const text = JSON.stringify(j).replaceAll(name, renamed)
        Object.assign(j, JSON.parse(text))
      }),
      `${renamed} is not a .mp3 file`,
    )
  })

  it('a clip past the end of its source, duplicate ids and a src not in sources are refused', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const clips = (j: Record<string, unknown>, t: number) =>
      (j.tracks as { clips: Record<string, unknown>[] }[])[t]!.clips
    await refused(
      editJson(entries, (j) => (clips(j, 0)[1]!.in = RATE)),
      'tracks[0].clips[1].in: past the end of its source',
    )
    await refused(
      editJson(entries, (j) => (clips(j, 1)[0]!.id = 'c1')),
      'clips c1: the id is used twice (tracks[0].clips[0] and tracks[1].clips[0])',
    )
    await refused(
      editJson(entries, (j) => ((j.tracks as Record<string, unknown>[])[1]!.id = 't1')),
      'tracks t1: the id is used twice',
    )
    await refused(
      editJson(entries, (j) => (clips(j, 1)[0]!.src = 'media/0000000000000000.wav')),
      'tracks[1].clips[0].src: media/0000000000000000.wav is not in sources',
    )
  })

  it('a decoded source of another length is fitted to frames with a source_length warning', async () => {
    const { encodeMp3 } = await import('../src/encoders/mp3')
    const wasm = readFileSync(new URL('../src/encoders/rusty_mp3.wasm', import.meta.url))
    const tone = sine(440, 0.2, RATE, 0.3)
    const mp3 = await encodeMp3({ left: tone, right: tone, sampleRate: RATE }, wasm)
    const decoded: Channels = [tone, tone]
    keepSourceMedia(decoded, { bytes: mp3, rate: RATE, channels: 2, frames: tone.length })
    const doc = new AudioDoc(RATE, 2, [
      AudioDoc.newTrack('A', [{ source: decoded, offset: 0, length: tone.length, at: 0 }]),
    ])
    const pkg = await readProject(await writeProject(doc, INFO))
    // this browser's decoder kept 100 frames of padding
    const longer = [new Float32Array(tone.length + 100), new Float32Array(tone.length + 100)]
    const { doc: back, warnings } = await decodeProject(pkg, {
      decode: async () => ({ channels: longer, sampleRate: RATE }),
    })
    expect(warnings.map((w) => w.code)).toEqual(['source_length'])
    expect(back.tracks[0]!.clips[0]!.source[0]).toHaveLength(tone.length)
  })
})
