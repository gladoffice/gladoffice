// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { loadSinging } from '../../src/sing/on-use'
import {
  herPhoneOf,
  phoneOf,
  phoneSeconds,
  type PhoneName,
  type VowelName,
} from '../../src/sing/phones'
import type { PhraseNote } from '../../src/sing/phrases'
import { SINGERS } from '../../src/synth/instruments/singer'
import { biquad, mtof, type Voice } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import { cents, checkFamily, pitchOf, rms, rmsAt } from './family'

const SR = 44_100
await loadSinging()

checkFamily('singers', SINGERS, {
  budget: 40,
  sustained: ['singer', 'singerHigh'],
  pitchParams: { singer: { vibratoDepth: 0 }, singerHigh: { vibratoDepth: 0 } },
})

function phrase(
  notes: PhraseNote[],
  params: Record<string, number> = {},
  voice: Voice = SINGERS.singer,
): Float64Array {
  const p = {
    ...Object.fromEntries(Object.entries(voice.params).map(([k, s]) => [k, s.default])),
    vibratoDepth: 0,
    ...params,
  }
  const hold = notes.at(-1)!.end
  const n = Math.ceil(voice.seconds(p, hold) * SR)
  const midi = notes[0]!.midi
  return voice.render({
    f: mtof(midi),
    midi,
    hold,
    vel: 1,
    p,
    sr: SR,
    n,
    rng: mulberry32(1),
    phrase: notes,
  })
}
const vowel = (held: VowelName, midi: number): PhraseNote[] => [
  { at: 0, end: 1, midi, vel: 1, syllable: { on: [], held, off: [] } },
]
/** The level from `from` to `to` seconds in a band around `hz`. */
function band(x: Float64Array, hz: number, from: number, to: number, q = 4): number {
  const y = x.slice()
  biquad(y, 'bandpass', hz, q, SR)
  return rmsAt(y, from, to)
}

it("the singer's vowels have their resonances where the table says", () => {
  // the mouth of a singer an octave below middle C is the table's own
  for (const held of ['IY', 'AA', 'UW', 'EH'] as const) {
    const x = phrase(vowel(held, 41), { breath: 0 })
    const [, f2] = phoneOf(held).f
    const at = band(x, f2, 0.3, 0.9, 8)
    expect(at, held).toBeGreaterThan(band(x, f2 * 1.3, 0.3, 0.9, 8))
  }
})

it('a nasal vowel has a gap where the plain one is full, and is as loud', () => {
  const singers = [SINGERS.singer, SINGERS.singerHigh]
  for (const [i, midi] of [41, 60, 69, 79].entries()) {
    const voice = singers[i >> 1]!
    const [plain, nasal] = (['AA', 'AA*'] as const).map((held) =>
      phrase(vowel(held, midi), { breath: 0 }, voice),
    ) as [Float64Array, Float64Array]
    expect(rmsAt(nasal, 0.3, 0.9) / rmsAt(plain, 0.3, 0.9), `${midi}`).toBeCloseTo(1, 0)
    const sounding = nasal.subarray(0.3 * SR)
    expect(Math.abs(cents(pitchOf(sounding, mtof(midi)), mtof(midi))), `${midi}`).toBeLessThan(5)
    if (i) continue
    const share = (x: Float64Array, hz: number) => band(x, hz, 0.3, 0.9, 8) / rmsAt(x, 0.3, 0.9)
    expect(share(nasal, 470)).toBeLessThan(0.6 * share(plain, 470))
    expect(share(nasal, 260)).toBeGreaterThan(share(plain, 260))
  }
})

it("the high singer's vowels have a woman's resonances and a softer pulse", () => {
  const high = (held: VowelName, midi: number) =>
    phrase(vowel(held, midi), { breath: 0 }, SINGERS.singerHigh)
  // the table is for speech near A3; two octaves lower the harmonics lie close enough to show it
  for (const held of ['IY', 'AA', 'EH'] as const) {
    const x = high(held, 33)
    const hers = herPhoneOf(held).f[1]
    expect(hers, held).toBeGreaterThan(phoneOf(held).f[1] * 1.1)
    expect(band(x, hers, 0.3, 0.9, 8), held).toBeGreaterThan(band(x, hers * 1.3, 0.3, 0.9, 8))
  }
  const first = (x: Float64Array) => band(x, 220, 0.3, 0.9, 12) / band(x, 440, 0.3, 0.9, 12)
  const his = phrase(vowel('AA', 57), { breath: 0 })
  expect(first(high('AA', 57))).toBeGreaterThan(1.4 * first(his))
})

it('the singer keeps every note of a phrase in tune', () => {
  const pitches = [48, 60, 55, 72]
  const x = phrase(
    pitches.map((midi, i) => ({
      at: i * 0.6,
      end: (i + 1) * 0.6,
      midi,
      vel: 1,
      ...(i % 2 ? {} : { syllable: { on: ['N'], held: 'A', off: [] } }),
    })),
  )
  pitches.forEach((midi, i) => {
    const part = x.subarray(Math.round((i * 0.6 + 0.25) * SR), Math.round((i * 0.6 + 0.5) * SR))
    expect(Math.abs(cents(pitchOf(part, mtof(midi)), mtof(midi))), `note ${i}`).toBeLessThan(10)
  })
})

it('an s is noise above 4 kHz and a t is a silence', () => {
  const between = (on: PhoneName) =>
    phrase([
      { at: 0, end: 0.5, midi: 50, vel: 1, syllable: { on: [], held: 'A', off: [] } },
      { at: 0.5, end: 1, midi: 50, vel: 1, syllable: { on: [on], held: 'A', off: [] } },
    ])
  const s = between('S')
  expect(band(s, 7000, 0.42, 0.48)).toBeGreaterThan(5 * band(s, 7000, 0.2, 0.3))
  const t = between('T')
  expect(rms(t.subarray(0.425 * SR, 0.44 * SR))).toBeLessThan(0.1 * rmsAt(t, 0.2, 0.3))
})

it('k bursts higher before "ee" than before "oh"', () => {
  // the burst's share of high sound; the breath and the vowel come after it
  const high = (held: VowelName) => {
    const x = phrase([
      { at: 0, end: 0.5, midi: 50, vel: 1, syllable: { on: [], held: 'A', off: [] } },
      { at: 0.5, end: 1, midi: 50, vel: 1, syllable: { on: ['K'], held, off: [] } },
    ])
    const breath = phoneOf('K').d / 2
    const [from, to] = [0.5 - breath - 0.012, 0.5 - breath]
    return band(x, 2900, from, to) / band(x, 1500, from, to)
  }
  expect(high('IY')).toBeGreaterThan(3 * high('O'))
})

it('a Chinese ch hisses about twice as long as zh', () => {
  const [, ch] = phoneSeconds(['T', 'SH'])
  const [, zh] = phoneSeconds(['D', 'SH'])
  expect(ch! / zh!).toBeGreaterThan(1.7)
})

it('vowels are equally loud from low to high', () => {
  const voices = [
    [SINGERS.singer, [45, 57, 69, 81]],
    [SINGERS.singerHigh, [52, 64, 76, 88]],
  ] as const
  for (const [voice, pitches] of voices) {
    const levels = pitches.flatMap((midi) =>
      (['IY', 'A', 'UW'] as const).map(
        (held) => 20 * Math.log10(rmsAt(phrase(vowel(held, midi), {}, voice), 0.3, 0.9)),
      ),
    )
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(2)
  }
})
