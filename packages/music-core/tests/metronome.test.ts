// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  arrange,
  metronomeClicks,
  newScore,
  renderMetronome,
  renderScore,
  serializeText,
} from '../src'
import { undoable } from './helpers'

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9

describe('music metronome', () => {
  it('music metronome clicks each beat, accents beat 1 and follows tempo changes', () => {
    const doc = undoable(newScore(), [{ op: 'set_bar', section: 'a', bar: 3, tempo: 120 }])
    const { clicks, countInSeconds } = metronomeClicks(arrange(doc))
    expect(countInSeconds).toBe(0)
    expect(clicks).toHaveLength(16)
    expect(clicks.filter((c) => c.accent).map((c) => c.beat)).toEqual([0, 4, 8, 12])
    // 100 BPM for two bars, then 120
    expect(close(clicks[1]!.seconds, 0.6)).toBe(true)
    expect(close(clicks[8]!.seconds, 4.8)).toBe(true)
    expect(close(clicks[9]!.seconds - clicks[8]!.seconds, 0.5)).toBe(true)
    expect(clicks.every((c) => !c.countIn)).toBe(true)
  })

  it('music metronome counts in one or two bars at the opening tempo and meter', () => {
    const doc = undoable(newScore(), [{ op: 'set_global', timeSig: [3, 4], bpm: 120 }])
    const one = metronomeClicks(arrange(doc), { countIn: 1 })
    expect(one.countInSeconds).toBe(1.5)
    const counting = one.clicks.filter((c) => c.countIn)
    expect(counting.map((c) => [c.beat, c.seconds, c.accent])).toEqual([
      [-3, -1.5, true],
      [-2, -1, false],
      [-1, -0.5, false],
    ])
    const two = metronomeClicks(arrange(doc), { countIn: 2 })
    expect(two.countInSeconds).toBe(3)
    expect(two.clicks.filter((c) => c.countIn && c.accent).map((c) => c.beat)).toEqual([-6, -3])
  })

  it('music metronome clicks dotted quarters in 6/8 and counts a pickup back from its end', () => {
    const compound = undoable(newScore(), [{ op: 'set_global', timeSig: [6, 8] }])
    const clicks = metronomeClicks(arrange(compound)).clicks
    expect(clicks.slice(0, 4).map((c) => [c.beat, c.accent])).toEqual([
      [0, true],
      [1.5, false],
      [3, true],
      [4.5, false],
    ])
    // a pickup of a dotted quarter in 4/4: one click on beat 4, then bar 2's beat 1
    const pickup = undoable(newScore(), [{ op: 'set_bar', section: 'a', bar: 1, partial: 72 }])
    const p = metronomeClicks(arrange(pickup), { countIn: 1 }).clicks
    expect(p.filter((c) => c.countIn)).toHaveLength(4)
    expect(
      p
        .filter((c) => !c.countIn)
        .slice(0, 3)
        .map((c) => [c.beat, c.accent]),
    ).toEqual([
      [0.5, false],
      [1.5, true],
      [2.5, false],
    ])
  })

  it('music render adds the metronome only when asked', () => {
    const doc = newScore()
    const text = serializeText(doc)
    const plain = renderScore(doc, { sampleRate: 8000 })
    const clicked = renderScore(doc, { sampleRate: 8000, metronome: {} })
    expect(clicked.left.length).toBe(plain.left.length)
    expect(clicked.left.some((x, i) => x !== plain.left[i])).toBe(true)
    // with a count-in the piece starts that much later
    const counted = renderScore(doc, { sampleRate: 8000, metronome: { countIn: 1 } })
    expect(counted.left.length).toBe(plain.left.length + 2.4 * 8000)
    expect(serializeText(doc)).toBe(text)
    const alone = renderMetronome(doc, { countIn: 2, sampleRate: 8000 })
    expect(alone.countInSeconds).toBe(4.8)
    expect(Math.abs(alone.left[10]!)).toBeGreaterThan(0)
    expect(alone.left).toEqual(alone.right)
    // the clicks are made at render time: the document has no trace of them
    expect(text).not.toContain('metronome')
  })
})
