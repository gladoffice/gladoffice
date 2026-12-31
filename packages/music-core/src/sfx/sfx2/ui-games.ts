// SPDX-License-Identifier: Apache-2.0
/**
 * More interface sounds, with those of games.ts after them (docs/spec/sound-effects.md):
 * small physical events (a latch, a piezo buzzer, paper, a wooden tile) or soft mallet notes.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, lowpass, mix, noise, shape, svf, swell, tone, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { games } from './games'
import {
  TAU,
  midi,
  glide,
  gate,
  PIEZO,
  play,
  puff,
  strike,
  mallet,
  room,
  wrap,
  fork,
  soften,
  sound,
  type Curve,
} from './ui-games-kit'

/** a small steel bolt meeting its stop */
const BOLT: [number, number, number][] = [
  [1840, 0.6, 0.011],
  [2960, 0.45, 0.008],
  [4710, 0.3, 0.005],
]

const unlock = sound(
  'unlock',
  'interface',
  'Unlock',
  0.5,
  ['unlock', 'open', 'access', 'security', 'phone'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    puff(out, sr, rng, 0.004, 2600, 1.2, 0.001, 0.005, 0.7)
    strike(out, sr, 0.004, BOLT, 0.35)
    puff(out, sr, rng, 0.015, 3400, 1.5, 0.03, 0.012, 0.16)
    puff(out, sr, rng, 0.075, 3600, 1.2, 0.001, 0.004, 0.8)
    strike(
      out,
      sr,
      0.075,
      BOLT.map(([hz, a, tau]) => [hz * 1.32, a, tau * 1.5]),
      0.5,
    )
    mallet(out, sr, 0.082, midi(76), 0.045, 0.5)
    return mallet(out, sr, 0.15, midi(83), 0.075, 0.6)
  },
)

const lock = sound(
  'lock',
  'interface',
  'Lock',
  0.36,
  ['lock', 'secure', 'close', 'security', 'phone'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    puff(out, sr, rng, 0.004, 3300, 1.2, 0.001, 0.004, 0.6)
    strike(out, sr, 0.004, BOLT, 0.35)
    puff(out, sr, rng, 0.012, 2300, 1.5, 0.028, 0.008, 0.16)
    // the bolt lands in the frame: low, heavy and short
    puff(out, sr, rng, 0.066, 1500, 0.9, 0.001, 0.006, 0.9)
    strike(
      out,
      sr,
      0.066,
      BOLT.map(([hz, a, tau]) => [hz * 0.72, a, tau * 0.9]),
      0.5,
    )
    strike(
      out,
      sr,
      0.066,
      [
        [205, 1, 0.034],
        [388, 0.7, 0.022],
        [655, 0.4, 0.014],
      ],
      0.9,
    )
    return soften(out, 3)
  },
)

/** a plug's shell sliding on its socket, `out` or in */
function plug(out: Signal, sr: number, rng: Random, at: number, pull: boolean) {
  if (pull) {
    puff(out, sr, rng, at, 2100, 1, 0.001, 0.005, 0.9)
    strike(
      out,
      sr,
      at,
      [
        [620, 0.8, 0.009],
        [1490, 0.5, 0.006],
      ],
      0.6,
    )
    puff(out, sr, rng, at + 0.008, 3000, 1.2, 0.012, 0.012, 0.3)
  } else {
    puff(out, sr, rng, at, 3000, 1.2, 0.03, 0.006, 0.3)
    puff(out, sr, rng, at + 0.04, 1900, 1, 0.001, 0.006, 0.9)
    strike(
      out,
      sr,
      at + 0.04,
      [
        [540, 0.8, 0.012],
        [1320, 0.5, 0.008],
      ],
      0.7,
    )
  }
}

const SOFT = [1, 0.28, 0.1, 0.03]

const connect = sound(
  'connect',
  'interface',
  'Connect',
  0.75,
  ['connect', 'plug in', 'device', 'join', 'online'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    plug(out, sr, rng, 0.004, false)
    // two voices start far apart, slide towards each other and lock into a fifth
    const amp: Curve = (t) =>
      Math.min(1, 0.25 + t / 0.12) * gate(0.66, 0.008)(t) * Math.exp(-Math.max(0, t - 0.13) / 0.1)
    play(out, sr, 0.05, 0.66, glide(midi(57), midi(67), 0.13), amp, SOFT, 0.7)
    return play(out, sr, 0.05, 0.66, glide(midi(84), midi(74), 0.13), amp, SOFT, 0.55)
  },
)

const disconnect = sound(
  'disconnect',
  'interface',
  'Disconnect',
  0.65,
  ['disconnect', 'unplug', 'device', 'leave', 'offline'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    plug(out, sr, rng, 0.004, true)
    // the fifth of Connect comes apart: the upper voice is lost at once, the lower one sinks
    play(out, sr, 0.02, 0.3, glide(midi(74), midi(81), 0.16), hit(0.006, 0.05), SOFT, 0.6)
    return play(out, sr, 0.02, 0.6, glide(midi(67), midi(60), 0.26), hit(0.006, 0.12), SOFT, 0.9)
  },
)

const refresh = sound(
  'refresh',
  'interface',
  'Refresh',
  0.6,
  ['refresh', 'reload', 'update', 'sync', 'spin'],
  (sr, rng, seconds) => {
    // two turns of an arrow: the air band goes round with it, the second turn faster and higher
    const turn: Curve = (t) => (t < 0.24 ? t / 0.24 : 1 + Math.min(1, (t - 0.24) / 0.17))
    const round: Curve = (t) => 0.5 - 0.5 * Math.cos(TAU * turn(t))
    const n = Math.round(0.42 * sr)
    const air = svf(
      noise(n, rng),
      sr,
      'band',
      (t) => 700 * 2 ** (0.5 * turn(t) + 1.6 * round(t)),
      2.2,
    )
    shape(air, sr, (t) => gate(0.42, 0.02)(t) * (0.12 + 0.88 * round(t)))
    const out = mix(buffer(seconds, sr), air, sr, 0, 1.7)
    mallet(out, sr, 0.405, midi(81), 0.045, 0.7)
    return out
  },
)

const scanBeep = sound(
  'scan-beep',
  'interface',
  'Scan beep',
  0.13,
  ['scan', 'barcode', 'beep', 'checkout', 'shop'],
  (sr, _rng, seconds) => play(buffer(seconds, sr), sr, 0.002, 0.1, 2730, gate(0.1, 0.004), PIEZO),
)

const countdownBeep = sound(
  'countdown-beep',
  'interface',
  'Countdown',
  2.4,
  ['countdown', 'start', 'race', 'beep', 'ready', 'timer'],
  (sr, _rng, seconds) => {
    const out = buffer(seconds, sr)
    const amps = [1, 0.1, 0.24, 0.04, 0.08]
    const short: Curve = (t) => gate(0.19, 0.005)(t) * (0.55 + 0.45 * Math.exp(-t / 0.05))
    for (let k = 0; k < 3; k++) play(out, sr, 0.004 + k * 0.55, 0.19, 523.25, short, amps)
    const go: Curve = (t) =>
      gate(0.72, 0.006)(t) * (0.8 * Math.exp(-t / 0.3) + 0.4 * Math.exp(-t / 0.05))
    return play(out, sr, 0.004 + 3 * 0.55, 0.72, 1046.5, go, amps)
  },
  'countdown',
)

const timerDone = sound(
  'timer-done',
  'interface',
  'Timer done',
  1.5,
  ['timer', 'kitchen', 'alarm', 'beep', 'finished', 'time up'],
  (sr, _rng, seconds) => {
    const out = buffer(seconds, sr)
    const pip: Curve = (t) => gate(0.058, 0.003)(t) * (0.55 + 0.45 * Math.exp(-t / 0.012))
    for (const start of [0.004, 0.83])
      for (let k = 0; k < 4; k++) play(out, sr, start + k * 0.12, 0.058, 2048, pip, PIEZO)
    // the kitchen's hard walls keep it from sounding like a test tone
    return room(out, sr, 0.25, 0.16)
  },
)

const incomingCall = sound(
  'incoming-call-loop',
  'interface',
  'Incoming call',
  4,
  ['phone', 'ringtone', 'call', 'ring', 'loop'],
  (sr, _rng, seconds) => {
    const out = buffer(seconds + 1.6, sr)
    // [eighth, note, level], 120 a minute; the first one falls after the join
    const tune: [number, number, number][] = [
      [0, 74, 1],
      [1, 81, 0.75],
      [2, 78, 0.85],
      [3.5, 76, 0.7],
      [4, 83, 0.95],
      [5, 81, 0.75],
      [6.5, 78, 0.7],
      [8, 71, 1],
      [9, 78, 0.75],
      [10, 81, 0.85],
      [11.5, 78, 0.7],
      [12, 76, 0.95],
      [13, 73, 0.75],
      [14, 69, 0.7],
      [15, 73, 0.75],
    ]
    for (const [step, note, level] of tune) {
      const at = 0.09 + step * 0.25
      mallet(out, sr, at, midi(note), 0.17, level)
      mallet(out, sr, at + 0.004, midi(note + 12) * 1.002, 0.09, 0.28 * level)
    }
    for (const [step, note] of [
      [0, 50],
      [4, 55],
      [8, 47],
      [12, 57],
    ] as const)
      play(out, sr, 0.09 + step * 0.25, 1.5, midi(note), hit(0.012, 0.3), [1, 0.5, 0.2, 0.08], 0.5)
    return wrap(room(out, sr, 0.7, 0.18), sr, seconds)
  },
  'callloop',
)

/** a hollow, one-gesture blip: odd harmonics, as a stopped pipe */
const blip = (out: Signal, sr: number, at: number, from: number, to: number, tau: number) =>
  play(out, sr, at, tau * 8, glide(from, to, 0.055), hit(0.007, tau), [1, 0.03, 0.17, 0, 0.04])

const micOn = sound(
  'mic-on',
  'interface',
  'Microphone on',
  0.3,
  ['microphone', 'unmute', 'voice', 'record', 'call'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    puff(out, sr, rng, 0.002, 900, 0.8, 0.001, 0.005, 0.35)
    strike(out, sr, 0.002, [[170, 0.6, 0.014]])
    return blip(out, sr, 0.02, 440, 740, 0.034)
  },
  'micon',
)

const micOff = sound(
  'mic-off',
  'interface',
  'Microphone off',
  0.3,
  ['microphone', 'mute', 'silence', 'voice', 'call'],
  (sr, rng, seconds) => {
    const out = blip(buffer(seconds, sr), sr, 0.002, 660, 330, 0.03)
    puff(out, sr, rng, 0.085, 700, 0.8, 0.001, 0.006, 0.45)
    return strike(out, sr, 0.085, [[140, 0.8, 0.018]])
  },
  'micoff',
)

const screenshot = sound(
  'screenshot',
  'interface',
  'Screenshot',
  0.42,
  ['screenshot', 'capture', 'snapshot', 'screen', 'shutter'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    // leaf shutter: blades open, a short run of the spring, blades close lower and louder
    puff(out, sr, rng, 0.003, 4300, 1, 0.0008, 0.0035, 0.8)
    strike(out, sr, 0.003, [
      [2350, 0.4, 0.005],
      [3800, 0.3, 0.004],
    ])
    for (let k = 0; k < 5; k++)
      puff(out, sr, rng, 0.02 + k * 0.0105, 5200, 1.5, 0.0008, 0.0018, 0.2)
    puff(out, sr, rng, 0.082, 2400, 0.8, 0.0008, 0.009, 1)
    strike(out, sr, 0.082, [
      [980, 0.6, 0.009],
      [1720, 0.45, 0.007],
    ])
    // the picture slides off to its corner
    const n = Math.round(0.26 * sr)
    const slide = svf(noise(n, rng), sr, 'band', glide(1500, 5200, 0.2), 1.3)
    mix(out, shape(slide, sr, swell(0.26, 0.6)), sr, 0.13, 0.35)
    return soften(out, 3.5)
  },
)

const drag = sound(
  'drag',
  'interface',
  'Drag',
  0.6,
  ['drag', 'slide', 'move', 'pull', 'scrape'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    puff(out, sr, rng, 0.003, 1500, 1, 0.001, 0.004, 0.5)
    const n = Math.round(0.53 * sr)
    const speed = swell(0.53, 0.8)
    // stick and slip: grains come faster as the hand does, each exciting the board under it
    const grains = new Float64Array(n)
    let next = 0
    for (let i = 0; i < n; i++) {
      if (i < next) continue
      const v = speed(i / sr)
      grains[i] = (0.5 + rng.next()) * v
      next = i + sr / ((60 + 260 * v) * (0.6 + 0.8 * rng.next()))
    }
    const body = svf(grains, sr, 'band', 480, 3)
    mix(body, svf(grains, sr, 'band', 1130, 3.5), sr, 0, 0.8)
    const rub = svf(noise(n, rng), sr, 'band', (t) => 900 + 1500 * speed(t), 0.8)
    shape(rub, sr, (t) => 0.09 * speed(t))
    mix(out, body, sr, 0.05, 1.6)
    return mix(out, rub, sr, 0.05)
  },
)

const dropIn = sound(
  'drop-in-place',
  'interface',
  'Drop in place',
  0.34,
  ['drop', 'snap', 'place', 'release', 'fit'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    const n = Math.round(0.075 * sr)
    const fall = svf(noise(n, rng), sr, 'band', glide(2600, 800, 0.07), 1.4)
    mix(
      out,
      shape(fall, sr, (t) => (t / 0.075) ** 2 * gate(0.075, 0.004)(t)),
      sr,
      0,
      0.35,
    )
    // a wooden tile: a free bar's 1 : 2.76 : 5.4
    const tile: [number, number, number][] = [
      [296, 1, 0.03],
      [817, 0.5, 0.013],
      [1598, 0.25, 0.006],
    ]
    strike(out, sr, 0.074, tile)
    puff(out, sr, rng, 0.074, 1300, 0.8, 0.0008, 0.005, 0.5)
    // it rocks once before it lies flat
    strike(
      out,
      sr,
      0.128,
      tile.map(([hz, a, tau]) => [hz * 1.06, a, tau * 0.7]),
      0.22,
    )
    puff(out, sr, rng, 0.128, 2100, 0.8, 0.0008, 0.003, 0.16)
    return soften(out, 2.5)
  },
  'dropin',
)

const undo = sound(
  'undo',
  'interface',
  'Undo',
  0.4,
  ['undo', 'back', 'reverse', 'rewind', 'revert'],
  (sr, rng, seconds) => {
    // a note played backwards: it swells out of nothing, falls, and stops short on its own attack
    const length = 0.27
    const back: Curve = (t) => Math.exp((t - length) / 0.07) * gate(length, 0.004)(t)
    const out = buffer(seconds, sr)
    play(out, sr, 0, length, glide(1180, 440, length), back, SOFT)
    const air = svf(noise(Math.round(length * sr), rng), sr, 'band', glide(4200, 1100, length), 1.2)
    mix(out, shape(air, sr, back), sr, 0, 0.4)
    puff(out, sr, rng, length - 0.004, 1200, 1, 0.001, 0.005, 0.6)
    return strike(out, sr, length - 0.004, [[440, 0.4, 0.014]])
  },
)

const mailArrives = sound(
  'mail-arrives',
  'interface',
  'Mail arrives',
  1.3,
  ['mail', 'email', 'inbox', 'letter', 'received'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    // an envelope slides in through the flap and lands
    const n = Math.round(0.2 * sr)
    const paper = svf(noise(n, rng), sr, 'band', glide(1700, 3900, 0.18), 0.9)
    const crinkle = lowpass(noise(n, rng), sr, 70)
    shape(paper, sr, (t) => swell(0.2, 1.5)(t) * (0.5 + 5 * Math.abs(crinkle[Math.floor(t * sr)]!)))
    mix(out, paper, sr, 0, 0.35)
    puff(out, sr, rng, 0.17, 850, 0.8, 0.001, 0.012, 0.5)
    // then the flag: two notes together, answered by one
    mallet(out, sr, 0.235, midi(79), 0.15, 0.6, 1.3)
    mallet(out, sr, 0.235, midi(84), 0.15, 0.5, 1.3)
    mallet(out, sr, 0.375, midi(88), 0.17, 0.8, 1.3)
    return room(out, sr, 0.7, 0.2)
  },
  'mail',
)

const lowBattery = sound(
  'low-battery',
  'interface',
  'Low battery',
  1.15,
  ['battery', 'low', 'power', 'empty', 'warning'],
  (sr, _rng, seconds) => {
    const out = buffer(seconds, sr)
    // three tired steps: each lower, longer and duller, and the last one sags
    play(out, sr, 0.004, 0.24, midi(69), hit(0.008, 0.075), [1, 0.4, 0.25, 0.1, 0.06], 0.9)
    play(out, sr, 0.23, 0.26, midi(65), hit(0.008, 0.085), [1, 0.35, 0.16, 0.05], 0.95)
    const sag: Curve = (t) => midi(60) * 2 ** (-0.22 * Math.min(1, t / 0.6) ** 1.6)
    return play(out, sr, 0.46, 0.68, sag, hit(0.01, 0.16), [1, 0.3, 0.1, 0.02])
  },
  'lowbatt',
)

const focusBeep = sound(
  'focus-beep',
  'interface',
  'Camera focus',
  0.24,
  ['camera', 'focus', 'beep', 'photo', 'ready'],
  (sr, rng, seconds) => {
    const out = buffer(seconds, sr)
    for (const at of [0.012, 0.112]) play(out, sr, at, 0.055, 3520, gate(0.055, 0.005), [1, 0.05])
    // the lens motor comes to rest just before
    return puff(out, sr, rng, 0.001, 2300, 2, 0.003, 0.004, 0.18)
  },
  'focus',
)

const loading = sound(
  'loading-loop',
  'interface',
  'Loading',
  4,
  ['loading', 'wait', 'progress', 'processing', 'loop'],
  (sr, _rng, seconds) => {
    const out = buffer(seconds + 1.4, sr)
    // three dots light up in turn, then a rest; every second round starts a third lower
    for (let k = 0; k < 4; k++)
      for (let dot = 0; dot < 3; dot++) {
        const note = (k % 2 ? 69 : 72) + [0, 4, 7][dot]!
        const at = 0.1 + k + dot * 0.2
        play(out, sr, at, 0.6, midi(note), hit(0.014, 0.085), [1, 0.12, 0.04], 0.6)
      }
    // a low breath once a second under them, whole periods in the loop
    const breath = Math.round(110 * seconds) / seconds
    const bed = tone(
      Math.round(seconds * sr),
      sr,
      () => breath,
      (t) => 0.09 + 0.05 * Math.cos(TAU * t),
      [1, 0.8, 0.35, 0.15],
    )
    return mix(wrap(room(out, sr, 0.8, 0.22), sr, seconds), bed, sr)
  },
  'loading',
)

const achievement = sound(
  'achievement',
  'games',
  'Achievement',
  2.4,
  ['achievement', 'trophy', 'award', 'unlocked', 'badge', 'reward'],
  (sr, rng, seconds) => {
    const events = fork(rng)
    const out = buffer(seconds, sr)
    // the badge drops into view on a soft low hit, then opens into a wide chord
    play(out, sr, 0.003, 0.4, glide(130, 62, 0.09), hit(0.003, 0.08), [1, 0.4, 0.2], 0.8)
    puff(out, sr, rng, 0.003, 1100, 0.7, 0.001, 0.02, 0.35)
    mallet(out, sr, 0.16, midi(67), 0.16, 0.5)
    mallet(out, sr, 0.27, midi(74), 0.2, 0.6)
    for (const [k, note] of [60, 67, 76, 79, 86].entries()) {
      const at = 0.42 + k * 0.012
      mallet(out, sr, at, midi(note), 0.42, 0.5, 1.4)
      const pad = hit(0.09, 0.42)
      play(out, sr, at, 1.9, midi(note) * 1.003, pad, [0.5, 0.3, 0.16, 0.08], 0.22)
      play(out, sr, at, 1.9, midi(note) * 0.997, pad, [0.5, 0.3, 0.16, 0.08], 0.22)
    }
    for (let k = 0; k < 9; k++) {
      const note = [91, 96, 98, 103][Math.floor(events.next() * 4)]!
      mallet(out, sr, 0.5 + k * 0.085 + events.next() * 0.03, midi(note), 0.06, 0.16 * 0.9 ** k)
    }
    return room(out, sr, 1.3, 0.26)
  },
  'achieve',
)

export const uiGames: Sfx1Module[] = [
  unlock,
  lock,
  connect,
  disconnect,
  refresh,
  scanBeep,
  countdownBeep,
  timerDone,
  incomingCall,
  micOn,
  micOff,
  screenshot,
  drag,
  dropIn,
  undo,
  mailArrives,
  lowBattery,
  focusBeep,
  loading,
  achievement,
  ...games,
]
