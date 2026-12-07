// SPDX-License-Identifier: Apache-2.0
// Hum to score (docs/spec/music/hum.md › Analysis): pitch, notes, quantisation and key on
// synthetic hums with ground truth (frame pitch within 50 cents, note pitch, rhythm).
import { describe, expect, it } from 'vitest'
import { durationTicks, TICKS_PER_QUARTER } from '../../src/model'
import { estimateKey, transcribeHum } from '../../src/hum'
import { segmentNotes } from '../../src/hum/notes'
import { BPM, measureHum } from './measure'
import { MINOR, ODE, synthHum, transpose, writtenNotes, type HumVoice } from './synth-hum'

// the name says what is sung; the numbers are in the phase 1 report
const run = (_name: string, voice: HumVoice, melody = ODE) => measureHum(voice, melody)

describe('hum to score', () => {
  it('hum tracks a clean sine melody within a semitone on 95 % of voiced frames', () => {
    const r = run('clean sine', { wave: 'sine' })
    expect(r.frames).toBeGreaterThanOrEqual(0.95)
    expect(r.pitch).toBeGreaterThanOrEqual(0.95)
    expect(r.rhythm).toBeGreaterThanOrEqual(0.9)
  })

  it('hum tracks a sawtooth melody with vibrato and glides', () => {
    const r = run('saw vibrato scoop', { wave: 'saw', vibrato: 40, scoop: 150 })
    expect(r.frames).toBeGreaterThanOrEqual(0.9)
    expect(r.pitch).toBeGreaterThanOrEqual(0.95)
    expect(r.rhythm).toBeGreaterThanOrEqual(0.85)
  })

  it('hum keeps the octave of a voice with a weak fundamental', () => {
    const r = run('weak fundamental', { wave: 'saw', fundamental: 0.15, vibrato: 25 })
    expect(r.pitch).toBeGreaterThanOrEqual(0.95)
  })

  it('hum survives noise and breath between notes', () => {
    const r = run('noise 20 dB + breath + jitter', {
      wave: 'saw',
      vibrato: 30,
      noise: 0.1,
      breath: true,
      jitter: 0.04,
      seed: 3,
    })
    expect(r.pitch).toBeGreaterThanOrEqual(0.9)
    expect(r.rhythm).toBeGreaterThanOrEqual(0.75)
    const loud = run('noise 12 dB', {
      wave: 'saw',
      vibrato: 30,
      noise: 0.25,
      breath: true,
      seed: 4,
    })
    expect(loud.pitch).toBeGreaterThanOrEqual(0.8)
  })

  it('hum removes a constant tuning offset', () => {
    const r = run('40 cents flat', { wave: 'saw', vibrato: 20, detune: -40 })
    expect(r.pitch).toBeGreaterThanOrEqual(0.95)
  })

  it('hum splits a repeated note at an energy dip', () => {
    const melody = [62, 62, 62, 62, 64, 64, 66, 66].map((midi) => ({ midi, beats: 1 }))
    const hum = synthHum(melody, BPM, { wave: 'saw', legato: 1, dip: 0.85 })
    const result = transcribeHum(hum.samples, hum.sampleRate, {
      bpm: BPM,
      timeSig: [4, 4],
      downbeat: hum.downbeat,
    })
    expect(result.quantized.map((n) => n.midi)).toEqual(melody.map((n) => n.midi))
  })

  it('hum folds a pitch piece under 200 ms, or half an eighth at the metronome tempo', () => {
    // D4 and F#4 for half a second each, with an E4 between them at one level (no dip)
    const track = (frames: number) => {
      const n = 120 + frames
      const f0 = new Float32Array(n)
      for (let i = 10; i < n - 10; i++)
        f0[i] = 293.66 * 2 ** ((i < 60 ? 0 : i < 60 + frames ? 2 : 4) / 12)
      return {
        hop: 0.01,
        f0,
        voicing: new Float32Array(n).fill(1),
        db: new Float32Array(n).fill(-20),
      }
    }
    expect(segmentNotes(track(18)).map((n) => n.midi)).toEqual([62, 66])
    expect(segmentNotes(track(20)).map((n) => n.midi)).toEqual([62, 64, 66])
    // half an eighth: 150 ms at 100 BPM; at 60 BPM it would be 250 ms, so 200 ms holds
    expect(segmentNotes(track(18), 100).map((n) => n.midi)).toEqual([62, 64, 66])
    expect(segmentNotes(track(18), 60).map((n) => n.midi)).toEqual([62, 66])
  })

  it('hum folds under 200 ms at the 44.1 kHz hop', () => {
    // 88 samples at 8,820 Hz: 20 frames are 199.5 ms
    const hop = 88 / 8820
    const n = 140
    const f0 = new Float32Array(n)
    for (let i = 10; i < 130; i++) f0[i] = 293.66 * 2 ** ((i < 60 ? 0 : i < 80 ? 2 : 4) / 12)
    const track = {
      hop,
      f0,
      voicing: new Float32Array(n).fill(1),
      db: new Float32Array(n).fill(-20),
    }
    expect(segmentNotes(track).map((x) => x.midi)).toEqual([62, 66])
  })

  it('hum keeps legato eighths at 220 BPM as notes', () => {
    // D4, then F#4 and A4 as two eighths (136 ms each, no dip), then F#4
    const eighth = Math.round(60 / 220 / 2 / 0.01)
    const parts = [
      [0, 50],
      [4, eighth],
      [7, eighth],
      [4, 50],
    ]
    const n = 20 + 100 + 2 * eighth
    const f0 = new Float32Array(n)
    let i = 10
    for (const [semis, frames] of parts)
      for (let k = 0; k < frames!; k++) f0[i++] = 293.66 * 2 ** (semis! / 12)
    const track = {
      hop: 0.01,
      f0,
      voicing: new Float32Array(n).fill(1),
      db: new Float32Array(n).fill(-20),
    }
    expect(segmentNotes(track, 220).map((n) => n.midi)).toEqual([62, 66, 69, 66])
    expect(segmentNotes(track).length).toBeLessThan(4)
  })

  it('hum quantises early and late onsets to the grid', () => {
    const r = run('jitter 50 ms', { wave: 'saw', vibrato: 20, jitter: 0.05, seed: 11 })
    expect(r.onset).toBeGreaterThanOrEqual(0.95)
    expect(r.rhythm).toBeGreaterThanOrEqual(0.85)
  })

  it('hum drops notes shorter than half a grid step', () => {
    // a 40 ms blip between two notes: an eighth at 100 BPM is 300 ms
    const hum = synthHum(
      [
        { midi: 60, beats: 1 },
        { midi: 64, beats: 1 },
      ],
      BPM,
      { wave: 'saw' },
    )
    const at = Math.round((hum.downbeat + 0.62) * hum.sampleRate)
    for (let i = 0; i < 0.04 * hum.sampleRate; i++)
      hum.samples[at + i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / hum.sampleRate)
    const result = transcribeHum(hum.samples, hum.sampleRate, {
      bpm: BPM,
      timeSig: [4, 4],
      downbeat: hum.downbeat,
    })
    expect(result.quantized.map((n) => n.midi)).toEqual([60, 64])
  })

  it('hum writes sixteenths with the sixteenth grid', () => {
    const melody = [
      [60, 0.25],
      [62, 0.25],
      [64, 0.5],
      [65, 0.25],
      [67, 0.75],
      [69, 1],
      [67, 1],
    ].map(([midi, beats]) => ({ midi: midi!, beats: beats! }))
    const hum = synthHum(melody, 80, { wave: 'saw', legato: 0.9 })
    const result = transcribeHum(hum.samples, hum.sampleRate, {
      bpm: 80,
      timeSig: [4, 4],
      downbeat: hum.downbeat,
      grid: 16,
    })
    expect(result.quantized.map((n) => [n.midi, n.ticks / TICKS_PER_QUARTER])).toEqual(
      melody.map((n) => [n.midi, n.beats]),
    )
  })

  it('hum ties a note across the bar line', () => {
    const melody = [
      [60, 3],
      [62, 2],
      [64, 3],
    ].map(([midi, beats]) => ({ midi: midi!, beats: beats! }))
    const hum = synthHum(melody, 120, { wave: 'saw', legato: 0.95 })
    const result = transcribeHum(hum.samples, hum.sampleRate, {
      bpm: 120,
      timeSig: [4, 4],
      downbeat: hum.downbeat,
    })
    const [bar1, bar2] = result.bars
    expect(bar1!.map((e) => [e.pitch, durationTicks(e.dur), e.tie ?? false])).toEqual([
      [60, 144, false],
      [62, 48, true],
    ])
    expect(bar2![0]).toMatchObject({ pitch: 62, dur: { base: 4 } })
    expect(bar2![1]).toMatchObject({ pitch: 64, dur: { base: 2, dots: 1 } })
    expect(bar1!.reduce((s, e) => s + durationTicks(e.dur), 0)).toBe(192)
    expect(bar2!.reduce((s, e) => s + durationTicks(e.dur), 0)).toBe(192)
  })

  it('hum estimates major and minor keys', () => {
    const cases: [typeof ODE, number, string][] = [
      [ODE, 0, 'D major'],
      [ODE, -2, 'C major'],
      [ODE, 3, 'F major'],
      [ODE, -4, 'Bb major'],
      [MINOR, 0, 'A minor'],
      [MINOR, 4, 'C# minor'],
      [MINOR, -2, 'G minor'],
    ]
    for (const [melody, by, key] of cases) {
      const notes = writtenNotes(transpose(melody, by)).map((n) => ({
        midi: n.midi,
        start: n.beat,
        end: n.beat + n.beats,
      }))
      expect(estimateKey(notes).key, key).toBe(key)
    }
    const r = run('minor tune', { wave: 'saw', vibrato: 25 }, MINOR)
    expect(r.result.key).toBe('A minor')
  })

  it("hum follows the singer's tempo without a metronome", () => {
    // Happy Birthday in 3/4 with its two-eighth pickup, sung at 104 BPM with no click
    const melody = [
      [67, 0.5],
      [67, 0.5],
      [69, 1],
      [67, 1],
      [72, 1],
      [71, 2],
      [67, 0.5],
      [67, 0.5],
      [69, 1],
      [67, 1],
      [74, 1],
      [72, 2],
    ].map(([midi, beats]) => ({ midi: midi!, beats: beats! }))
    const hum = synthHum(melody, 104, { wave: 'saw', vibrato: 30, jitter: 0.02, seed: 5 })
    const result = transcribeHum(hum.samples, hum.sampleRate, { timeSig: [3, 4] })
    expect(Math.abs(result.bpm - 104)).toBeLessThanOrEqual(6)
    expect(result.pickup).toBe(2 * 48)
    expect(result.quantized.map((n) => n.midi)).toEqual(melody.map((n) => n.midi))
    const iois = result.quantized.map((n, i, all) =>
      i + 1 < all.length ? (all[i + 1]!.startTick - n.startTick) / TICKS_PER_QUARTER : null,
    )
    expect(iois.slice(0, -1)).toEqual(melody.slice(0, -1).map((n) => n.beats))
  })

  it('hum transposes to the score key and shifts octaves', () => {
    const hum = synthHum(ODE.slice(0, 4), BPM, { wave: 'saw' })
    const options = { bpm: BPM, timeSig: [4, 4] as [number, number], downbeat: hum.downbeat }
    const plain = transcribeHum(hum.samples, hum.sampleRate, { ...options, key: 'D major' })
    expect(plain.quantized.map((n) => n.midi)).toEqual([66, 66, 67, 69])
    const moved = transcribeHum(hum.samples, hum.sampleRate, {
      ...options,
      key: 'D major',
      toKey: 'C major',
      octave: 1,
    })
    expect(moved.quantized.map((n) => n.midi)).toEqual([76, 76, 77, 79])
    expect(moved.key).toBe('C major')
    const up = transcribeHum(hum.samples, hum.sampleRate, {
      ...options,
      key: 'D major',
      toKey: 'G major',
    })
    expect(up.quantized.map((n) => n.midi)).toEqual([71, 71, 72, 74])
  })
})
