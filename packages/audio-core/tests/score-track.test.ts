// SPDX-License-Identifier: Apache-2.0
// Score tracks (docs/spec/audio.md): a `.gladmusic` among a project's sounds, rendered when it
// opens, and a sound put in another's place.
import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { newScore, renderScore } from '@gladoffice/music-core'
import { serialize } from '@gladoffice/music-core/file'
import { AudioDoc, mix, type Channels } from '../src/index'
import { describeAudio } from '../src/inspect'
import { applyAudioOps } from '../src/ops'
import { decodeProject, readProject, SourceUnavailableError, writeProject } from '../src/project'
import { isScoreBytes } from '../src/score-bytes'
import { isScore, readScore, scoreSound } from '../src/score-source'
import { keepImported } from '../src/source-keep'
import { jsonOf } from './project-helpers'

const RATE = 44100
const INFO = { bits: 16 as const }

/** a one-bar song, louder or softer by `gainDb`, longer by `bars` */
function song(gainDb = 0, bars = 1): Uint8Array {
  const doc = newScore('Cue')
  const [section] = doc.sections
  section!.bars = section!.bars.slice(0, bars)
  section!.bars[0]!.notes.melody = [{ pitch: 60, dur: { base: 1 } }]
  for (const track of doc.tracks) track.mix.gainDb += gainDb
  return serialize(doc)
}
const render = async (bytes: Uint8Array) => scoreSound(renderScore(await readScore(bytes)))

async function loaded(bytes: Uint8Array, name = 'cue.gladmusic'): Promise<Channels> {
  const { channels, sampleRate } = await render(bytes)
  return keepImported(channels, {
    bytes,
    rate: sampleRate,
    channels: 2,
    frames: channels[0]!.length,
    name,
  })
}
async function withScore(bytes = song()) {
  const channels = await loaded(bytes)
  const doc = new AudioDoc(RATE, 2, [
    AudioDoc.newTrack('Voice', [
      { source: [new Float32Array(RATE), new Float32Array(RATE)], offset: 0, length: RATE, at: 0 },
    ]),
  ])
  doc.addTrack('Cue', [{ source: channels, offset: 0, length: channels[0]!.length, at: RATE }])
  return { doc, channels }
}

describe('score tracks', () => {
  it('a project keeps the score itself and plays it again when it opens', async () => {
    const bytes = song()
    const { doc } = await withScore(bytes)
    const entries = await writeProject(doc, INFO)
    const [file] = [...entries.keys()].filter((name) => name.endsWith('.gladmusic'))
    expect(entries.get(file!)).toEqual(bytes)
    expect(jsonOf(entries)).toContain('"minor": 3')
    const pkg = await readProject(entries)
    const { doc: again, warnings } = await decodeProject(pkg, { score: render })
    expect(warnings).toEqual([])
    expect(isScore(again.tracks[1]!.clips[0]!.source)).toBe(true)
    expect(mix(again)).toEqual(mix(doc))
    expect(await writeProject(again, INFO)).toEqual(entries)
    await expect(decodeProject(pkg)).rejects.toThrow(SourceUnavailableError)
  })

  it('a project without a score stays at the minor it had', async () => {
    const { doc } = await withScore()
    doc.removeTrack('t2')
    expect(jsonOf(await writeProject(doc, INFO))).not.toContain('"minor"')
  })

  it('a reading names the score a clip plays', async () => {
    const { doc } = await withScore()
    const [voice, cue] = describeAudio(doc).tracks
    expect(voice!.clips[0]!.score).toBeUndefined()
    expect(cue!.clips[0]!.score).toBe('cue.gladmusic')
  })

  it('replaceSound puts the changed score in every clip that plays it, where and as each was cut', async () => {
    const { doc, channels } = await withScore()
    const full = channels[0]!.length
    // a second clip of its first half second, with a fade, after the whole one
    doc.commit(
      doc.tracks.map((t) =>
        t.id === 't2'
          ? {
              ...t,
              clips: [
                ...t.clips,
                {
                  source: channels,
                  offset: 0,
                  length: RATE / 2,
                  at: 10 * RATE,
                  fadeOut: { length: 100 },
                },
              ],
            }
          : t,
      ),
    )
    const longer = await loaded(song(-6, 2))
    const result = await applyAudioOps(
      doc,
      [{ op: 'replaceSound', track: 't2', at: 1.5, file: 'cue.gladmusic' }],
      { load: async () => longer },
    )
    expect(result).not.toHaveProperty('failure')
    const [whole, part] = doc.track('t2').clips
    expect(longer[0]!.length).toBeGreaterThan(full)
    expect(whole).toMatchObject({ at: RATE, offset: 0, length: longer[0]!.length })
    expect(part).toMatchObject({ at: 10 * RATE, length: RATE / 2, fadeOut: { length: 100 } })
    expect(whole!.source).toBe(longer)
    expect(part!.source).toBe(longer)
    doc.undo()
    expect(doc.track('t2').clips[0]!.source).toBe(channels)
  })

  it('a clip past the end of a shorter sound goes, one that crosses it is cut', () => {
    const old: Channels = [new Float32Array(100)]
    const doc = new AudioDoc(RATE, 1, [
      AudioDoc.newTrack('A', [
        { source: old, offset: 0, length: 40, at: 0 },
        { source: old, offset: 40, length: 30, at: 40 },
        { source: old, offset: 80, length: 20, at: 80, fadeOut: { length: 20 } },
      ]),
    ])
    doc.replaceSource(old, [new Float32Array(50)])
    expect(doc.tracks[0]!.clips.map((c) => [c.at, c.offset, c.length])).toEqual([
      [0, 0, 40],
      [40, 40, 10],
    ])
  })

  it('a song imported twice is one sound, before the project is saved as after', async () => {
    const { doc, channels } = await withScore()
    const twin = await loaded(song())
    doc.addTrack('Again', [{ source: twin, offset: 0, length: twin[0]!.length, at: 0 }])
    const next = await loaded(song(-6))
    doc.replaceSource(channels, next)
    expect(doc.tracks.slice(1).map((t) => t.clips[0]!.source)).toEqual([next, next])
    expect(doc.tracks[1]!.clips[0]!.source).toBe(doc.tracks[2]!.clips[0]!.source)
  })

  it('a copy pasted after its song moved on is a song of its own', async () => {
    const { doc, channels } = await withScore()
    const copy = doc.copy('t2', RATE, doc.trackEnd('t2'))
    const next = await loaded(song(-6))
    doc.replaceSource(channels, next)
    doc.paste('t1', 0, copy)
    const pasted = doc.track('t1').clips.find((c) => isScore(c.source))!.source
    expect(pasted).not.toBe(channels)
    expect(pasted[0]).toBe(channels[0])
    const last = await loaded(song(-12))
    doc.replaceSource(next, last)
    expect(doc.track('t1').clips.some((c) => c.source === pasted)).toBe(true)
    expect(doc.track('t2').clips[0]!.source).toBe(last)

    // an undo makes the copy of the newer one the odd one out
    const other = await withScore()
    other.doc.replaceSource(other.channels, next)
    const newer = other.doc.copy('t2', RATE, other.doc.trackEnd('t2'))
    other.doc.undo()
    other.doc.paste('t1', 0, newer)
    expect(other.doc.track('t1').clips.some((c) => c.source === next)).toBe(false)
  })

  it('a song cut and pasted is still that song', async () => {
    const { doc, channels } = await withScore()
    const next = await loaded(song(-6))
    doc.replaceSource(channels, next)
    doc.paste('t1', 0, doc.cut('t2', RATE, doc.trackEnd('t2')))
    expect(doc.track('t1').clips.some((c) => c.source === next)).toBe(true)
  })

  it('fades fit a sound that comes back shorter, so the project can be saved', async () => {
    const long = [new Float32Array(6 * RATE)]
    const fade = { length: RATE, curve: 'linear' as const }
    const doc = new AudioDoc(RATE, 1, [
      AudioDoc.newTrack('Take', [
        { source: long, offset: 0, length: 6 * RATE, at: 0, fadeIn: fade, fadeOut: fade },
      ]),
    ])
    doc.replaceSource(long, [new Float32Array(RATE * 1.5)])
    const [clip] = doc.tracks[0]!.clips
    expect(clip!.fadeIn!.length + clip!.fadeOut!.length).toBe(clip!.length)
    await writeProject(doc, INFO)
  })

  it('a packaged song zipped again by another program is still a song', () => {
    const zip = zipSync({ 'samples/a.wav': new Uint8Array(4), 'score.gladmusic': song() })
    expect(isScoreBytes(zip)).toBe(true)
    expect(isScoreBytes(zipSync({ 'a.txt': new Uint8Array(4) }))).toBe(false)
  })
})
