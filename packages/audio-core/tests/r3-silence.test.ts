// SPDX-License-Identifier: Apache-2.0
// A silent clip is one clip of any length, never expanded into blocks (docs/format/gladaudio.md,
// Clips): a day of silence at the highest rate opens as one clip per track, mixes as zeros and
// saves back as it came.
import { describe, expect, it } from 'vitest'
import { AudioDoc, isSilent, renderClips, silentClips } from '../src/model'
import { mix } from '../src/mix'
import { peaks } from '../src/peaks'
import { decodeProject, readProject, writeProject } from '../src/project'
import { imported, jsonOf } from './project-helpers'

const HIGH = 768_000
const DAY = 86_400 * HIGH
const INFO = { bits: 16 as const }

describe('silent clips', () => {
  it('a 24 h silent clip at 768 kHz is one clip', () => {
    const clips = silentClips(0, DAY)
    expect(clips).toHaveLength(1)
    expect(clips[0]).toMatchObject({ at: 0, length: DAY })
    expect(isSilent(clips[0]!.source)).toBe(true)
    expect(silentClips(5, 0)).toEqual([])
  })

  it('each silence has a source of its own', () => {
    const [a] = silentClips(0, 10)
    const [b] = silentClips(0, 10)
    expect(a!.source).not.toBe(b!.source)
    expect(isSilent(a!.source) && isSilent(b!.source)).toBe(true)
  })

  it('a project of 64 tracks of a 24 h silence at 768 kHz opens with 64 clips and round-trips', async () => {
    const tracks = Array.from({ length: 64 }, (_, i) =>
      AudioDoc.newTrack(`T${i + 1}`, silentClips(0, DAY), `t${i + 1}`),
    )
    const doc = new AudioDoc(HIGH, 1, tracks)
    const entries = await writeProject(doc, INFO)
    const { doc: opened } = await decodeProject(await readProject(entries))
    expect(opened.tracks).toHaveLength(64)
    expect(opened.tracks.reduce((n, t) => n + t.clips.length, 0)).toBe(64)
    expect(opened.length).toBe(DAY)
    // a range across it mixes as zeros
    const part = mix(opened, DAY / 2 - 100, DAY / 2 + 100)
    expect(part[0]).toHaveLength(200)
    expect(part[0]!.every((x) => x === 0)).toBe(true)
    // saved again, the same clips
    const again = JSON.parse(jsonOf(await writeProject(opened, INFO))) as {
      tracks: { clips: { at: number; length: number; src?: string }[] }[]
    }
    expect(again.tracks.map((t) => t.clips)).toEqual(
      Array.from({ length: 64 }, () => [expect.objectContaining({ at: 0, length: DAY })]),
    )
    expect(again.tracks.every((t) => t.clips.every((c) => c.src === undefined))).toBe(true)
  })

  it('a silence cut and moved stays silent, also past where a shared buffer would end', () => {
    const doc = new AudioDoc(HIGH, 2, [AudioDoc.newTrack('A', silentClips(0, 10 * HIGH))])
    const id = doc.tracks[0]!.id
    doc.split(id, 7 * HIGH)
    const late = doc.tracks[0]!.clips.find((c) => c.at === 7 * HIGH)!
    expect(late.offset).toBe(7 * HIGH)
    const out = renderClips(doc.tracks[0]!.clips, 2, 7 * HIGH - 10, 7 * HIGH + 10)
    expect(out.every((c) => c.length === 20 && c.every((x) => x === 0))).toBe(true)
  })

  it('peaks read a silence as zero beside a sound', () => {
    const tone = imported(0.01, 440, 'tone.wav', HIGH)
    const length = tone.channels[0]!.length
    const clips = [
      ...silentClips(0, 4 * HIGH),
      { source: tone.channels, offset: 0, length, at: 4 * HIGH },
    ]
    const out = peaks(clips, 0, 4 * HIGH + length, 4)
    expect([...out.subarray(0, 6)]).toEqual([0, 0, 0, 0, 0, 0])
    expect(out[6]).toBeLessThanOrEqual(0)
    expect(out[7]).toBeGreaterThan(0)
  })
})
