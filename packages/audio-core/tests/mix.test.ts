// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { AudioDoc, renderClips } from '../src/model'
import { mix, mixSteps } from '../src/mix'

// a track rendered whole is a buffer the length of the mix: only ducking voices may be
vi.mock('../src/model', async (original) => {
  const model = await original<typeof import('../src/model')>()
  return { ...model, renderClips: vi.fn(model.renderClips) }
})
import { sine, tone } from './helpers'

const RATE = 8000
const constant = (value: number, length: number) => new Float32Array(length).fill(value)

describe('mix', () => {
  it('tracks mix with volume, mute and solo', () => {
    const doc = AudioDoc.fromChannels([constant(0.1, 100)], RATE, 'A')
    const b = doc.addTrack('B')
    doc.insert(b.id, 0, [constant(0.2, 100)])
    const a = doc.tracks[0]!
    expect(mix(doc)[0]![50]).toBeCloseTo(0.3, 6)
    doc.setTrack(a.id, { volume: 0.5 })
    expect(mix(doc)[0]![50]).toBeCloseTo(0.25, 6)
    doc.setTrack(b.id, { mute: true })
    expect(mix(doc)[0]![50]).toBeCloseTo(0.05, 6)
    doc.setTrack(b.id, { mute: false, solo: true })
    expect(mix(doc)[0]![50]).toBeCloseTo(0.2, 6)
    expect(mix(doc, 10, 20)[0]).toHaveLength(10)
  })

  it('renders no whole-length buffer for a track without ducking, empty or not', () => {
    const doc = AudioDoc.fromChannels([constant(0.1, 100), constant(0.1, 100)], RATE, 'A')
    for (let i = 0; i < 7; i++) doc.addTrack(`Empty ${i}`)
    const b = doc.addTrack('B')
    doc.insert(b.id, 50, [constant(0.2, 100), constant(0.2, 100)])
    vi.mocked(renderClips).mockClear()
    const [left] = mix(doc)
    expect(renderClips).not.toHaveBeenCalled()
    expect(left).toHaveLength(150)
    expect(left![10]).toBeCloseTo(0.1, 6)
    expect(left![75]).toBeCloseTo(0.3, 6)
    expect(left![120]).toBeCloseTo(0.2, 6)
    // a voice is rendered (its level drives the others), and only it
    doc.setTrack(b.id, { ducking: { amount: 12, attack: 0.01, release: 0.1 } })
    vi.mocked(renderClips).mockClear()
    mix(doc)
    expect(renderClips).toHaveBeenCalledTimes(1)
  })

  it('ducking lowers the other tracks while the voice sounds', () => {
    const doc = AudioDoc.fromChannels([sine(220, 3, RATE, 0.5)], RATE, 'Music')
    const voice = doc.addTrack('Voice')
    // the voice speaks from 1 s to 2 s
    doc.insert(voice.id, RATE, [sine(1000, 1, RATE, 0.3)])
    doc.setTrack(voice.id, { ducking: { amount: 12, attack: 0.01, release: 0.1 } })
    const out = mix(doc)[0]!
    // the music's own tone, measured apart from the voice's
    const before = tone(out, 220, RATE, RATE * 0.2, RATE * 0.9)
    const during = tone(out, 220, RATE, RATE * 1.2, RATE * 1.9)
    const after = tone(out, 220, RATE, RATE * 2.5, RATE * 3)
    expect(before).toBeCloseTo(0.5, 2)
    expect(20 * Math.log10(during / before)).toBeCloseTo(-12, 0)
    expect(after / before).toBeGreaterThan(0.95)
    // the voice itself is not lowered
    expect(tone(out, 1000, RATE, RATE * 1.2, RATE * 1.9)).toBeCloseTo(0.3, 2)
    // a muted voice ducks nothing
    doc.setTrack(voice.id, { mute: true })
    expect(tone(mix(doc)[0]!, 220, RATE, RATE * 1.2, RATE * 1.9)).toBeCloseTo(0.5, 2)
  })

  it('a long mix is made in steps, its ducking going on over them sample for sample', () => {
    // 30 s at 8 kHz: a few steps, the voice on and off over each border
    const length = RATE * 30
    const doc = AudioDoc.fromChannels([constant(0.5, length)], RATE, 'Music')
    const voice = doc.addTrack('Voice')
    const spoken = Float32Array.from({ length }, (_, i) => (i % 13000 < 7000 ? 0.25 : 0))
    doc.insert(voice.id, 0, [spoken])
    doc.setTrack(voice.id, { ducking: { amount: 12, attack: 0.05, release: 0.6 } })
    const steps = mixSteps(doc)
    let yields = 0
    let step = steps.next()
    for (; !step.done; step = steps.next()) yields++
    expect(yields).toBeGreaterThan(2)

    const window = RATE / 100
    const [down, up] = [0.05, 0.6].map((s) => 1 - Math.exp(-1 / (s * RATE)))
    const expected = new Float32Array(length)
    let level = 1
    let sounding = false
    for (let i = 0; i < length; i++) {
      // each window of 80 frames is all voice, all silence, or half of each: all but silence sounds
      if (i % window === 0) sounding = spoken.subarray(i, i + window).some((v) => v > 0)
      level += ((sounding ? 10 ** (-12 / 20) : 1) - level) * (sounding ? down! : up!)
      expected[i] = 0.5 * Math.fround(Math.min(1, level))
      expected[i]! += spoken[i]!
    }
    expect(Buffer.compare(Buffer.from(step.value[0]!.buffer), Buffer.from(expected.buffer))).toBe(0)
  })

  it('an edit made between two steps is not in the mix', () => {
    const doc = AudioDoc.fromChannels([constant(0.1, RATE * 30)], RATE, 'A')
    const steps = mixSteps(doc)
    steps.next()
    doc.setTrack(doc.tracks[0]!.id, { mute: true })
    let step = steps.next()
    while (!step.done) step = steps.next()
    expect(step.value[0]!.at(-1)).toBeCloseTo(0.1, 6)
  })
})
