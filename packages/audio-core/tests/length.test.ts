// SPDX-License-Identifier: Apache-2.0
// A length that stays put (docs/spec/audio.md, AI › Length, gaps and the loudness ceiling).
import { describe, expect, it } from 'vitest'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { peak, sine } from './helpers'

const RATE = 8000

function voice(seconds = 4, amp = 0.5) {
  const left = sine(440, seconds, RATE, amp)
  return AudioDoc.fromChannels([left, left.slice()], RATE, 'Voice')
}

async function run(doc: AudioDoc, ops: unknown[], bed?: Float32Array) {
  const result = await applyAudioOps(doc, ops, bed ? { load: async () => [bed, bed] } : {})
  if ('failure' in result) throw new Error(result.failure.error)
  return result
}

describe('length', () => {
  it('silence up to the end keeps the length', async () => {
    const doc = voice(16)
    await run(doc, [{ op: 'silence', from: 15.9, to: 16 }])
    expect(doc.length).toBe(16 * RATE)
    const tail = doc.renderTrack('t1', 15.9 * RATE, 16 * RATE)[0]!
    expect(peak(tail)).toBe(0)
    expect(peak(doc.renderTrack('t1', 15 * RATE, 15.8 * RATE)[0]!)).toBeCloseTo(0.5, 2)
    // the whole track silenced stays as long too, and later edits see that end
    const all = voice(3)
    await run(all, [{ op: 'silence' }, { op: 'fadeOut', from: 2, to: 3 }])
    expect(all.length).toBe(3 * RATE)
  })

  it('silent clips share one buffer of zeros', async () => {
    const doc = voice(20)
    await run(doc, [{ op: 'silence', from: 1, to: 20 }])
    const silent = doc.tracks[0]!.clips.filter((c) => c.at >= RATE)
    // 19 s at 8 kHz is 152,000 frames: three clips of one shared 64 Ki-frame buffer
    expect(silent.length).toBe(Math.ceil((19 * RATE) / 65536))
    expect(new Set(silent.map((c) => c.source)).size).toBe(1)
    expect(silent[0]!.source[0]!.length).toBe(65536)
    expect(doc.length).toBe(20 * RATE)
  })

  it('a time within 1 ms past the end is the end', async () => {
    // a track of 1.0004 s shows as 1 s; delete {to: 1.001} reaches its end
    const left = sine(440, 1.0004, 10000)
    const doc = AudioDoc.fromChannels([left], 10000, 'Voice')
    expect(doc.length).toBe(10004)
    await run(doc, [{ op: 'delete', from: 0.5, to: 1.0014 }])
    expect(doc.length).toBe(5000)
    const far = AudioDoc.fromChannels([sine(440, 1, 10000)], 10000, 'Voice')
    const refused = await applyAudioOps(far, [{ op: 'delete', from: 0.5, to: 1.0012 }])
    expect('failure' in refused && refused.failure.reason).toBe('out_of_range')
    // at and from too
    const split = AudioDoc.fromChannels([sine(440, 1, 10000)], 10000, 'Voice')
    await run(split, [
      { op: 'gain', from: 0.5, to: 1.0005, db: -6 },
      { op: 'copy', from: 0, to: 0.1 },
      { op: 'paste', at: 1.0009 },
    ])
    expect(split.length).toBe(11000)
    expect(peak(split.renderTrack('t1', 10000, 11000)[0]!)).toBeCloseTo(0.5, 2)
  })

  it('setLength cuts every track and pads a shorter document with silence', async () => {
    const doc = voice(4)
    const bed = sine(220, 6, RATE, 0.1)
    await run(
      doc,
      [
        { op: 'addTrack', name: 'Bed', file: 'bed.wav' },
        { op: 'setLength', seconds: 5 },
      ],
      bed,
    )
    expect(doc.length).toBe(5 * RATE)
    expect(doc.trackEnd('t1')).toBe(5 * RATE)
    expect(doc.trackEnd('t2')).toBe(5 * RATE)
    expect(peak(doc.renderTrack('t1', 4 * RATE, 5 * RATE)[0]!)).toBe(0)
    expect(peak(doc.renderTrack('t2', 4 * RATE, 5 * RATE)[0]!)).toBeCloseTo(0.1, 2)
    // shorter: the sound past it goes, on every track
    const result = await run(doc, [{ op: 'setLength', seconds: 2.5 }])
    expect(doc.length).toBe(2.5 * RATE)
    expect(doc.trackEnd('t1')).toBe(2.5 * RATE)
    expect(result.summary[0]).toContain('2.5 s')
    expect(doc.canUndo).toBe(true)
    // without tracks it is refused
    const empty = new AudioDoc(RATE, 2)
    const refused = await applyAudioOps(empty, [{ op: 'setLength', seconds: 1 }])
    expect('failure' in refused && refused.failure.error).toContain('addTrack')
  })

  it('a batch that lengthens the document says so, and setLength keeps it quiet', async () => {
    const doc = voice(4)
    const hit = sine(110, 1, RATE, 0.3)
    const longer = await run(doc, [{ op: 'addTrack', name: 'Hit', file: 'hit.wav', at: 3.5 }], hit)
    expect(longer.lengthened).toMatchObject({ from: 4, to: 4.5 })
    expect(longer.lengthened!.note).toContain('setLength')
    const kept = voice(4)
    const fixed = await run(
      kept,
      [
        { op: 'addTrack', name: 'Hit', file: 'hit.wav', at: 3.5 },
        { op: 'setLength', seconds: 4 },
      ],
      hit,
    )
    expect(fixed.lengthened).toBeUndefined()
    expect(kept.length).toBe(4 * RATE)
    // a batch that keeps or shortens the length gives no note
    const same = await run(voice(4), [{ op: 'gain', db: -3 }])
    expect(same.lengthened).toBeUndefined()
  })
})
