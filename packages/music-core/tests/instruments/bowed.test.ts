// SPDX-License-Identifier: Apache-2.0
/** Bowed-string tuning, sustain, and audible character. */
import { expect, it } from 'vitest'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { dataOf } from '../../src/synth/data'
import { decodeModel } from '../../src/synth/spectral/format'
import { renderVoice } from '../../src/synth/voice-render'
import { mulberry32 } from '../../src/synth/prng'
import { sample } from '../helpers'

import { BOWED } from '../../src/synth/instruments/bowed'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { cents, checkFamily, pitchOf, render, rms, rmsAt } from './family'

loadDataFromDisk()

const SR = 44_100
const steadyPitch = { vibratoDepth: 0, glide: 0 }
const names = ['violin', 'cello', 'erhu', 'fiddle']

checkFamily('bowed', BOWED, {
  budget: 40,
  sustained: names,
  pitchParams: Object.fromEntries(names.map((name) => [name, steadyPitch])),
})

/** Energy ratio after an actual highpass, measured after the bow settles. */
function brightness(x: Float64Array, cutoff = 2000) {
  const high = x.slice()
  biquad(high, 'highpass', cutoff, Math.SQRT1_2, SR)
  return rmsAt(high, 0.3, 0.8) / rmsAt(x, 0.3, 0.8)
}

it('bowed strings expose exactly the four playable presets', () => {
  expect(Object.keys(BOWED)).toEqual(names)
  expect(Object.values(BOWED).map((voice) => [voice.group, voice.range])).toEqual([
    ['bowed', [55, 103]],
    ['bowed', [36, 76]],
    ['bowed', [55, 91]],
    ['bowed', [55, 96]],
  ])
})

it('vibrato changes pitch by more than five cents between two 50 ms windows', () => {
  for (const voice of Object.values(BOWED)) {
    const x = render(voice, 69, 1, 1, {
      vibratoDepth: 65,
      vibratoRate: 5,
      vibratoDelay: 0,
      glide: 0,
      noise: 0,
    })
    const at = (from: number) => pitchOf(x.subarray(from * SR, (from + 0.05) * SR), 440)
    expect(Math.abs(cents(at(0.22), at(0.32)))).toBeGreaterThan(5)
  }
})

it('cello is darker than violin at the same pitch', () => {
  const cello = render(BOWED.cello, 67, 1, 1, steadyPitch)
  const violin = render(BOWED.violin, 67, 1, 1, steadyPitch)
  expect(brightness(cello)).toBeLessThan(0.75 * brightness(violin))
})

it('the bow attack has more noise in the first 60 ms than later', () => {
  for (const voice of Object.values(BOWED)) {
    const noisy = render(voice, 69, 1, 1, steadyPitch)
    const quiet = render(voice, 69, 1, 1, { ...steadyPitch, noise: 0 })
    const bow = noisy.map((sample, i) => sample - quiet[i]!)
    expect(rmsAt(bow, 0, 0.06)).toBeGreaterThan(2 * rmsAt(bow, 0.3, 0.36))
  }
})

it('fiddle has a brighter spectrum, quicker attack, and more bow noise than violin', () => {
  const fiddle = render(BOWED.fiddle, 69, 1, 1, steadyPitch)
  const violin = render(BOWED.violin, 69, 1, 1, steadyPitch)
  expect(brightness(fiddle)).toBeGreaterThan(1.15 * brightness(violin))
  expect(rmsAt(fiddle, 0, 0.02) / rmsAt(fiddle, 0.3, 0.5)).toBeGreaterThan(
    rmsAt(violin, 0, 0.02) / rmsAt(violin, 0.3, 0.5),
  )
  const scratch = (name: 'violin' | 'fiddle', x: Float64Array) => {
    const quiet = render(BOWED[name], 69, 1, 1, { ...steadyPitch, noise: 0 })
    return rmsAt(
      x.map((sample, i) => sample - quiet[i]!),
      0.3,
      0.5,
    )
  }
  expect(scratch('fiddle', fiddle)).toBeGreaterThan(1.5 * scratch('violin', violin))
})

it('erhu model data decodes and renders deterministically', () => {
  const bytes = dataOf('erhu.bin')
  const model = decodeModel(bytes)
  expect(bytes.length).toBeLessThanOrEqual(50 * 1024)
  expect(model.kind).toBe('sustained')
  expect(model.notes.length).toBeGreaterThanOrEqual(8)
  expect(model.notes.every((note) => note.partials.length > 0)).toBe(true)
  const a = render(BOWED.erhu, 65, 1, 0.6)
  const b = render(BOWED.erhu, 65, 1, 0.6)
  expect(a.every((value, i) => Number.isFinite(value) && value === b[i])).toBe(true)
})

const erhuNote = (midi: number, previousMidi?: number, glide = 0.12) => {
  const p = Object.fromEntries(
    Object.entries(BOWED.erhu.params).map(([key, spec]) => [key, spec.default]),
  )
  return renderVoice(
    'erhu',
    { ...p, vibratoDepth: 0, noise: 0, glide },
    [midi],
    0.5,
    1,
    SR,
    mulberry32(1),
    { previousMidi },
  )
}

it('erhu legato slides from the preceding pitch in either direction', () => {
  for (const [from, to] of [
    [65, 69],
    [72, 69],
  ]) {
    const x = erhuNote(to!, from!)
    const early = pitchOf(x.subarray(Math.round(0.005 * SR), Math.round(0.035 * SR)), mtof(from!))
    const late = pitchOf(x.subarray(Math.round(0.15 * SR), Math.round(0.25 * SR)), mtof(to!))
    expect(Math.abs(cents(early, mtof(from!)))).toBeLessThan(95)
    expect(Math.abs(cents(late, mtof(to!)))).toBeLessThan(4)
  }
})

it('erhu isolated notes and zero glide start at their target pitch', () => {
  for (const x of [erhuNote(69), erhuNote(69, 65, 0)]) {
    const f = pitchOf(x.subarray(Math.round(0.01 * SR), Math.round(0.06 * SR)), 440)
    expect(Math.abs(cents(f, 440))).toBeLessThan(4)
  }
})

it('erhu emphasizes its nasal formant between one and one and a half kHz', () => {
  const nasal = render(BOWED.erhu, 55, 1, 1, { ...steadyPitch, noise: 0 })
  const violin = render(BOWED.violin, 55, 1, 1, { ...steadyPitch, noise: 0 })
  const formant = (x: Float64Array) => {
    const band = x.slice()
    biquad(band, 'bandpass', 1250, 3, SR)
    return rmsAt(band, 0.3, 0.8) / rmsAt(x, 0.3, 0.8)
  }
  expect(formant(nasal)).toBeGreaterThan(1.5 * formant(violin))
})

it('bow pressure adds upper harmonics without applying velocity twice', () => {
  for (const voice of Object.values(BOWED)) {
    const hard = render(voice, 69, 1, 1, { ...steadyPitch, noise: 0 })
    const soft = render(voice, 69, 1, 0.25, { ...steadyPitch, noise: 0 })
    expect(brightness(hard)).toBeGreaterThan(brightness(soft))
    expect(rmsAt(soft, 0.3, 0.5) / rmsAt(hard, 0.3, 0.5)).toBeGreaterThan(0.15)
  }
})

it('bowed strings keep every semitone in tune without vibrato or glide', () => {
  for (const [name, voice] of Object.entries(BOWED)) {
    let worst = 0
    for (let midi = voice.range[0]; midi <= voice.range[1]; midi++) {
      const x = render(voice, midi, 0.48, 1, steadyPitch)
      const error = Math.abs(
        cents(pitchOf(x.subarray(Math.round(0.3 * SR)), mtof(midi)), mtof(midi)),
      )
      worst = Math.max(worst, error)
      expect(error, `${name} MIDI ${midi}`).toBeLessThan(10)
    }
    console.log(`${name}: worst pitch error ${worst.toFixed(2)} cents over every semitone`)
  }
})

it('bowed controls stay finite and release fully at their range limits', () => {
  for (const voice of Object.values(BOWED)) {
    for (const edge of ['min', 'max'] as const) {
      const params = Object.fromEntries(
        Object.entries(voice.params).map(([key, spec]) => [key, spec[edge]]),
      )
      const x = render(voice, voice.range[edge === 'min' ? 0 : 1], 0.15, 1, params)
      expect(x.every(Number.isFinite)).toBe(true)
      expect(Math.abs(x[0]!)).toBeLessThan(0.02)
      expect(Math.abs(x[x.length - 1]!)).toBeLessThan(0.002)
      expect(rms(x)).toBeGreaterThan(0)
    }
  }
})

it('erhu body resonance near 600 Hz stands above its 1 kHz dip', () => {
  const x = render(BOWED.erhu, 62, 1, 1, { ...steadyPitch, noise: 0 })
  const band = (hz: number) => {
    const y = x.slice()
    biquad(y, 'bandpass', hz, 4, SR)
    return rmsAt(y, 0.3, 0.8)
  }
  // D4's second harmonic (587 Hz) against its third (880 Hz) and fourth (1175 Hz) sides of the dip
  expect(band(587)).toBeGreaterThan(2 * band(1000))
})

it('erhu interpolation keeps a fixed skin resonance between analysed pitches', async () => {
  const { erhuBlend } = await import('../../src/synth/spectral/erhu')
  const model = decodeModel(dataOf('erhu.bin'))
  const testModel = {
    ...model,
    grid: [0, 100],
    releaseGrid: [],
    bands: [],
    notes: [60, 72].map((midi) => ({
      midi,
      velocity: 0.6,
      tuning: 0,
      b: 0,
      sustain: 1,
      vibratoHz: 0,
      vibratoCents: 0,
      noise: [],
      partials: Array.from({ length: 12 }, (_, i) => ({
        k: i + 1,
        cents: 0,
        beatHz: 0,
        beatDb: 0,
        beatPhase: 0,
        env: new Float64Array(2).fill(
          -20 - 24 * Math.abs(Math.log2((mtof(midi) * (i + 1)) / mtof(84))),
        ),
      })),
    })),
  }
  for (const midi of [63, 66, 69]) {
    const note = erhuBlend(testModel, midi, 0)
    const peak = note.partials.reduce((a, b) => (a.env[1]! > b.env[1]! ? a : b))
    expect(peak.k).toBe(Math.round(mtof(84) / mtof(midi)))
  }
})

it('erhu score carries legato context across bars and invalidates the next bar', async () => {
  const { segmentSpecs } = await import('../../src/synth/render')
  const { arrange } = await import('../../src/arrange')
  const doc = erhuScore()
  const specs = segmentSpecs(doc, arrange(doc), SR)
  expect(specs[0]!.events[0]!.previousMidi).toBeUndefined()
  expect(specs[1]!.events[0]!.previousMidi).toBe(65)
  const changed = structuredClone(doc)
  changed.sections[0]!.bars[0]!.notes.erhu![0]!.pitch = 67
  const updated = segmentSpecs(changed, arrange(changed), SR)
  expect(updated[1]!.key).not.toBe(specs[1]!.key)
})

it('erhu score clears legato context after rests and chords', async () => {
  const { segmentSpecs } = await import('../../src/synth/render')
  const { arrange } = await import('../../src/arrange')
  const doc = erhuScore()
  const arrangement = arrange(doc)
  const events = arrangement.tracks[0]!.events
  events[0]!.dur -= 0.25
  expect(segmentSpecs(doc, arrangement, SR)[1]!.events[0]!.previousMidi).toBeUndefined()
  events[0]!.dur += 0.25
  events[0]!.pitches = [65, 69]
  expect(segmentSpecs(doc, arrangement, SR)[1]!.events[0]!.previousMidi).toBeUndefined()
  events[0]!.pitches = [65]
  events[1]!.pitches = [69, 72]
  expect(segmentSpecs(doc, arrangement, SR)[1]!.events[0]!.previousMidi).toBeUndefined()
})

it('erhu score partial and incremental renders match a fresh render', async () => {
  const { MusicRenderer } = await import('../../src/synth/engine')
  const { renderScore } = await import('../../src/synth/render')
  const doc = erhuScore()
  const renderer = new MusicRenderer(SR)
  renderer.update(doc)
  doc.sections[0]!.bars[0]!.notes.erhu![0]!.pitch = 67
  const actual = renderer.update(doc)
  const fresh = renderScore(doc)
  expect(actual.stats.rendered).toBe(2)
  expect(actual.left.every((value, i) => Math.abs(value - fresh.left[i]!) < 1e-6)).toBe(true)
  const part = renderScore(doc, { from: 2, to: 2.6 })
  expect(part.left.every((value, i) => value === fresh.left[2 * SR + i])).toBe(true)
})

function erhuScore() {
  const doc = sample()
  doc.global.bpm = 120
  doc.tracks = [
    {
      ...doc.tracks.find((track) => track.kind === 'notes')!,
      id: 'erhu',
      kind: 'notes',
      instrument: { preset: 'erhu', params: {} },
      mix: { gainDb: 0, pan: 0, reverbSend: 0, mute: false, solo: false },
    },
  ]
  doc.sections = [
    {
      id: 'erhu',
      name: 'Erhu',
      bars: [65, 69, 72].map((pitch) => ({
        notes: { erhu: [{ pitch, dur: { base: 1 as const } }] },
      })),
    },
  ]
  doc.form = ['erhu']
  doc.master.reverb.wet = 0
  return doc
}
