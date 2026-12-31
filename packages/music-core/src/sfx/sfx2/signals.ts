// SPDX-License-Identifier: Apache-2.0
/**
 * Ringtones, alarms, timers and signals at home (docs/spec/sound-effects.md), then those of
 * streets and stations from signals-public.ts. Every tune is made for this library; no phone's,
 * operator's or authority's own signal is copied.
 */
import { mulberry32 } from '../../synth/prng'
import { mix, swell, type Signal } from '../dsp'
import type { Sfx1Module as Sfx2Sound } from '../sfx1/types'
import { type Mode } from './kit'
import { between, clack, punch, sound, type Peak, type Take } from './machines-kit'
import { line as curve } from './kit'
import {
  CUT,
  PIEZO,
  bed,
  beep,
  chimed,
  ding,
  dying,
  heard,
  hz,
  line,
  marimba,
  play,
  pluck,
} from './signals-kit'
import { publicSignals } from './signals-public'

/** a soft bell of a ringtone or an app: two pure tones and a short glint */
function softBell(c: Take, note: number, tau: number): Signal {
  const f = hz(note)
  const modes: Mode[] = [
    [f, 1, tau],
    [2.0015 * f, 0.3, tau * 0.6],
    [3.01 * f, 0.12, tau * 0.35],
    [5.4 * f, 0.06, tau * 0.12],
  ]
  return chimed(c, modes, 3000, 0.02, 0.003)
}

/** a bright synthesizer note: two saws whose upper harmonics close quickly */
function lead(c: Take, note: number, seconds: number): Signal {
  const saw = Array.from({ length: 24 }, (_, k) => 1 / (k + 1))
  const p = c.part(seconds)
  const x = mix(p.tone(hz(note), saw), p.tone(hz(note) * 1.004, saw), c.sr, 0, 0.8)
  const open = (t: number) => 900 + 5200 * Math.exp(-t / 0.07)
  return p.shape(p.filter(x, 'low', open, 1.2), (t) => Math.min(1, t / 0.006, (seconds - t) / 0.09))
}

/** a looped tune starts this long after the cut, so that the join falls between two notes */
const EARLY = 0.025

/** a sung bowl or gong: pairs of modes a fraction of a hertz apart, so that it beats slowly */
function bowl(c: Take, f: number, tau: number, felt: number): Signal {
  const modes: Mode[] = [
    [f, 1, tau],
    [f + 0.7, 0.6, tau],
    [2.74 * f, 0.55, tau * 0.6],
    [2.74 * f + 1.1, 0.3, tau * 0.6],
    [5.15 * f, 0.22, tau * 0.3],
    [8.1 * f, 0.07, tau * 0.12],
  ]
  return chimed(c, modes, 900, 0.04, felt)
}

const phones: Sfx2Sound[] = [
  sound(
    'ringtone-marimba-loop',
    'interface',
    'Wooden ringtone',
    'ringmari',
    4.8,
    'phone, call, wooden, ring, cheerful',
    (c) => {
      const out = c.silence()
      const tune = [
        65, 0, 72, 69, 0, 74, 72, 0, 67, 0, 74, 70, 0, 77, 74, 0, 69, 0, 76, 72, 79, 0, 77, 76,
      ]
      tune.forEach(
        (note, k) => note && play(c, out, marimba(c, note + 12, 0.2), EARLY + k * 0.2, 0.9),
      )
      const bass: [number, number][] = [
        [0, 53],
        [3, 60],
        [6, 57],
        [8, 55],
        [11, 62],
        [14, 58],
        [16, 57],
        [19, 64],
        [22, 60],
      ]
      for (const [k, note] of bass) play(c, out, marimba(c, note, 0.34), EARLY + k * 0.2, 0.75)
      return punch(c.room(out, 0.5, 0.25), 1.5)
    },
    CUT,
  ),
  sound(
    'ringtone-bells-loop',
    'interface',
    'Soft bells ringtone',
    'ringbell',
    6,
    'phone, call, calm, gentle, ring',
    (c) => {
      const out = c.silence()
      const tune = [76, 83, 80, 73, 80, 76, 78, 85, 81, 71, 78, 75]
      tune.forEach((note, k) =>
        play(c, out, softBell(c, note, 0.75), EARLY + k * 0.5, k % 3 ? 0.7 : 0.9),
      )
      const low = [64, 61, 66, 59]
      low.forEach((note, k) => play(c, out, softBell(c, note, 1), EARLY + k * 1.5, 0.4))
      return c.room(out, 1.6, 0.35)
    },
    CUT,
  ),
  sound(
    'ringtone-plucked-loop',
    'interface',
    'Plucked ringtone',
    'ringpluk',
    4.48,
    'phone, call, strings, guitar, ring',
    (c) => {
      const out = c.silence()
      const bars = [
        [62, 69, 74, 78, 81, 78, 74, 69],
        [59, 66, 71, 74, 78, 74, 71, 73],
        [55, 67, 71, 74, 79, 74, 71, 67],
        [57, 64, 69, 73, 76, 81, 79, 76],
      ]
      bars.flat().forEach((note, k) => {
        const first = k % 8 === 0
        play(c, out, pluck(c, note, first ? 0.8 : 0.42), EARLY + k * 0.14, first ? 1 : 0.7)
      })
      return punch(c.room(out, 0.6, 0.2), 1.5)
    },
    CUT,
  ),
  sound(
    'ringtone-synth-loop',
    'interface',
    'Bright synth ringtone',
    'ringsyn',
    4,
    'phone, call, electronic, dance, ring',
    (c) => {
      const out = c.silence()
      // sixteenths: a line in threes against chords on the first beat and its echo
      const roots = [57, 53, 60, 55]
      const third = [15, 16, 16, 16]
      for (let k = 0; k < 32; k++) {
        const bar = Math.floor(k / 8)
        const step = [0, 7, 12, third[bar]!, 7, 12, 19, 12][k % 8]!
        const t = EARLY + k * 0.125
        play(c, out, lead(c, roots[bar]! + step + 12, 0.2), t, k % 3 && k < 31 ? 0.5 : 0.75)
        if (k % 8 === 0 || k % 8 === 3)
          for (const tone of [0, 7, third[bar]!])
            play(c, out, lead(c, roots[bar]! + tone, 0.34), t, 0.36)
      }
      return punch(c.room(out, 0.7, 0.18, 5000), 1.6)
    },
    CUT,
  ),
  sound(
    'ringtone-digital-loop',
    'interface',
    'Digital ringtone',
    'ringdigi',
    4.16,
    'phone, call, beeps, retro mobile, ring',
    (c) => {
      const out = c.silence()
      // one voice, as the first mobile phones had
      const tune = [
        83, 0, 83, 88, 0, 86, 83, 0, 81, 0, 83, 86, 83, 0, 79, 0, 81, 0, 81, 86, 0, 84, 81, 0, 79,
        81, 83, 0, 78, 81, 85, 86,
      ]
      const amps = [1, 0.1, 0.5, 0.06, 0.26, 0.04, 0.14]
      tune.forEach((note, k) => {
        const seconds = tune[(k + 1) % 32] ? 0.12 : 0.19
        if (note) play(c, out, beep(c, hz(note), seconds, amps, 0.004), EARLY + k * 0.13, 0.7)
      })
      const shell: Peak[] = [
        [1500, 1.5, 0.8],
        [3300, 2.5, 0.7],
      ]
      return c.room(c.peaks(out, shell, 0.3), 0.45, 0.25)
    },
    CUT,
  ),
  sound(
    'call-waiting',
    'interface',
    'Call waiting',
    'callwait',
    2,
    'phone, second call, beep, line, hold',
    (c) => {
      const out = c.silence()
      const tone = beep(c, 1400, 0.13, [1, 0.06, 0.04], 0.012)
      for (const t of [0.05, 0.28, 1.4, 1.63]) play(c, out, tone, t, 0.6)
      return line(c, bed(c, out, 1100, 0.012))
    },
  ),
]

const alarms: Sfx2Sound[] = [
  sound(
    'gentle-wake-up',
    'interface',
    'Gentle wake-up',
    'wakeup',
    3.5,
    'alarm, morning, calm, sunrise, soft',
    (c) => {
      const out = c.silence()
      const rise = curve([0, 0], [1.6, 1], [2.5, 0.8], [3.5, 0])
      for (const note of [57, 64, 69, 73])
        for (const drift of [0.9985, 1.0015])
          mix(out, c.shape(c.tone(hz(note) * drift, [1, 0.3, 0.12, 0.05]), rise), c.sr, 0, 0.09)
      const tune: [number, number, number][] = [
        [0.02, 69, 0.5],
        [0.45, 73, 0.6],
        [0.88, 76, 0.7],
        [1.31, 81, 0.85],
        [1.95, 80, 0.7],
        [2.38, 76, 0.6],
      ]
      for (const [t, note, g] of tune) play(c, out, softBell(c, note, 0.6), t, g * 0.8)
      return c.shape(c.room(out, 1.6, 0.35), dying(3.5, 0.3))
    },
  ),
  sound(
    'morning-alarm-loop',
    'interface',
    'Morning alarm',
    'mornalrm',
    4,
    'wake up, phone alarm, ring, get up, clock',
    (c) => {
      const out = c.silence()
      // a call that climbs and insists: three quick notes and an answer, every second
      const calls = [
        [74, 78, 81, 86],
        [74, 78, 83, 86],
        [76, 79, 83, 88],
        [76, 81, 85, 88],
      ]
      calls.forEach((notes, bar) =>
        [0, 0.125, 0.25, 0.5, 0.625, 0.75, 0.875].forEach((t, k) => {
          const note = notes[k < 3 ? k : k % 2 ? 3 : 2]!
          play(c, out, pluck(c, note, 0.2), bar + t, 0.7)
          play(c, out, beep(c, hz(note), 0.09, PIEZO, 0.006), bar + t, 0.3)
        }),
      )
      return punch(c.room(out, 0.5, 0.22), 1.6)
    },
    CUT,
  ),
  sound(
    'meditation-begins',
    'music',
    'Meditation begins',
    'medbegin',
    3.5,
    'yoga, calm, gong, breath, mindfulness',
    (c) => {
      const out = play(c, c.silence(), bowl(c, 176, 1.7, 0.008), 0.01)
      // one slow breath in under the gong
      const breath = c.shape(c.hiss('band', curve([0, 420], [2.4, 900]), 0.8), swell(3.4, 1.2))
      mix(out, breath, c.sr, 0, 0.035)
      return c.shape(c.room(out, 2.4, 0.35), dying(3.5, 0.5))
    },
  ),
  sound(
    'meditation-ends',
    'music',
    'Meditation ends',
    'medends',
    3.5,
    'yoga, calm, bell, finish, mindfulness',
    (c) => {
      const out = c.silence()
      // three light strokes on a small bowl, each a little softer
      const strokes = [0.01, 0.85, 1.75]
      strokes.forEach((t, k) => play(c, out, bowl(c, 523, 0.75, 0.002), t, 1 - 0.16 * k))
      return c.shape(c.room(out, 2, 0.35), dying(3.5, 0.3))
    },
  ),
  sound(
    'interval-work',
    'interface',
    'Workout timer, start',
    'intwork',
    1.6,
    'workout, training, fitness, start, go',
    (c) => {
      const out = c.silence()
      const amps = [1, 0.2, 0.4, 0.1, 0.16]
      const rise = [74, 78, 81]
      rise.forEach((note, k) => play(c, out, beep(c, hz(note), 0.09, amps), 0.005 + k * 0.11))
      const go = beep(c, hz(86), 0.7, amps)
      c.part(0.7).shape(go, (t) => 0.8 + 0.2 * Math.cos(2 * Math.PI * 14 * t))
      return c.room(play(c, out, go, 0.335), 1, 0.3)
    },
  ),
  sound(
    'interval-rest',
    'interface',
    'Workout timer, rest',
    'intrest',
    2.1,
    'workout, training, fitness, pause, break',
    (c) => {
      const out = c.silence()
      const amps = [1, 0.22, 0.1]
      play(c, out, ding(c, hz(81), 0.36, 0.22, amps), 0.005)
      play(c, out, ding(c, hz(76), 0.36, 0.22, amps), 0.325)
      play(c, out, ding(c, hz(69), 1.1, 0.4, amps), 0.645)
      return c.room(out, 1, 0.3)
    },
  ),
]

const homes: Sfx2Sound[] = [
  sound(
    'smoke-alarm',
    'home',
    'Smoke alarm',
    'smokealm',
    2.9,
    'fire, detector, danger, beep, home',
    (c) => {
      const out = c.silence()
      // the pattern of three; the disc starts a little flat
      const pitch = (t: number) => 3150 * (1 - 0.012 * Math.exp(-t / 0.02))
      const cry = beep(c, pitch, 0.5, [1, 0.16, 0.22, 0.05, 0.06], 0.004)
      // it bites, then holds
      c.part(0.5).shape(cry, (t) => 0.5 + 0.7 * Math.exp(-t / 0.05))
      for (let k = 0; k < 3; k++) play(c, out, cry, 0.005 + k)
      return c.room(out, 0.9, 0.3, 6000)
    },
  ),
  sound(
    'burglar-alarm-loop',
    'home',
    'Burglar alarm',
    'burglar',
    4,
    'thief, break-in, siren, security, house',
    (c) => {
      // two sounders of one system that do not sweep at the same rate
      const horn = [1, 0.3, 0.34, 0.12, 0.1]
      const sweep = (rate: number, low: number) =>
        c.tone(
          heard(c, (t) => low * 1.75 ** ((t * rate) % 1)),
          horn,
        )
      const out = mix(sweep(6.5, 1750), c.filter(sweep(5.75, 1560), 'low', 2600), c.sr, 0, 0.35)
      return c.room(out, 1, 0.35, 5000)
    },
    CUT,
  ),
  sound(
    'shop-door-bell',
    'objects',
    'Shop door bell',
    'shopdoor',
    2.6,
    'customer, enter, store, jingle, visitor',
    (c) => {
      const out = c.silence()
      const draw = mulberry32(7)
      const brass: Mode[] = [
        [1960, 1, 0.4],
        [1961.6, 0.5, 0.4],
        [3310, 0.6, 0.24],
        [5240, 0.5, 0.15],
        [7420, 0.25, 0.08],
      ]
      const bell = chimed(c, brass, 5000, 0.2, 0.0004)
      // the leaf hits the bell, which swings out on its flat spring; closing stirs it again
      play(c, out, clack(c, 310, 0.02, 0.5), 0.005, 0.5)
      for (const [start, count, level] of [
        [0.03, 9, 1],
        [1.25, 5, 0.45],
      ] as const)
        for (let k = 0; k < count; k++) {
          const t = start + k * 0.105 + 0.018 * draw.next()
          play(c, out, bell, t, level * 0.76 ** k * (k % 2 ? 0.7 : 1))
        }
      play(c, out, clack(c, 150, 0.035, 0.3), 1.22, 0.7)
      return punch(c.shape(c.room(out, 0.6, 0.25), dying(2.6, 0.2)), 1.4)
    },
  ),
  sound(
    'intercom',
    'home',
    'Intercom call',
    'doortalk',
    2.4,
    'door, speaker, entrance, talk, building',
    (c) => {
      const voice = c.silence()
      // two notes from a small loudspeaker, then the channel opens on the street and shuts
      const amps = [1, 0.5, 0.4, 0.2, 0.2]
      play(c, voice, beep(c, 784, 0.32, amps, 0.01), 0.04, 0.7)
      play(c, voice, beep(c, 622, 0.45, amps, 0.01), 0.37, 0.7)
      const open = between(1, 2.12, 0.004)
      mix(voice, c.shape(c.hiss('band', 1300, 0.7), open), c.sr, 0, 0.16)
      mix(voice, c.shape(c.tone(100, [0.2, 0.5, 0.2, 0.6, 0.1, 0.5]), open), c.sr, 0, 0.12)
      for (const t of [1, 2.12]) play(c, voice, c.burst(1500, 0.7, 0.0004, 0.004), t, 1.6)
      const cone: Peak[] = [
        [900, 2, 0.6],
        [2300, 3, 0.7],
      ]
      const small = c.peaks(line(c, voice), cone, 0.4).map((v) => Math.tanh(1.8 * v))
      play(c, small, clack(c, 1250, 0.006, 0.8), 0.005, 0.7)
      play(c, small, clack(c, 980, 0.007, 0.8), 2.14, 0.6)
      return c.room(small, 0.5, 0.15)
    },
  ),
  sound(
    'washing-finished',
    'home',
    'Washing finished',
    'washdone',
    2.8,
    'laundry, machine, done, beep, home',
    (c) => {
      const out = c.silence()
      const tune: [number, number, number][] = [
        [0, 79, 1],
        [1, 83, 1],
        [2, 81, 1],
        [3, 86, 2],
        [5, 83, 1],
        [6, 84, 1],
        [7, 78, 1],
        [8, 79, 4],
      ]
      for (const [step, note, length] of tune) {
        const seconds = length * 0.17 - 0.025
        const x = beep(c, hz(note), seconds, PIEZO, 0.004)
        c.part(seconds).shape(x, (t) => 0.4 + 0.6 * Math.exp(-t / 0.12))
        play(c, out, x, 0.005 + step * 0.17)
      }
      // the door's lock lets go
      play(c, out, clack(c, 720, 0.012, 0.8), 2.42, 0.8)
      play(c, out, clack(c, 190, 0.03, 0.3), 2.43, 0.5)
      return c.room(out, 0.45, 0.25)
    },
  ),
  sound(
    'fridge-open',
    'kitchen',
    'Fridge left open',
    'fridge',
    3.2,
    'warning, beep, kitchen, refrigerator, forgotten',
    (c) => {
      const out = c.silence()
      const pip = beep(c, 2350, 0.11, PIEZO, 0.006)
      for (const start of [0.15, 1.25, 2.35])
        for (const t of [0, 0.2]) play(c, out, pip, start + t, 0.5)
      // the compressor runs on
      const hum = c.tone(50, [0.3, 1, 0.3, 0.6, 0.2, 0.35, 0.1, 0.15])
      mix(out, c.shape(hum, between(0, 3.2, 0.12)), c.sr, 0, 0.06)
      return c.room(bed(c, out, 420, 0.025), 0.4, 0.2)
    },
  ),
]

export const signals: Sfx2Sound[] = [...phones, ...alarms, ...homes, ...publicSignals]
