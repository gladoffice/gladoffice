// SPDX-License-Identifier: Apache-2.0
// The beat of a sound file (docs/spec/photo-film.md, The film).
import { expect, it } from 'vitest'
import { mulberry32 } from '../animation/random'
import { hearBeat } from './heard-beat'

const RATE = 22_050

/** a drum pattern under a held chord: a low drum on each bar's first beat, ticks on the halves */
function band(bpm: number, first: number, seconds = 40): Float32Array {
  const out = new Float32Array(seconds * RATE)
  const rand = mulberry32(7)
  for (let i = 0; i < out.length; i++)
    out[i] = 0.05 * Math.sin((2 * Math.PI * 330 * i) / RATE) + 0.01 * (rand() - 0.5)
  const hit = (at: number, sound: (t: number) => number) => {
    const from = Math.round(at * RATE)
    for (let i = 0; i < RATE * 0.12 && from + i < out.length; i++)
      out[from + i]! += sound(i / RATE) * Math.exp((-30 * i) / RATE)
  }
  for (let k = 0; first + (k * 30) / bpm < seconds; k++) {
    const at = first + (k * 30) / bpm
    if (k % 8 === 0) hit(at, (t) => 0.8 * Math.sin(2 * Math.PI * 70 * t))
    else if (k % 2 === 0) hit(at, (t) => 0.5 * Math.sin(2 * Math.PI * 400 * t))
    hit(at, () => 0.08 * (rand() - 0.5))
  }
  return out
}

/** ms into the file where the first whole bar starts */
const barStart = ({ bpm, pieceStart }: { bpm: number; pieceStart: number }) =>
  240_000 / bpm - pieceStart

it('hears the tempo and the first beat of a bar', () => {
  for (const [bpm, first] of [
    [120, 0.31],
    [84, 1.1],
    [150, 0.05],
  ] as const) {
    const beat = hearBeat([band(bpm, first)], RATE)!
    expect(beat.bpm).toBeCloseTo(bpm, 0)
    expect(beat.beatsPerBar).toBe(4)
    expect(Math.abs(barStart(beat) - first * 1000)).toBeLessThan(25)
  }
})

it('hears a tempo that is no whole number', () => {
  const beat = hearBeat([band(127.4, 0.2, 90)], RATE)!
  // still on the beat after a minute and a half
  expect(Math.abs((90 * beat.bpm) / 60 - (90 * 127.4) / 60)).toBeLessThan(0.06)
})

it('looks for the tempo in the first part only, and is exact to the end', () => {
  const beat = hearBeat([band(127.4, 0.2, 170)], RATE)!
  expect(Math.abs((170 / 60) * (beat.bpm - 127.4))).toBeLessThan(0.06)
  // another tempo after the first part does not win
  const two = band(100, 0.2, 100)
  two.set(band(140, 0.2, 50), 50 * RATE)
  expect(hearBeat([two], RATE)?.bpm ?? 100).toBeCloseTo(100, 0)
})

it('hears no beat in noise or silence', () => {
  const rand = mulberry32(3)
  const noise = Float32Array.from({ length: 30 * RATE }, () => rand() - 0.5)
  expect(hearBeat([noise], RATE)).toBeNull()
  expect(hearBeat([new Float32Array(30 * RATE)], RATE)).toBeNull()
  expect(hearBeat([new Float32Array(100)], RATE)).toBeNull()
  expect(hearBeat([], RATE)).toBeNull()
})
