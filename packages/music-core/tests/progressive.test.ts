// SPDX-License-Identifier: Apache-2.0
// Progressive rendering (docs/spec/music.md, Progressive playback): chunks in time order
// that equal the full render, so playback can start after the first one.
import { describe, expect, it } from 'vitest'
import {
  MusicRenderer,
  applyMusicOps,
  defaultMix,
  defaultParams,
  newScore,
  type MusicDoc,
  type MusicOp,
  type NoteEvent,
} from '../src'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { fc } from '../../../tools/testing/properties'
import type { ProgressiveRender } from '../src/synth/engine'
import { patched } from './helpers'

const SR = 16_000
const BELOW_90_DB = 10 ** (-90 / 20)

/** Four overlapping string parts and an electric piano, 12 bars at 120 BPM: segments ring past their bars. */
function piece(compression?: number): MusicDoc {
  const doc = newScore('Progressive')
  doc.global.bpm = 120
  const parts = [
    { id: 'low', preset: 'stringPad', pitches: [43, 50, 45, 47] },
    { id: 'v1', preset: 'stringPad', pitches: [74, 76, 78, 79] },
    { id: 'v2', preset: 'pad', pitches: [67, 69, 71, 72] },
    { id: 'keys', preset: 'epiano', pitches: [86, 83, 81, 79] },
  ] as const
  doc.tracks = parts.map(({ id, preset }, i) => ({
    id,
    name: id,
    kind: 'notes',
    instrument: { preset, params: defaultParams(preset) },
    mix: defaultMix({ pan: [-0.4, 0.3, -0.1, 0.5][i]!, reverbSend: 0.35 }),
  }))
  const quarter = (pitch: number, vel = 0.8): NoteEvent => ({ pitch, dur: { base: 4 }, vel })
  doc.sections[0]!.bars = Array.from({ length: 12 }, (_, b) => ({
    notes: Object.fromEntries(
      parts.map(({ id, pitches }) => [
        id,
        pitches.map((p, k) => quarter(p + (b % 3), b < 4 && id !== 'low' ? 0.3 : 0.6 + k / 10)),
      ]),
    ),
  }))
  if (compression !== undefined) doc.master.compression = compression
  return doc
}

const maxDiff = (a: Float32Array, b: Float32Array) => {
  let top = 0
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    top = Math.max(top, Math.abs((a[i] ?? 0) - (b[i] ?? 0)))
  return top
}

/** Every chunk of a progressive render, joined; the chunk sizes cycle through `sizes`. */
function drain(pass: ProgressiveRender, sizes: number[]) {
  const left = new Float32Array(pass.length - pass.start)
  const right = new Float32Array(pass.length - pass.start)
  let expected = pass.position
  let chunks = 0
  for (
    let chunk = pass.next(sizes[0]!);
    chunk;
    chunk = pass.next(sizes[++chunks % sizes.length]!)
  ) {
    // contiguous, in time order
    expect(chunk.from).toBe(expected)
    left.set(chunk.left, chunk.from - pass.start)
    right.set(chunk.right, chunk.from - pass.start)
    expected += chunk.left.length
  }
  expect(expected).toBe(pass.length)
  expect(pass.position).toBe(pass.length)
  return { left, right, chunks }
}

const ok = (doc: MusicDoc, ops: MusicOp[]) => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}

describe('music progressive render', () => {
  it('music progressive render chunks equal the full render to the bit', () => {
    const doc = piece(1)
    // one window over the whole piece
    const full = new MusicRenderer(SR).progressive(doc).next(Infinity)!
    const pass = new MusicRenderer(SR).progressive(doc)
    expect(pass.exact).toBe(true)
    expect(pass.start).toBe(0)
    expect(pass.length).toBe(full.left.length)
    // odd sizes: chunks that end inside bars, inside notes and inside the reverb's lines
    const joined = drain(pass, [SR, 3_001, 2 * SR + 17, 977, 4 * SR])
    expect(joined.chunks).toBeGreaterThan(4)
    expect(maxDiff(joined.left, full.left)).toBe(0)
    expect(maxDiff(joined.right, full.right)).toBe(0)
    expect(pass.rendered).toBeGreaterThan(0)
    expect(pass.next(SR)).toBeNull()
  }, 60_000)

  it('music progressive render with the compressor off equals the full render', () => {
    const doc = piece(0)
    const full = new MusicRenderer(SR).progressive(doc).next(Infinity)!
    const joined = drain(new MusicRenderer(SR).progressive(doc), [5_000])
    expect(maxDiff(joined.left, full.left)).toBe(0)
    expect(maxDiff(joined.right, full.right)).toBe(0)
  }, 60_000)

  it('music renderer finds the spans an edit changes, and renders only those', () => {
    const doc = piece(1)
    const renderer = new MusicRenderer(SR)
    const spans = (after: MusicDoc) => renderer.changes(renderer.plan(doc), renderer.plan(after))
    expect(spans(piece(1))).toEqual([])
    const edited = ok(doc, [
      { op: 'setNote', section: 'a', bar: 2, note: 2, track: 'v1', pitch: 'C6' },
    ])
    const once = patched(renderer, doc, edited)
    expect(once.rendered).toBe(1)
    // from the bar on, until its sound and the reverb's are gone
    expect(once.spans).toHaveLength(1)
    expect(once.spans[0]![0]).toBe(2 * SR)
    expect(once.spans[0]![1]).toBeLessThan(14 * SR)
    const fresh = new MusicRenderer(SR).update(edited)
    expect(maxDiff(once.left, fresh.left)).toBeLessThan(BELOW_90_DB)
    expect(maxDiff(once.right, fresh.right)).toBeLessThan(BELOW_90_DB)
    // two places far apart are two spans; what sounds the same as before is none
    const far = structuredClone(doc)
    far.sections[0]!.bars[0]!.notes.keys = []
    far.sections[0]!.bars[11]!.notes.keys = []
    doc.master.reverb.decay = far.master.reverb.decay = 0.3
    expect(spans(far)).toHaveLength(2)
    // a setting of the whole piece changes all of it
    expect(spans(ok(doc, [{ op: 'setGlobal', bpm: 121 }]))).toBeNull()
    expect(spans(ok(doc, [{ op: 'setMaster', gainDb: -3 }]))).toBeNull()
  }, 60_000)

  it('music render in windows equals the whole render for any windows, place and edit', async () => {
    const rate = 8_000
    const doc = piece(1)
    const whole = new MusicRenderer(rate).progressive(doc).next(Infinity)!
    const total = whole.left.length
    const renderer = new MusicRenderer(rate)
    const at = fc.integer({ min: 0, max: total - 1 })
    await fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 4 * rate }), { minLength: 1, maxLength: 5 }),
        at,
        at,
        (sizes, a, b) => {
          const [from, to] = [Math.min(a, b), Math.max(a, b) + 1]
          const pass = renderer.progressive(doc, from, to)
          let expected = pass.start
          for (let k = 0, chunk; (chunk = pass.next(sizes[k++ % sizes.length]! + 500));) {
            expect(chunk.from).toBe(expected)
            expected += chunk.left.length
            const same = whole.left.subarray(chunk.from, expected)
            const limit = pass.exact ? 0 : BELOW_90_DB
            expect(maxDiff(chunk.left, same)).toBeLessThanOrEqual(limit)
          }
          expect(expected).toBe(to)
        },
      ),
      { numRuns: 25 },
    )
    const tracks = fc.constantFrom('low', 'v1', 'v2', 'keys')
    await fc.assert(
      fc.property(tracks, fc.integer({ min: 0, max: 11 }), fc.boolean(), (track, bar, silent) => {
        const edited = structuredClone(doc)
        const { notes } = edited.sections[0]!.bars[bar]!
        if (silent) notes[track] = []
        else notes[track] = [{ pitch: 60, dur: { base: 1 }, vel: 1 }]
        // the last bar's tail is the length of the piece
        if (!renderer.changes(renderer.plan(doc), renderer.plan(edited))) return
        const fresh = new MusicRenderer(rate).update(edited)
        expect(maxDiff(patched(renderer, doc, edited).left, fresh.left)).toBeLessThan(BELOW_90_DB)
      }),
      { numRuns: 15 },
    )
  }, 120_000)

  it('music renderer holds no more for a 24-minute piece than a budget', () => {
    setFlagsFromString('--expose-gc')
    const collect = runInNewContext('gc') as () => void
    const doc = piece(1)
    doc.global.bpm = 60
    const bars = doc.sections[0]!.bars
    // no bar equals another, so none is rendered once for all
    doc.sections[0]!.bars = Array.from({ length: 360 }, (_, b) => {
      const bar = structuredClone(bars[b % 12]!)
      for (const notes of Object.values(bar.notes))
        for (const note of notes) note.vel = 0.3 + b / 1000
      return bar
    })
    collect()
    const before = process.memoryUsage().arrayBuffers
    const pass = new MusicRenderer(SR).progressive(doc)
    expect(pass.length / SR).toBeGreaterThan(24 * 60)
    let most = 0
    while (pass.next(8 * SR)) {
      collect()
      most = Math.max(most, process.memoryUsage().arrayBuffers - before)
    }
    // at this rate buffers as long as the piece and every segment took over 1,000 MB
    expect(most / 1e6).toBeLessThan(330)
  }, 120_000)

  it('a long piece with its tracks muted renders nothing and reuses nothing', () => {
    const doc = piece(1)
    doc.global.bpm = 60
    const bars = doc.sections[0]!.bars
    doc.sections[0]!.bars = Array.from({ length: 160 }, (_, b) => structuredClone(bars[b % 12]!))
    for (const track of doc.tracks) track.mix.mute = true
    expect(new MusicRenderer(8_000).update(doc).stats).toMatchObject({ rendered: 0, reused: 0 })
  }, 60_000)

  it('music progressive render from a later place matches the full render below -90 dB', () => {
    const doc = piece(1)
    const full = new MusicRenderer(SR).update(doc)
    const renderer = new MusicRenderer(SR)
    const from = 14 * SR
    const pass = renderer.progressive(doc, from)
    expect(pass.exact).toBe(false)
    expect(pass.start).toBe(from)
    // the first chunk starts where playback wants it, and needs only the bars around it
    const first = pass.next(SR)!
    expect(first.from).toBe(from)
    expect(pass.rendered).toBeLessThan(4 * 12)
    const rest = drain(pass, [SR])
    const tail = full.left.subarray(from + SR)
    expect(maxDiff(rest.left.subarray(SR), tail)).toBeLessThan(10 ** (-90 / 20))
    expect(maxDiff(first.left, full.left.subarray(from, from + SR))).toBeLessThan(10 ** (-90 / 20))
    expect(maxDiff(first.right, full.right.subarray(from, from + SR))).toBeLessThan(
      10 ** (-90 / 20),
    )
    // a place within the warm-up of the start renders exactly from the start
    expect(renderer.progressive(doc, SR).exact).toBe(true)
  }, 60_000)

  it('music renders of one renderer do not disturb each other', () => {
    const doc = piece(1)
    const renderer = new MusicRenderer(SR)
    const pass = renderer.progressive(doc)
    const first = pass.next(SR)!
    const other = structuredClone(doc)
    other.tracks[0]!.mix.mute = true
    renderer.update(other)
    const full = new MusicRenderer(SR).update(doc)
    expect(maxDiff(first.left, full.left.subarray(0, SR))).toBe(0)
    expect(maxDiff(pass.next(SR)!.left, full.left.subarray(SR, 2 * SR))).toBe(0)
  }, 60_000)
})
