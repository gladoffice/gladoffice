// SPDX-License-Identifier: Apache-2.0
// The gate: a real silence before a lock-up (docs/spec/audio.md, AI › Length, gaps and the
// loudness ceiling).
import { describe, expect, it } from 'vitest'
import { mix } from '../src/mix'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { peak, sine } from './helpers'

const RATE = 8000
const f = (s: number) => Math.round(s * RATE)

async function film() {
  const music = sine(220, 4, RATE, 0.5)
  const doc = AudioDoc.fromChannels([music, music.slice()], RATE, 'Music')
  const sfx = new Float32Array(f(4)).fill(0.25)
  const result = await applyAudioOps(doc, [{ op: 'addTrack', name: 'Sfx', file: 'sfx.wav' }], {
    load: async () => [sfx, sfx],
  })
  if ('failure' in result) throw new Error(result.failure.error)
  return doc
}

async function run(doc: AudioDoc, ops: unknown[]) {
  const result = await applyAudioOps(doc, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result
}

describe('gate', () => {
  it('gate silences every track between from and to with a fall before and full level at to', async () => {
    const doc = await film()
    await run(doc, [{ op: 'gate', from: 2, to: 2.5 }])
    expect(doc.length).toBe(f(4))
    const out = mix(doc)[0]!
    // digital silence inside the gap
    expect(peak(out, f(2), f(2.5))).toBe(0)
    // the fall: 30 ms before from it is still near full, halfway it is about half
    expect(peak(out, f(1.9), f(1.96))).toBeGreaterThan(0.7)
    const sfx = doc.renderTrack('t2', f(1.985), f(1.985) + 1)[0]![0]!
    expect(sfx).toBeGreaterThan(0.08)
    expect(sfx).toBeLessThan(0.17)
    // full level from the first sample at to
    expect(doc.renderTrack('t2', f(2.5), f(2.5) + 1)[0]![0]).toBeCloseTo(0.25, 6)
    expect(peak(out, f(2.5), f(3))).toBeGreaterThan(0.7)
    expect(doc.canUndo).toBe(true)
  })

  it('gate on one track leaves the others and keeps the length', async () => {
    const doc = await film()
    const result = await run(doc, [{ op: 'gate', track: 't2', from: 1, to: 4, fadeMs: 0 }])
    expect(result.summary[0]).toContain('Sfx (t2)')
    expect(doc.trackEnd('t2')).toBe(f(4))
    expect(peak(doc.renderTrack('t2', f(1), f(4))[0]!)).toBe(0)
    expect(doc.renderTrack('t2', f(1) - 1, f(1))[0]![0]).toBeCloseTo(0.25, 6)
    expect(peak(doc.renderTrack('t1', f(2), f(3))[0]!)).toBeCloseTo(0.5, 2)
    // a to past every end gates up to the end; from at or after to is refused
    await run(doc, [{ op: 'gate', from: 3.5, to: 9 }])
    expect(doc.length).toBe(f(4))
    const bad = await applyAudioOps(doc, [{ op: 'gate', from: 2, to: 2 }])
    expect('failure' in bad && bad.failure.reason).toBe('out_of_range')
  })

  it('gate riseMs brings the level back gradually', async () => {
    const doc = await film()
    await run(doc, [{ op: 'gate', track: 't2', from: 1, to: 2, fadeMs: 0, riseMs: 100 }])
    const sfx = doc.renderTrack('t2', f(2), f(2.2))[0]!
    expect(sfx[0]).toBe(0)
    expect(sfx[f(0.05)]).toBeGreaterThan(0.1)
    expect(sfx[f(0.05)]).toBeLessThan(0.15)
    expect(sfx[f(0.1)]).toBeCloseTo(0.25, 6)
  })
})
