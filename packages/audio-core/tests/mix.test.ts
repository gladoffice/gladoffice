// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { AudioDoc } from '../src/model'
import { mix } from '../src/mix'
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
})
