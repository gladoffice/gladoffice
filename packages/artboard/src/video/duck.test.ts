// SPDX-License-Identifier: Apache-2.0
// Music ducking under the voice (docs/spec/video.md, 4, Ducking): the envelope, the clip's
// fields as a file keeps them, and the export mix following the envelope.
import { describe, expect, it } from 'vitest'
import type { AudioClip } from '../types'
import { RATE, framesIn, mixWindow } from '../export/video/audio-mix'
import type { PlannedSound } from '../export/video/audio-plan'
import { duckEnvelope, duckGain, fitDuck } from './duck'
import { sanitizeAudio } from './model'

const clip = (over: Partial<AudioClip>): AudioClip => ({
  id: 'c',
  track: 'music',
  src: 'chime',
  name: 'Clip',
  start: 0,
  duration: 10_000,
  ...over,
})
const music = clip({ id: 'm', duck: { amount: 12, attack: 100, release: 400 } })
const voice = (start: number, duration: number) =>
  clip({ id: `v${start}`, track: 'voice', start, duration })
const db = (g: number) => 20 * Math.log10(g)

describe('ducking', () => {
  it('a music clip with no duck setting ducks by the defaults', () => {
    const bed = clip({})
    expect(duckEnvelope(bed, [bed, voice(2000, 1000)])).toEqual([
      [1850, 1],
      [2000, 10 ** (-12 / 20)],
      [3000, 10 ** (-12 / 20)],
      [3400, 1],
    ])
  })

  it('duck false never ducks and an object keeps its numbers', () => {
    const voices = [voice(2000, 1000)]
    expect(duckEnvelope(clip({ duck: false }), voices)).toEqual([])
    expect(duckEnvelope(clip({ duck: { amount: 6, attack: 20, release: 50 } }), voices)).toEqual([
      [1980, 1],
      [2000, 10 ** (-6 / 20)],
      [3000, 10 ** (-6 / 20)],
      [3050, 1],
    ])
  })

  it('a film with no voice clip is mixed as before', () => {
    const bed = clip({})
    const points = duckEnvelope(bed, [bed, clip({ track: 'sfx' })])
    expect(points).toEqual([])
    expect(duckGain(points, 2500)).toBe(1)
  })

  it('the music is down by amount during the voice and back after release', () => {
    const points = duckEnvelope(music, [music, voice(2000, 1000)])
    expect(points).toEqual([
      [1900, 1],
      [2000, 10 ** (-12 / 20)],
      [3000, 10 ** (-12 / 20)],
      [3400, 1],
    ])
    expect(duckGain(points, 1000)).toBe(1)
    expect(db(duckGain(points, 2500))).toBeCloseTo(-12, 6)
    expect(duckGain(points, 3200)).toBeGreaterThan(duckGain(points, 3000))
    expect(duckGain(points, 3500)).toBe(1)
    // the export mix: a flat music source, down by 12 dB while the voice plays
    const sounds: PlannedSound[] = [
      {
        role: 'track',
        name: 'Music',
        src: 'data:a',
        start: 0,
        duration: 5000,
        offset: 0,
        volume: 1,
        fadeIn: 0,
        fadeOut: 0,
        loop: false,
        duck: points,
      },
    ]
    const sources = new Map([['data:a', [new Float32Array(framesIn(5000)).fill(0.5)]]])
    const total = framesIn(5000)
    const [l] = mixWindow(sounds, sources, 0, total, total)
    const at = (ms: number) => l[framesIn(ms)]!
    expect(at(1500)).toBeCloseTo(0.5, 6)
    expect(db(at(2500) / 0.5)).toBeCloseTo(-12, 3)
    // half way through the release, half way back (linear in gain)
    expect(at(3200)).toBeCloseTo((0.5 * (1 + 10 ** (-12 / 20))) / 2, 3)
    expect(at(3600)).toBeCloseTo(0.5, 6)
    // windowed as the encoder takes it: the same frames
    const parts: number[] = []
    for (let from = 0; from < total; from += RATE / 3) {
      const [w] = mixWindow(sounds, sources, from, Math.min(RATE / 3, total - from), total)
      parts.push(...w)
    }
    expect(parts).toEqual([...l])
  })

  it('voice clips closer than attack plus release duck as one', () => {
    const points = duckEnvelope(music, [voice(5000, 500), voice(2000, 1000), voice(3300, 500)])
    // 3000 to 3300 is shorter than 100 + 400: one dip from 2000 to 3800; 5000 its own
    expect(points.map(([t]) => t)).toEqual([1900, 2000, 3800, 4200, 4900, 5000, 5500, 5900])
    // a silent voice clip makes no envelope
    expect(duckEnvelope(music, [{ ...voice(2000, 1000), volume: 0 }])).toEqual([])
    // only the music lane ducks
    expect(duckEnvelope({ ...music, track: 'sfx' }, [voice(2000, 1000)])).toEqual([])
  })

  it('a file keeps a music clip duck in range and drops it elsewhere', () => {
    expect(fitDuck({ amount: 90, attack: -5 })).toEqual({ amount: 40, attack: 0, release: 400 })
    expect(fitDuck('loud')).toBeUndefined()
    const read = sanitizeAudio([
      { ...music, duck: { amount: 6 } },
      { ...voice(0, 1000), duck: { amount: 6 }, rate: 1.1 },
      { ...clip({ id: 'x', track: 'sfx' }), rate: 9 },
    ])!
    expect(read[0]!.duck).toEqual({ amount: 6, attack: 150, release: 400 })
    expect(read[1]!.duck).toBeUndefined()
    expect(read[1]!.rate).toBe(1.1)
    expect(read[2]!.rate).toBeUndefined()
  })
})
