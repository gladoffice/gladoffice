// SPDX-License-Identifier: Apache-2.0
// Channels, speed and the volume envelope (docs/spec/audio.md, More effects › Channels,
// speed and envelope).
import { describe, expect, it } from 'vitest'
import { balance, changeSpeed, envelope, swapChannels, toMono } from '../src/channels'
import { AudioDoc } from '../src/model'
import { applyAudioOps } from '../src/ops'
import { frequency, sine } from './helpers'

const RATE = 8000
const fill = (length: number, value: number) => new Float32Array(length).fill(value)

describe('channels, speed and envelope', () => {
  it('mono makes every channel the mean, swap trades left and right, balance lowers the far side', () => {
    const [l, r] = toMono([fill(4, 0.8), fill(4, 0.2)])
    expect([...l!]).toEqual([...r!])
    expect(l![0]).toBeCloseTo(0.5, 6)
    const left = fill(4, 0.1)
    const right = fill(4, 0.9)
    const swapped = swapChannels([left, right])
    expect(swapped[0]).toBe(right)
    expect(swapped[1]).toBe(left)
    const [bl, br] = balance([fill(4, 1), fill(4, 1)], -0.25)
    expect(bl![0]).toBe(1)
    expect(br![0]).toBeCloseTo(0.75, 6)
    const [cl, cr] = balance([fill(4, 1), fill(4, 1)], 1)
    expect(cl![0]).toBe(0)
    expect(cr![0]).toBe(1)
  })

  it('speed changes the length and the pitch together', () => {
    const [fast] = changeSpeed([sine(400, 2, RATE)], 2)
    expect(fast!.length).toBe(RATE)
    expect(frequency(fast!, RATE, 200, RATE - 200)).toBeCloseTo(800, -1)
    const [slow] = changeSpeed([sine(400, 1, RATE)], 0.5)
    expect(slow!.length).toBe(2 * RATE)
    expect(frequency(slow!, RATE, 400, 2 * RATE - 400)).toBeCloseTo(200, -1)
  })

  it('the envelope moves the gain in a straight line in dB through its points', () => {
    const [out] = envelope([fill(4 * RATE, 1)], RATE, [
      { at: 1, db: 0 },
      { at: 2, db: -20 },
      { at: 3, db: -20 },
    ])
    const db = (i: number) => 20 * Math.log10(out![i]!)
    expect(db(RATE / 2)).toBeCloseTo(0, 6)
    expect(db(1.5 * RATE)).toBeCloseTo(-10, 3)
    expect(db(2.5 * RATE)).toBeCloseTo(-20, 3)
    expect(db(4 * RATE - 1)).toBeCloseTo(-20, 3)
  })

  it('channels, speed and envelope ops run on the range as one undo step and name a bad point', async () => {
    const left = fill(4 * RATE, 0.5)
    const doc = AudioDoc.fromChannels([left, fill(4 * RATE, 0.1)], RATE, 'Voice')
    const id = doc.tracks[0]!.id
    const result = await applyAudioOps(doc, [
      { op: 'channels', mode: 'swap', from: 0, to: 1 },
      { op: 'envelope', from: 1, to: 3, startDb: 0, endDb: -6 },
      { op: 'speed', from: 3, to: 4, speed: 200 },
    ])
    expect('failure' in result ? result.failure : null).toBeNull()
    const [l, r] = doc.renderTrack(id, 0, doc.length)
    expect(l![0]).toBeCloseTo(0.1, 6)
    expect(r![0]).toBeCloseTo(0.5, 6)
    expect(20 * Math.log10(l![3 * RATE - 1]! / 0.5)).toBeCloseTo(-6, 1)
    expect(doc.length).toBe(3.5 * RATE)
    expect(doc.undo()).toBe(true)
    expect(doc.canUndo).toBe(false)
    const bad = await applyAudioOps(doc, [
      {
        op: 'envelope',
        points: [
          { at: 2, db: 0 },
          { at: 1, db: -6 },
        ],
      },
    ])
    expect(bad).toMatchObject({ failure: { index: 0, op: 'envelope' } })
    if ('failure' in bad) expect(bad.failure.error).toContain('points: 1.at')
    const mono = AudioDoc.fromChannels([fill(RATE, 0.5)], RATE, 'Mono')
    const swap = await applyAudioOps(mono, [{ op: 'channels', mode: 'swap' }])
    if ('failure' in swap) expect(swap.failure.error).toContain('two channels')
    else expect.unreachable('swap on one channel is refused')
  })
})
