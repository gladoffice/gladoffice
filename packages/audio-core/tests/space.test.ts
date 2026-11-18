// SPDX-License-Identifier: Apache-2.0
// Reverb and echo (docs/spec/audio.md, More effects › Reverb and echo).
import { describe, expect, it } from 'vitest'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { echo, reverb } from '../src/space'
import { rms, sine } from './helpers'

const RATE = 8000

/** `seconds` of silence with one full-scale click at `at` frames, on two channels */
function impulse(seconds: number, at = 0): Float32Array[] {
  const left = new Float32Array(seconds * RATE)
  left[at] = 1
  return [left, left.slice()]
}

describe('reverb and echo', () => {
  it('reverb leaves a tail after a click that a bigger room makes longer, and 0 % mix leaves the sound', () => {
    const settings = { roomSize: 0.3, damping: 0.5, mix: 0.5 }
    const [small] = reverb(impulse(3), RATE, settings)
    const [large, right] = reverb(impulse(3), RATE, { ...settings, roomSize: 1 })
    // a second later the large room still rings, louder than the small one
    expect(rms(large!, RATE, 1.5 * RATE)).toBeGreaterThan(0)
    expect(rms(large!, RATE, 1.5 * RATE)).toBeGreaterThan(4 * rms(small!, RATE, 1.5 * RATE))
    // the right channel's delays differ a little: the tail is wide, not mono
    expect(
      rms(
        right!.map((v, i) => v - large![i]!),
        0,
        RATE,
      ),
    ).toBeGreaterThan(0)
    const tone = sine(440, 1, RATE)
    const [dry] = reverb([tone.slice(), tone.slice()], RATE, { ...settings, mix: 0 })
    expect([...dry!]).toEqual([...tone])
  })

  it('echo repeats the sound after the delay, each repeat quieter by the decay', () => {
    const [out] = echo(impulse(2), RATE, { delay: 0.25, decay: 0.5 })
    expect(out![0]).toBe(1)
    expect(out![RATE / 4]).toBeCloseTo(0.5, 6)
    expect(out![RATE / 2]).toBeCloseTo(0.25, 6)
    expect(out![RATE / 4 + 1]).toBe(0)
  })

  it('reverb and echo ops run on the range as one undo step', async () => {
    const [left, right] = impulse(4, RATE)
    const doc = AudioDoc.fromChannels([left!, right!], RATE, 'Voice')
    const result = await applyAudioOps(doc, [
      { op: 'reverb', from: 0, to: 3, roomSize: 80, mix: 40 },
      { op: 'echo', from: 3, delay: 0.5, decay: 50 },
    ])
    expect('failure' in result ? result.failure : null).toBeNull()
    if ('failure' in result) return
    expect(result.summary[0]).toMatch(/^reverb 80 % room on 0–3 s of Voice/)
    expect(result.summary[1]).toMatch(/^echo every 0.5 s on 3–4 s/)
    const [out] = doc.renderTrack(doc.tracks[0]!.id, 0, doc.length)
    expect(rms(out!, 1.2 * RATE, 2 * RATE)).toBeGreaterThan(0)
    expect(doc.undo()).toBe(true)
    expect(doc.canUndo).toBe(false)
  })
})
