// SPDX-License-Identifier: Apache-2.0
// Schema 4: the master's gentle bus compressor (docs/spec/music.md, Schema 4: master compression).
import { describe, expect, it } from 'vitest'
import {
  MusicRenderer,
  applyMusicOps,
  checkScore,
  defaultMix,
  defaultParams,
  newScore,
  parseMusicFile,
  renderScore,
  serializeText,
  type MusicDoc,
  type NoteEvent,
  type StereoBuffer,
} from '../src'
import { lossyHeadroom } from '../src/synth/lossy-headroom'
import { truePeak } from '../src/true-peak'
import { patched } from './helpers'

const SR = 44_100
const BAR = 2 // seconds: 4/4 at 120 BPM

/**
 * The Canon's shape: a lone, quiet low string for 8 bars, then four parts loud. The solo
 * sits about 11 dB below the ensemble with the compressor off.
 */
function canonLike(compression?: number): MusicDoc {
  const doc = newScore('Canon-like')
  doc.global.bpm = 120
  const parts = [
    { id: 'cello', pitches: [43, 50] },
    { id: 'v1', pitches: [74, 76] },
    { id: 'v2', pitches: [67, 69] },
    { id: 'v3', pitches: [62, 64] },
  ]
  doc.tracks = parts.map(({ id }, i) => ({
    id,
    name: id,
    kind: 'notes',
    instrument: { preset: 'stringPad', params: defaultParams('stringPad') },
    mix: defaultMix({ pan: [-0.2, -0.5, 0.25, 0.55][i]!, reverbSend: 0.3 }),
  }))
  const half = (pitch: number | null, vel?: number): NoteEvent => ({
    pitch,
    dur: { base: 2 },
    ...(vel === undefined ? {} : { vel }),
  })
  doc.sections[0]!.bars = Array.from({ length: 16 }, (_, b) => ({
    notes: Object.fromEntries(
      parts.map(({ id, pitches }) => [
        id,
        b < 8
          ? id === 'cello'
            ? pitches.map((p) => half(p, 0.5))
            : [{ pitch: null, dur: { base: 1 } }]
          : pitches.map((p) => half(p)),
      ]),
    ),
  }))
  if (compression !== undefined) doc.master.compression = compression
  return doc
}

const rmsDb = (buffer: StereoBuffer, from: number, to: number) => {
  let sum = 0
  const a = Math.round(from * SR)
  const b = Math.round(to * SR)
  for (let i = a; i < b; i++) sum += buffer.left[i]! ** 2 + buffer.right[i]! ** 2
  return 10 * Math.log10(sum / (2 * (b - a)))
}
/** dB from the quiet solo (bars 2-7) to the ensemble (bars 10-15). */
const gap = (buffer: StereoBuffer) =>
  rmsDb(buffer, 10 * BAR, 15 * BAR) - rmsDb(buffer, 2 * BAR, 7 * BAR)
const peak = (buffer: StereoBuffer) => {
  let top = 0
  for (const channel of [buffer.left, buffer.right])
    for (const x of channel) top = Math.max(top, Math.abs(x))
  return top
}
const maxDiff = (a: Float32Array, b: Float32Array) => {
  let m = 0
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]! - b[i]!))
  return m
}
const ok = (doc: MusicDoc, ops: unknown[]): MusicDoc => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.doc
}

describe('music master compression', () => {
  it('music master compression brings a quiet solo opening within 3 to 5 dB of a loud ensemble', () => {
    const off = gap(renderScore(canonLike(0)))
    expect(off).toBeGreaterThan(10)
    expect(off).toBeLessThan(12)
    // the default (no field) is on
    const on = gap(renderScore(canonLike()))
    expect(on).toBeGreaterThan(3)
    expect(on).toBeLessThan(5)
    // a smaller amount compresses less
    const half = gap(renderScore(canonLike(0.5)))
    expect(half).toBeGreaterThan(on)
    expect(half).toBeLessThan(off)
  }, 60_000)

  it('music master compression never clips with the limiter and keeps loud peaks', () => {
    const hot = canonLike()
    for (const track of hot.tracks) track.mix.gainDb = 12
    expect(peak(renderScore(hot))).toBeLessThan(1)
    for (const amount of [0, 1, 2]) expect(peak(renderScore(canonLike(amount)))).toBeLessThan(1)
    // without the limiter, the compressor never lifts a sample above −1 dBFS
    for (const gainDb of [0, 6, 12]) {
      const bare = (amount: number) => {
        const doc = canonLike(amount)
        doc.master = { ...doc.master, driveDb: 0, gainDb: 0, limiter: false }
        for (const track of doc.tracks) track.mix.gainDb = gainDb
        return peak(renderScore(doc))
      }
      expect(bare(1)).toBeLessThanOrEqual(Math.max(bare(0), 10 ** (-1 / 20)) + 1e-6)
    }
    // the loud part is levelled, not pushed up: its peak stays near the uncompressed one
    const loud = (b: StereoBuffer) => {
      const from = 9 * BAR * SR
      return peak({ ...b, left: b.left.subarray(from), right: b.right.subarray(from) })
    }
    const ratio = loud(renderScore(canonLike())) / loud(renderScore(canonLike(0)))
    expect(20 * Math.log10(ratio)).toBeLessThan(2)
  }, 60_000)

  it('music master compression renders deterministically and equals partial and incremental renders', () => {
    const doc = canonLike()
    const one = renderScore(doc)
    const two = renderScore(canonLike())
    expect(maxDiff(one.left, two.left)).toBe(0)
    expect(maxDiff(one.right, two.right)).toBe(0)
    // a part of the piece is the slice of the whole: the detector ran from the start
    const part = renderScore(doc, { from: 17, to: 19.5 })
    const s0 = 17 * SR
    expect(maxDiff(part.left, one.left.subarray(s0, s0 + part.left.length))).toBeLessThan(1e-6)
    expect(maxDiff(part.right, one.right.subarray(s0, s0 + part.right.length))).toBeLessThan(1e-6)
    // an edit in the quiet opening changes the output after it, until the detector agrees
    const renderer = new MusicRenderer()
    const first = renderer.update(doc)
    expect(maxDiff(first.left, one.left)).toBeLessThan(1e-6)
    const edited = ok(doc, [
      { op: 'setNote', section: 'a', bar: 4, note: 1, track: 'cello', pitch: 'C3' },
    ])
    const second = patched(renderer, doc, edited)
    expect(second.rendered).toBe(1)
    const fresh = renderScore(edited)
    expect(maxDiff(second.left, fresh.left)).toBeLessThan(1e-4)
    expect(maxDiff(second.right, fresh.right)).toBeLessThan(1e-4)
    // a master change changes the whole piece, and renders no segment again
    const lighter = ok(edited, [{ op: 'setMaster', compression: 0.5 }])
    expect(renderer.changes(renderer.plan(edited), renderer.plan(lighter))).toBeNull()
    const third = renderer.update(lighter)
    expect(third.stats.rendered).toBe(0)
    expect(maxDiff(third.left, renderScore(lighter).left)).toBeLessThan(1e-4)
  }, 60_000)

  it('music master compression off is bit-identical to the schema 3 chain', () => {
    const doc = canonLike(0)
    // the schema 3 master, by hand: × drive, tanh, × gain over the raw mix
    const neutral = { ...doc, master: { ...doc.master, driveDb: 0, gainDb: 0, limiter: false } }
    const raw = renderScore(neutral)
    const drive = 10 ** (doc.master.driveDb / 20)
    const gain = 10 ** (doc.master.gainDb / 20)
    const old = (x: Float32Array) =>
      Float32Array.from(x, (v) => {
        const y = v * drive
        return (doc.master.limiter ? Math.tanh(y) : y) * gain
      })
    const off = renderScore(doc)
    expect(maxDiff(off.left, old(raw.left))).toBe(0)
    expect(maxDiff(off.right, old(raw.right))).toBe(0)
    // the same in the incremental renderer, over its own mix
    const rawIncremental = new MusicRenderer().update(neutral)
    const incremental = new MusicRenderer().update(doc)
    expect(maxDiff(incremental.left, old(rawIncremental.left))).toBe(0)
    expect(maxDiff(incremental.right, old(rawIncremental.right))).toBe(0)
    // and the compressor does change the default render
    expect(maxDiff(renderScore(canonLike()).left, off.left)).toBeGreaterThan(1e-3)
  }, 60_000)

  it('music file writes compression only when it is stored', () => {
    const plain = newScore('Plain')
    const text = serializeText(plain)
    expect(text).not.toContain('compression')
    const off = ok(plain, [{ op: 'setMaster', compression: 0 }])
    const written = serializeText(off)
    expect(written).toContain('"compression": 0')
    const back = parseMusicFile(written)
    expect(back.master.compression).toBe(0)
    expect(serializeText(back)).toBe(written)
    // turning it back on stores nothing, and the file is as before
    const on = ok(off, [{ op: 'setMaster', compression: 1 }])
    expect(serializeText(on)).toBe(text)
  })

  it('music ops setMaster stores compression only when it is not the default', () => {
    const doc = ok(newScore(), [{ op: 'setMaster', compression: 0.5 }])
    expect(doc.master.compression).toBe(0.5)
    expect('compression' in ok(doc, [{ op: 'setMaster', compression: 1 }]).master).toBe(false)
    expect('failure' in applyMusicOps(doc, [{ op: 'setMaster', compression: 3 }])).toBe(true)
    const wild = newScore()
    wild.master.compression = 3
    expect(
      checkScore(wild).some(
        (issue) => issue.scope === 'master' && issue.parameter === 'compression',
      ),
    ).toBe(true)
  })

  it('a lossy export keeps its samples under -1.5 dBFS, with the limiter on or off', () => {
    const ceiling = 10 ** (-1.5 / 20)
    const quiet = 10 ** (-6 / 20)
    const left = Float32Array.from([1.05, -0.99, 0.9, quiet])
    const right = Float32Array.from([-1, 0, 0, 0])
    lossyHeadroom(left, right)
    for (const x of [...left, ...right]) expect(Math.abs(x)).toBeLessThanOrEqual(ceiling)
    expect(left[0]).toBeGreaterThan(left[2]!)
    // an export whose true peak is under the ceiling keeps its samples
    const alone = Float32Array.from([quiet, -quiet / 2])
    lossyHeadroom(alone, new Float32Array(2))
    expect([...alone]).toEqual([Math.fround(quiet), Math.fround(-quiet / 2)])
  })

  it('a lossy export keeps its true peak under -2.5 dBTP', () => {
    // a quarter of the sample rate at 45°: every sample at ±0.8, the wave between them √2 higher
    const wave = () =>
      Float32Array.from(
        { length: 4000 },
        (_, i) => 0.8 * Math.SQRT2 * Math.sin((Math.PI / 2) * i + Math.PI / 4),
      )
    const left = wave()
    const right = wave()
    expect(truePeak([left, right])).toBeGreaterThan(1)
    lossyHeadroom(left, right)
    expect(truePeak([left, right])).toBeLessThanOrEqual(10 ** (-2.5 / 20) + 1e-6)
  })
})
