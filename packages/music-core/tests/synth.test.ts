// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { MusicRenderer, applyMusicOps, encodeWav, renderScore, type MusicDoc } from '../src'
import { sample } from './helpers'

/** A short score: the sample's intro and first A bars. */
function short(): MusicDoc {
  const doc = sample()
  const result = applyMusicOps(doc, [{ op: 'set_form', form: ['intro'] }])
  if ('failure' in result) throw new Error('rejected')
  const a = result.doc.sections[1]!
  result.doc.sections[0]!.bars.push(...a.bars.slice(0, 2).map((b) => structuredClone(b)))
  return result.doc
}

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
const maxDiff = (a: Float32Array, b: Float32Array) => {
  let m = 0
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]! - b[i]!))
  return m
}

describe('music synth', () => {
  it('music synth renders deterministically for the same score and seed', () => {
    const one = renderScore(short())
    const two = renderScore(short())
    expect(one.left.length).toBeGreaterThan(44_100 * 4)
    expect(maxDiff(one.left, two.left)).toBe(0)
    expect(maxDiff(one.right, two.right)).toBe(0)
    expect(peak(one.left)).toBeGreaterThan(0.05)
    const other = short()
    other.seed = 8
    expect(maxDiff(renderScore(other).left, one.left)).toBeGreaterThan(1e-4)
  })

  it('music synth partial render equals the matching slice of a full render', () => {
    const whole = renderScore(short())
    const part = renderScore(short(), { from: 3, to: 5.5 })
    const s0 = 3 * 44_100
    expect(part.left.length).toBe(2.5 * 44_100)
    expect(maxDiff(part.left, whole.left.subarray(s0, s0 + part.left.length))).toBeLessThan(1e-5)
    expect(maxDiff(part.right, whole.right.subarray(s0, s0 + part.right.length))).toBeLessThan(1e-5)
  })

  it('music synth keeps the sample peak below 0 dBFS and lasts the reference length', () => {
    const { left, right, sampleRate } = renderScore(sample())
    const seconds = left.length / sampleRate
    // the reference render is 114 beats at 96 BPM (71.25 s); within one beat
    expect(Math.abs(seconds - 71.25)).toBeLessThan(0.625)
    const top = Math.max(peak(left), peak(right))
    expect(top).toBeLessThan(1)
    expect(top).toBeGreaterThan(0.5)
  }, 60_000)

  it('music renderer re-renders only the changed track and bar', () => {
    const renderer = new MusicRenderer()
    const doc = short()
    const first = renderer.update(doc)
    expect(first.stats.full).toBe(true)
    const edited = applyMusicOps(doc, [
      { op: 'set_note', section: 'intro', bar: 3, note: 1, pitch: 'A5' },
    ])
    if ('failure' in edited) throw new Error('rejected')
    const second = renderer.update(edited.doc)
    expect(second.stats).toMatchObject({ rendered: 1, full: false })
    expect(second.stats.changed).not.toBeNull()
    // the incremental result equals a fresh render of the edited score
    const fresh = renderScore(edited.doc)
    expect(maxDiff(second.left, fresh.left)).toBeLessThan(1e-4)
    // a mix change renders nothing new
    const muted = applyMusicOps(edited.doc, [{ op: 'set_track_mix', track: 'pad', mute: true }])
    if ('failure' in muted) throw new Error('rejected')
    const third = renderer.update(muted.doc)
    expect(third.stats).toMatchObject({ rendered: 0, full: false })
    expect(maxDiff(third.left, renderScore(muted.doc).left)).toBeLessThan(1e-4)
  })
})

describe('music section mix', () => {
  const apply = (doc: MusicDoc, ops: unknown[]) => {
    const result = applyMusicOps(doc, ops)
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    return result.doc
  }
  it('a section mix mutes or lowers a track in that section only', () => {
    const doc = short()
    // two sections: the intro's two bars, then two bars of A
    const split = apply(doc, [
      { op: 'add_section', name: 'Next', bars: 2 },
      { op: 'set_form', form: ['intro', 'next'] },
    ])
    split.sections.find((s) => s.id === 'next')!.bars = split.sections[0]!.bars.splice(2)
    // muting the pad in the second section sounds as silencing its pattern there
    const muted = renderScore(
      apply(split, [{ op: 'set_section_mix', section: 'next', track: 'pad', mute: true }]),
    )
    const silenced = renderScore(
      apply(split, [{ op: 'set_track_pattern', track: 'pad', section: 'next', pattern: null }]),
    )
    // (the muted render can be longer by the pad's silent ring-out)
    const n = Math.min(muted.left.length, silenced.left.length)
    expect(maxDiff(muted.left.subarray(0, n), silenced.left.subarray(0, n))).toBeLessThan(1e-6)
    // a lower level changes nothing before the section starts, and the sound after it
    const plain = renderScore(split)
    const lower = apply(split, [
      { op: 'set_section_mix', section: 'next', track: 'melody', gainDb: -12 },
    ])
    const quieter = renderScore(lower)
    expect(maxDiff(quieter.left.slice(0, 1000), plain.left.slice(0, 1000))).toBe(0)
    expect(maxDiff(quieter.left, plain.left)).toBeGreaterThan(1e-4)
    // the incremental renderer gives the same, rendering nothing new for a mix change
    const renderer = new MusicRenderer()
    renderer.update(split)
    const updated = renderer.update(lower)
    expect(updated.stats).toMatchObject({ rendered: 0 })
    expect(maxDiff(updated.left, quieter.left)).toBeLessThan(1e-4)
  })
})

describe('music wav', () => {
  it('music wav encodes 16-bit and 24-bit headers correctly', () => {
    const left = new Float32Array([0, 1, -1, 0.5])
    const right = new Float32Array([0, -0.5, 2, 0])
    for (const bits of [16, 24] as const) {
      const wav = encodeWav([left, right], 44_100, bits)
      const view = new DataView(wav.buffer)
      const text = (at: number) => String.fromCharCode(...wav.subarray(at, at + 4))
      const bytes = bits / 8
      expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
      expect(view.getUint32(4, true)).toBe(36 + 4 * 2 * bytes)
      expect(view.getUint16(20, true)).toBe(1)
      expect(view.getUint16(22, true)).toBe(2)
      expect(view.getUint32(24, true)).toBe(44_100)
      expect(view.getUint32(28, true)).toBe(44_100 * 2 * bytes)
      expect(view.getUint16(32, true)).toBe(2 * bytes)
      expect(view.getUint16(34, true)).toBe(bits)
      expect(view.getUint32(40, true)).toBe(4 * 2 * bytes)
      expect(wav.length).toBe(44 + 4 * 2 * bytes)
    }
    const wav16 = new DataView(encodeWav([left, right], 44_100, 16).buffer)
    expect([wav16.getInt16(48, true), wav16.getInt16(50, true), wav16.getInt16(54, true)]).toEqual([
      32767, -16383, 32767,
    ])
    const wav24 = encodeWav([left], 8000, 24)
    expect([...wav24.subarray(47, 50)]).toEqual([0xff, 0xff, 0x7f])
  })
})
