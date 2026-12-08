// SPDX-License-Identifier: Apache-2.0
// docs/spec/music/reference.md
import { describe, expect, it } from 'vitest'
import { parseMusicFile, readMusicFile, scoreText, serializeText } from '../src'
import { alignReference, mixReference, type MusicReference } from '../src/reference'
import { hearHum } from '../src/hum/hear'
import { heardTempo } from '../src/hum'
import { rejected, sample, undoable } from './helpers'

const REF: MusicReference = {
  name: 'take.wav',
  hash: 'a'.repeat(64),
  size: 1234,
  offsetMs: 250,
  volume: 0.8,
  muted: false,
}

describe('reference in the file', () => {
  it('reference round-trips through the file and keeps a song without one at 2.0', () => {
    const plain = serializeText(sample())
    expect(plain).not.toContain('"minor"')
    expect(plain).not.toContain('reference')
    const doc = { ...sample(), reference: REF }
    const text = serializeText(doc)
    expect(text).toContain('"minor": 1')
    const back = readMusicFile(text)
    expect(back.doc.reference).toEqual(REF)
    expect(back.newer).toBeNull()
    expect(serializeText(back.doc)).toBe(text)
  })

  it('reference fields a newer minor adds are ignored', () => {
    const text = serializeText({ ...sample(), reference: REF })
      .replace('"minor": 1', '"minor": 9')
      .replace('"muted": false', '"muted": false, "later": 3')
    const { doc, newer } = readMusicFile(text)
    expect(newer).not.toBeNull()
    expect(doc.reference).toEqual(REF)
    // at this minor an unknown field is refused, as everywhere
    expect(() => parseMusicFile(text.replace('"minor": 9', '"minor": 1'))).toThrow(/unknown field/)
  })

  it('a reference with a bad hash is refused', () => {
    const text = serializeText({ ...sample(), reference: { ...REF, hash: 'xyz' } })
    expect(() => parseMusicFile(text)).toThrow(/reference\.hash/)
  })
})

describe('reference ops', () => {
  it('setReference needs name, hash and size the first time', () => {
    expect(rejected(sample(), [{ op: 'setReference', offsetMs: 10 }]).error).toMatch(/name, hash/)
    const doc = undoable(sample(), [
      { op: 'setReference', name: 'a.wav', hash: 'b'.repeat(64), size: 9 },
    ])
    expect(doc.reference).toEqual({
      name: 'a.wav',
      hash: 'b'.repeat(64),
      size: 9,
      offsetMs: 0,
      volume: 1,
      muted: false,
    })
    const moved = undoable(doc, [{ op: 'setReference', offsetMs: -500, muted: true }])
    expect(moved.reference).toMatchObject({ name: 'a.wav', offsetMs: -500, muted: true })
    expect(scoreText(moved)).toContain('Reference: a.wav, bar 1 at -500 ms, volume 1, muted')
  })

  it('clearReference removes it', () => {
    const doc = undoable({ ...sample(), reference: REF }, [{ op: 'clearReference' }])
    expect(doc.reference).toBeUndefined()
    expect(scoreText(doc)).toContain('Reference: none')
    expect(rejected(sample(), [{ op: 'clearReference' }]).error).toMatch(/no reference/)
  })

  it('detectTempo is sent alone with its audio', () => {
    expect(rejected(sample(), [{ op: 'detectTempo', file: 'a.wav' }]).error).toMatch(/alone/)
  })
})

const ramp = (n: number, from = 0) => Float32Array.from({ length: n }, (_, i) => from + i)

describe('alignReference', () => {
  it('alignReference trims the head for a positive offset', () => {
    const [out] = alignReference([ramp(10)], 3, 5)
    expect([...out!]).toEqual([3, 4, 5, 6, 7])
  })

  it('alignReference pads silence for a negative offset', () => {
    const [out] = alignReference([ramp(4, 1)], -2, 5)
    expect([...out!]).toEqual([0, 0, 1, 2, 3])
  })

  it('alignReference is exactly the length asked', () => {
    expect(alignReference([ramp(3)], 0, 8)[0]!.length).toBe(8)
    expect(alignReference([ramp(30)], 0, 8)[0]!.length).toBe(8)
    expect([...alignReference([ramp(3)], 0, 5)[0]!]).toEqual([0, 1, 2, 0, 0])
    expect([...alignReference([ramp(3)], 10, 2)[0]!]).toEqual([0, 0])
    // a recording that starts after the end
    expect([...alignReference([ramp(3)], -5, 4)[0]!]).toEqual([0, 0, 0, 0])
  })
})

describe('mixReference', () => {
  const score = { left: new Float32Array([1, 1, 1, 1]), right: new Float32Array(4), sampleRate: 4 }
  const recording = {
    channels: [new Float32Array([0, 0, 0, 0, 2, 4, 6, 8]), new Float32Array(8).fill(1)],
    sampleRate: 4,
  }
  // bar 1 one second (four samples) into the recording
  const ref = { ...REF, offsetMs: 1000, volume: 0.5 }

  it('mixReference writes score, both and reference', () => {
    expect(mixReference(score, recording, ref, 'score')).toBe(score)
    const both = mixReference(score, recording, ref, 'both')
    expect([...both.left]).toEqual([2, 3, 4, 5])
    expect([...both.right]).toEqual([0.5, 0.5, 0.5, 0.5])
    const alone = mixReference(score, recording, ref, 'reference')
    expect([...alone.left]).toEqual([2, 4, 6, 8])
    expect(alone.left.length).toBe(score.left.length)
    // mute is playback's: an export mixes what it was asked for
    const muted: MusicReference = { ...ref, muted: true }
    expect([...mixReference(score, recording, muted, 'both').left]).toEqual([2, 3, 4, 5])
  })

  it('mixReference resamples and spreads a mono recording', () => {
    const mono = { channels: [new Float32Array([0, 2, 4, 6])], sampleRate: 2 }
    const out = mixReference(score, mono, { ...REF, offsetMs: 0 }, 'reference')
    expect([...out.left]).toEqual([0, 1, 2, 3])
    expect([...out.right]).toEqual([...out.left])
  })
})

describe('detectTempo', () => {
  it('detectTempo hears a steady pulse', () => {
    const rate = 16000
    const bpm = 120
    const beat = 60 / bpm
    const samples = new Float32Array(Math.round(rate * beat * 12))
    const pitches = [60, 64, 67, 64, 62, 65, 69, 65, 60, 64, 67, 72]
    pitches.forEach((midi, n) => {
      const f = 440 * 2 ** ((midi - 69) / 12)
      const start = Math.round(n * beat * rate)
      const end = Math.round((n + 0.8) * beat * rate)
      for (let i = start; i < end; i++) samples[i] = 0.5 * Math.sin((2 * Math.PI * f * i) / rate)
    })
    expect(heardTempo(hearHum(samples, rate).notes)).toBeCloseTo(bpm, -1)
  })
})
