// SPDX-License-Identifier: Apache-2.0
// Stems (docs/spec/music/synthesizer.md, Stems).
import { beforeAll, describe, expect, it } from 'vitest'
import { applyMusicOps, loadLateOps, renderScore, type MusicDoc, type StereoBuffer } from '../src'
import { writeStems, type StemPart } from '../src/stem-files'
import { lossyHeadroom } from '../src/synth/lossy-headroom'
import { applyMaster } from '../src/synth/master'
import { scoreStems, stemPeak, type StemOptions } from '../src/synth/stems'
import { sample } from './helpers'

beforeAll(loadLateOps)

const SIDES = ['left', 'right'] as const

/** the largest sample of the difference, in dBFS */
function differenceDb(a: StereoBuffer, b: StereoBuffer): number {
  let most = 0
  for (const side of SIDES) {
    expect(a[side].length).toBe(b[side].length)
    for (let i = 0; i < a[side].length; i++)
      most = Math.max(most, Math.abs(a[side][i]! - b[side][i]!))
  }
  return 20 * Math.log10(most)
}

function sumOf(doc: MusicDoc, options?: StemOptions): StereoBuffer {
  const stems = scoreStems(doc, options)
  const sum = {
    left: new Float32Array(stems.length),
    right: new Float32Array(stems.length),
    sampleRate: stems.sampleRate,
  }
  for (let t = 0; t < stems.tracks.length; t++) {
    const stem = stems.render(t)
    for (const side of SIDES) {
      expect(stem[side].length).toBe(stems.length)
      for (let i = 0; i < stems.length; i++) sum[side][i] = sum[side][i]! + stem[side][i]!
    }
  }
  return sum
}

/**
 * The sample's intro and two bars of A, with what a stem has to carry: reverb sends, pans,
 * a tempo change, a section's own level and a cut of every tail.
 */
function song(): MusicDoc {
  const doc = sample()
  const a = doc.sections[1]!
  a.bars = a.bars.slice(0, 2)
  a.bars[1]!.tempo = 70
  a.cutTails = true
  a.mix = { [doc.tracks[1]!.id]: { gainDb: -5 } }
  doc.form = [doc.sections[0]!.id, a.id]
  doc.tracks.forEach((track, i) => {
    track.mix.pan = [-0.7, 0.4, 0, 0.9][i % 4]!
    track.mix.reverbSend = [0.5, 0, 0.2][i % 3]!
  })
  return doc
}

/** the song without the compressor and the limiter, its drive and level away from 0 dB */
function plain(): MusicDoc {
  const doc = song()
  Object.assign(doc.master, { compression: 0, limiter: false, driveDb: 2, gainDb: -3 })
  return doc
}

/** what the spec promises: the stems added up are the mix to within this */
const TOLERANCE_DB = -110

describe('music stems', () => {
  it('without the compressor and the limiter the stems add up to the mix', () => {
    const doc = plain()
    expect(scoreStems(doc).tracks.length).toBeGreaterThan(3)
    expect(differenceDb(sumOf(doc), renderScore(doc))).toBeLessThan(TOLERANCE_DB)
  })

  it('the stems added up and put through the master are the finished mix', () => {
    const doc = song()
    const sum = sumOf(doc)
    // the stems hold the drive and the level as plain gains: taken off, the whole master runs
    const gain = 10 ** (-(doc.master.driveDb + doc.master.gainDb) / 20)
    for (const side of SIDES)
      for (let i = 0; i < sum[side].length; i++) sum[side][i] = sum[side][i]! * gain
    applyMaster(doc.master, sum.left, sum.right, sum.sampleRate)
    // the compressor lifts quiet sound by 8 dB, the rounding with it
    expect(differenceDb(sum, renderScore(doc))).toBeLessThan(TOLERANCE_DB + 10)
  })

  it('every stem lasts as long as the mix, tail included, or up to the time asked for', () => {
    const doc = plain()
    expect(scoreStems(doc).length).toBe(renderScore(doc).left.length)
    // a stem of its own length to the end asked for, off the grid of the samples
    const part = sumOf(doc, { to: 2.50001 })
    expect(part.left.length).toBe(110_250)
    expect(differenceDb(part, renderScore(doc, { to: 2.50001 }))).toBeLessThan(TOLERANCE_DB)
  })

  it('muted tracks and those another solo silences are left out unless asked for', () => {
    const doc = plain()
    const ids = (options?: StemOptions) => scoreStems(doc, options).tracks.map((t) => t.id)
    const all = ids()
    const at = (id: string) => doc.tracks.find((t) => t.id === id)!.mix
    at(all[0]!).mute = true
    expect(ids()).toEqual(all.slice(1))
    const start = { to: 2 }
    expect(differenceDb(sumOf(doc, start), renderScore(doc, start))).toBeLessThan(TOLERANCE_DB)
    at(all[1]!).solo = true
    expect(ids()).toEqual([all[1]])
    expect(ids({ muted: true })).toEqual(all)
    expect(at(all[0]!).mute).toBe(true)
  })

  it('a track that plays nothing has no stem', () => {
    const doc = plain()
    const result = applyMusicOps(doc, [
      { op: 'addTrack', kind: 'notes', name: 'Empty', preset: 'epiano' },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(result.doc.tracks.length).toBe(doc.tracks.length + 1)
    expect(scoreStems(result.doc).tracks.map((t) => t.name)).not.toContain('Empty')
  })

  it('a track whose volume curve is silence has no stem', () => {
    const silent = (points: { bar?: number; value: number }[]) => {
      const doc = song()
      const track = 'melody'
      const op = { op: 'setTrackCurve', track, param: 'volume', section: 'a', bar: 1, toBar: 2 }
      const result = applyMusicOps(doc, [{ ...op, points }])
      if ('failure' in result) throw new Error(result.failure.error)
      return scoreStems(result.doc).tracks.some(({ id }) => id === track)
    }
    expect(silent([{ value: -60 }])).toBe(false)
    expect(silent([{ value: -60 }, { bar: 2, value: -40 }])).toBe(true)
  })

  it('a stem tells the share of it rendered', () => {
    const shares: number[] = []
    scoreStems(plain()).render(0, (share) => shares.push(share))
    expect(shares.at(-1)).toBe(1)
    expect(shares).toEqual([...shares].sort((a, b) => a - b))
  })
})

describe('music stem files', () => {
  /** three stems of one steady level each */
  const levels = (values: number[], lossy: boolean) => {
    const kept: number[][] = values.map(() => [])
    const run = writeStems({
      lossy,
      render: (i): StemPart => {
        const left = new Float32Array(64).fill(values[i]!)
        const stem = { left, right: left.slice(), sampleRate: 44_100 }
        return { ...stem, id: `t${i}`, count: values.length, peak: stemPeak(stem, false) }
      },
      keep: async (stem, i) => void kept[i]!.push(stem.left[0]!),
    })
    return run.then((done) => ({ ...done, kept }))
  }

  it('stems that fit are written once, as they are', async () => {
    const { count, gainDb, kept } = await levels([0.5, 0.25, 1], false)
    expect([count, gainDb]).toEqual([3, 0])
    expect(kept).toEqual([[0.5], [0.25], [1]])
  })

  it('a stem too loud for its file lowers every stem alike', async () => {
    const { gainDb, kept } = await levels([0.5, 2, 0.25], false)
    expect(gainDb).toBeCloseTo(-6.02, 2)
    expect(kept.map((k) => k.at(-1))).toEqual([0.25, 1, 0.125])
    // nothing more was written once one was too loud
    expect(kept[2]).toHaveLength(1)
  })

  it('a stem for a lossy file keeps its samples through the encoder headroom', async () => {
    const doc = plain()
    // a lone loud track, hotter than a lossy file takes
    doc.tracks.forEach((track, i) => (track.mix.solo = i === 0))
    doc.master.driveDb = 24
    const stems = scoreStems(doc)
    let level = 1
    const { gainDb } = await writeStems({
      lossy: true,
      render: (i) => {
        const stem = stems.render(i)
        return { ...stem, id: '', count: stems.tracks.length, peak: stemPeak(stem, true) }
      },
      keep: async (stem) => {
        const before = stem.left.slice()
        lossyHeadroom(stem.left, stem.right)
        level = 0
        before.forEach((x, k) => (level = Math.max(level, Math.abs(x - stem.left[k]!))))
      },
    })
    expect(gainDb).toBeLessThan(-1)
    expect(level).toBeLessThan(1e-6)
  })

  it('a song without a sounding track has no stems', async () => {
    const keep = async () => expect.unreachable()
    expect(await writeStems({ lossy: false, render: () => null, keep })).toEqual({
      count: 0,
      gainDb: 0,
    })
  })
})
