// SPDX-License-Identifier: Apache-2.0
// The .gladaudio limits (docs/format/gladaudio.md, Limits and Security): what is refused
// before anything is inflated past its claim or decoded.
import { describe, expect, it, vi } from 'vitest'
import { AudioDoc } from '../src/model'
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
