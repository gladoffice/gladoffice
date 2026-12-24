// SPDX-License-Identifier: Apache-2.0
// The .gladaudio limits (docs/format/gladaudio.md, Limits and Security): what is refused
// before anything is inflated past its claim or decoded.
import { describe, expect, it, vi } from 'vitest'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { keepSourceMedia } from '../src/source-media'
import { readWav, writeWav } from '../src/wav'
import { readWavLabels, withWavLabels } from '../src/wav-labels'
import { decodeProject, packProject, readProject, writeProject } from '../src/project'
import { RATE, editJson, imported, twoTracks } from './project-helpers'

const INFO = { bits: 16 as const }

/** the ZIP with the declared size of `name` made one byte smaller, in both its headers */
function understated(zip: Uint8Array, name: string): Uint8Array {
  const out = zip.slice()
  const view = new DataView(out.buffer)
  const text = new TextDecoder()
  for (let at = 0; at + 46 < out.length; at++) {
    const sig = view.getUint32(at, true)
    if (sig === 0x04034b50 && text.decode(out.subarray(at + 30, at + 30 + name.length)) === name)
      view.setUint32(at + 22, view.getUint32(at + 22, true) - 1, true)
    if (sig === 0x02014b50 && text.decode(out.subarray(at + 46, at + 46 + name.length)) === name)
      view.setUint32(at + 24, view.getUint32(at + 24, true) - 1, true)
  }
  return out
}

describe('.gladaudio limits', () => {
  it('an op past a limit is refused, so what the ops accept can be saved', async () => {
    const doc = twoTracks()
    const refused = async (op: Record<string, unknown>, error: string) => {
      const { tracks, labels } = doc
      expect(await applyAudioOps(doc, [op])).toMatchObject({
        failure: { index: 0, error: expect.stringContaining(error) },
      })
      expect(doc.tracks).toBe(tracks)
      expect(doc.labels).toBe(labels)
    }
    const accepted = async (op: Record<string, unknown>) => {
      expect(await applyAudioOps(doc, [op])).toMatchObject({ changed: true })
      await writeProject(doc, INFO)
    }
    await refused({ op: 'setTrack', name: 'n'.repeat(201) }, 'name: longer than 200 characters')
    await refused({ op: 'addTrack', name: 'n'.repeat(201) }, 'name: longer than 200 characters')
    await refused({ op: 'addLabel', text: 't'.repeat(1001) }, 'text: longer than 1000 characters')
    await refused({ op: 'setLength', seconds: 86_401 }, 'more than 24 hours')
    // characters, not UTF-16 units, as the reader counts them
    await accepted({ op: 'setTrack', name: '🎵'.repeat(200) })
    await accepted({ op: 'addLabel', text: '🎵'.repeat(1000) })
    await accepted({ op: 'setLength', seconds: 86_400 })
    // the clipboard and an effect run outside the ops pass the same door
    const clip = doc.copy('t2', 0, RATE)
    // setLength made every track with sound 24 hours long; an empty one has room
    doc.addTrack('x')
    expect(() => doc.paste(doc.tracks.at(-1)!.id, 0, clip)).not.toThrow()
    expect(() => doc.paste('t2', 0, clip)).toThrow('more than 24 hours')
    while (doc.tracks.length < 64) doc.addTrack('x')
    await refused({ op: 'addTrack' }, 'more than 64 tracks')
  })

  it('an edit past 10,000 clips, labels or 1,000 separate sounds is refused before it is made', () => {
    const doc = new AudioDoc(RATE, 1, [AudioDoc.newTrack('x')])
    const source = [new Float32Array(1)]
    const clip = (at: number, own = source) => ({ source: own, offset: 0, length: 1, at })
    const refused = (clips: ReturnType<typeof clip>[], what: string) => {
      const before = doc.tracks
      expect(() => doc.commit([{ ...before[0]!, clips }])).toThrow(what)
      expect(doc.tracks).toBe(before)
    }
    doc.commit([{ ...doc.tracks[0]!, clips: Array.from({ length: 10_000 }, (_, i) => clip(i)) }])
    refused(
      Array.from({ length: 10_001 }, (_, i) => clip(i)),
      'more than 10000 clips',
    )
    refused(
      Array.from({ length: 1001 }, (_, i) => clip(i, [new Float32Array(1)])),
      'more than 1000 separate sounds',
    )
    const labels = Array.from({ length: 10_001 }, (_, i) => ({
      id: `l${i}`,
      at: 0,
      end: 0,
      text: 'm',
    }))
    expect(() => doc.setLabels(labels)).toThrow('more than 10000 labels')
    // a WAV opened with more keeps them all, and one can still be removed
    const opened = new AudioDoc(RATE, 1, doc.tracks, [...labels, { ...labels[0]!, id: 'x' }])
    opened.setLabels(labels)
    expect(opened.labels).toHaveLength(10_001)
  })

  it('a sound of nine channels imports into a project that saves; opened, a project refuses it in words', async () => {
    const wide = imported(0.1, 440, 'wide.wav', RATE, 9)
    const mixed = [wide.channels[0]!.slice(), wide.channels[1]!.slice()]
    keepSourceMedia(mixed, {
      bytes: wide.bytes,
      rate: RATE,
      channels: 9,
      frames: mixed[0]!.length,
      name: 'wide.wav',
    })
    const project = await writeProject(AudioDoc.fromChannels(mixed, RATE, 'wide'), INFO)
    expect((await decodeProject(await readProject(project))).doc.channelCount).toBe(2)
    await expect(
      writeProject(AudioDoc.fromChannels(wide.channels, RATE, 'wide'), INFO),
    ).rejects.toThrow('the sound has 9 channels, and a project holds at most 8')
  })

  it('a sound opened past 24 hours still takes the edits that do not lengthen it', () => {
    const long = 90_000 * RATE
    const clip = { source: [new Float32Array(0)], offset: 0, length: long, at: 0 }
    const doc = new AudioDoc(RATE, 1, [AudioDoc.newTrack('x', [clip])])
    doc.remove('t1', 0, RATE)
    expect(doc.length).toBe(long - RATE)
    expect(() => doc.paste('t1', 0, doc.copy('t1', 0, RATE))).toThrow('more than 24 hours')
  })

  it("a file's long name and a WAV's long label are cut to the limits", async () => {
    const wav = writeWav([new Float32Array(100)], RATE)
    const label = { id: 'l1', at: 0, end: 0, text: 't'.repeat(1200) }
    const labels = readWavLabels(withWavLabels(wav, [label]))
    expect(labels[0]!.text).toBe('t'.repeat(1000))
    const notes = withWavLabels(wav, [{ ...label, text: '🎵'.repeat(1000) }])
    expect(readWavLabels(notes)[0]!.text).toBe('🎵'.repeat(1000))
    const one = AudioDoc.fromChannels(readWav(wav).channels, RATE, 'n'.repeat(250))
    expect(one.tracks[0]!.name).toBe('n'.repeat(200))
    await writeProject(new AudioDoc(RATE, 1, one.tracks, labels), INFO)
  })

  it('a ZIP whose entry inflates past its declared size is refused at one byte past it', async () => {
    const zip = packProject(await writeProject(twoTracks(), INFO))
    await expect(readProject(understated(zip, 'project.json'))).rejects.toThrow(
      /zip rejected: .*project\.json/,
    )
  })

  it('a project over the entry, size, track, clip, label or source limits is refused before decoding', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    const many = new Map(entries)
    for (let i = 0; i < 20_001; i++)
      many.set(`media/${i.toString(16).padStart(16, '0')}.wav`, new Uint8Array(1))
    await expect(readProject(many)).rejects.toThrow('more than 20000 entries')
    const huge = new Map(entries).set('project.json', new Uint8Array(64 * 1024 ** 2 + 1))
    await expect(readProject(huge)).rejects.toThrow('project.json is larger than 64 MiB')
    const track = { id: 't', name: 'x', clips: [] }
    await expect(
      readProject(
        editJson(
          entries,
          (j) => (j.tracks = Array.from({ length: 65 }, (_, i) => ({ ...track, id: `t${i}` }))),
        ),
      ),
    ).rejects.toThrow('tracks: more than 64')
    await expect(
      readProject(
        editJson(entries, (j) => {
          ;(j.tracks as { clips: unknown[] }[])[0]!.clips = Array.from(
            { length: 10_001 },
            (_, i) => ({
              id: `s${i}`,
              at: i,
              length: 1,
            }),
          )
        }),
      ),
    ).rejects.toThrow('more than 10000')
    await expect(
      readProject(
        editJson(
          entries,
          (j) =>
            (j.labels = Array.from({ length: 10_001 }, (_, i) => ({
              id: `l${i}`,
              at: 0,
              text: '',
            }))),
        ),
      ),
    ).rejects.toThrow('labels: more than 10000')
    await expect(
      readProject(editJson(entries, (j) => (j.sources = Array.from({ length: 1001 }, () => ({}))))),
    ).rejects.toThrow('sources: more than 1000')
  })

  it('a source whose frames would pass the decoded-size limit is refused before it is decoded', async () => {
    const sound = imported(0.1, 440, 'short.wav', RATE, 1)
    const doc = new AudioDoc(RATE, 1, [
      AudioDoc.newTrack('A', [{ source: sound.channels, offset: 0, length: 10, at: 0 }]),
    ])
    const entries = editJson(await writeProject(doc, INFO), (j) => {
      const source = (j.sources as Record<string, number>[])[0]!
      source.frames = 2 ** 31 - 1
      source.channels = 8
    })
    const decode = vi.fn()
    await expect(decodeProject(await readProject(entries), { decode })).rejects.toThrow(
      'max_decoded',
    )
    expect(decode).not.toHaveBeenCalled()
  })

  it('an entry name outside the fixed shapes is refused', async () => {
    const entries = await writeProject(twoTracks(), INFO)
    for (const name of ['../evil.wav', 'media/x.wav', 'notes.txt', 'media/0123456789abcdef.exe'])
      await expect(readProject(new Map(entries).set(name, new Uint8Array(4)))).rejects.toThrow(
        `${name}: not an entry of an audio project`,
      )
  })
})
