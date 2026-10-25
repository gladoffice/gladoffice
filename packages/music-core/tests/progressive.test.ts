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
import type { ProgressiveRender } from '../src/synth/engine'

const SR = 16_000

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
    const full = new MusicRenderer(SR).update(doc)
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
    const full = new MusicRenderer(SR).update(doc)
    const joined = drain(new MusicRenderer(SR).progressive(doc), [5_000])
    expect(maxDiff(joined.left, full.left)).toBe(0)
    expect(maxDiff(joined.right, full.right)).toBe(0)
  }, 60_000)

  it('music progressive render from the start leaves the renderer ready to patch an edit', () => {
    const doc = piece(1)
    const renderer = new MusicRenderer(SR)
    drain(renderer.progressive(doc), [2 * SR])
    // nothing new: an update now is a patch that renders nothing
    expect(renderer.quickUpdate(doc, 0)).toBe(true)
    const edited = ok(doc, [
      { op: 'set_note', section: 'a', bar: 6, note: 2, track: 'v1', pitch: 'C6' },
    ])
    expect(renderer.quickUpdate(edited, 10 * SR)).toBe(true)
    const patched = renderer.update(edited)
    expect(patched.stats).toMatchObject({ rendered: 1, full: false })
    const fresh = new MusicRenderer(SR).update(edited)
    expect(maxDiff(patched.left, fresh.left)).toBeLessThan(1e-4)
    expect(maxDiff(patched.right, fresh.right)).toBeLessThan(1e-4)
    // a whole track's new instrument is not quick: it goes progressive
    const plucked = ok(doc, [{ op: 'set_track_instrument', track: 'low', preset: 'pluck' }])
    expect(renderer.quickUpdate(plucked, 2 * SR)).toBe(false)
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

  it('music progressive render stops once a newer render replaces it', () => {
    const doc = piece(1)
    const renderer = new MusicRenderer(SR)
    const pass = renderer.progressive(doc)
    pass.next(SR)
    renderer.update(doc)
    expect(() => pass.next(SR)).toThrow(/newer render/)
    // the update rebuilt everything: the half-done progressive state was not trusted
    const again = new MusicRenderer(SR).update(doc)
    const second = renderer.update(doc)
    expect(maxDiff(second.left, again.left)).toBe(0)
  }, 60_000)
})
