// SPDX-License-Identifier: Apache-2.0
/** Wild birds, their calls, drumming and wings. */
import { buffer, hit, mix, partials, shape, swell } from '../dsp'
import type { Sfx1Recipe } from '../sfx1/types'
import {
  type Points,
  line,
  voice,
  breathNoise,
  whistle,
  around,
  outdoors,
  joined,
  air,
  pulsing,
  animal,
  type Sfx2Sound,
} from './animals-kit'

// ── birds ──────────────────────────────────────────────────────────────

const crow: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const [at, k, gain] of [
    [0, 1, 0.95],
    [0.56, 1.03, 1],
    [1.12, 0.97, 0.9],
  ] as const) {
    const caw = voice(sr, rng, 0.33, {
      f0: line([0, 330 * k, 0.08, 480 * k, 0.22, 450 * k, 0.33, 340 * k]),
      amp: line([0, 0, 0.03, 0.8, 0.12, 1, 0.25, 0.7, 0.33, 0]),
      formants: [
        [line([0, 1000, 0.1, 1480, 0.33, 1150]), 330, 1],
        [2500, 480, 0.6],
        [3900, 700, 0.3],
      ],
      tilt: 0.4,
      breath: 0.7,
      rough: 0.85,
      sub: 0.4,
    })
    mix(out, caw, sr, at, gain)
  }
  return outdoors(out, sr, rng, 0.5, 0.35)
}

const owl: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  // the great horned owl's rhythm: hoo, hoo-hoo, hoo, hoo
  for (const [at, length, f, gain] of [
    [0, 0.36, 325, 0.8],
    [0.52, 0.13, 330, 0.65],
    [0.7, 0.36, 345, 1],
    [1.42, 0.4, 330, 0.9],
    [2.12, 0.42, 322, 0.85],
  ] as const) {
    const hoot = whistle(
      sr,
      [0, f * 0.93, length * 0.35, f, length, f * 0.94],
      [1, 0.14, 0.07, 0.02],
      0.75,
    )
    const puff = breathNoise(sr, rng, length, [[f * 1.6, 260, 1]], swell(length, 0.6))
    mix(out, mix(hoot, puff, sr, 0, 0.05), sr, at, gain)
  }
  return outdoors(out, sr, rng, 0.9, 0.6)
}

const cuckoo: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  for (const at of [0, 1.2]) {
    mix(out, whistle(sr, [0, 640, 0.06, 690, 0.17, 655], [1, 0.05, 0.03]), sr, at, 0.9)
    mix(out, whistle(sr, [0, 535, 0.06, 552, 0.3, 530], [1, 0.06, 0.03]), sr, at + 0.33)
  }
  return outdoors(out, sr, rng, 0.6, 0.5)
}

const seagulls: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const cry = (length: number, k: number) =>
    voice(sr, rng, length, {
      f0: line([0, 640 * k, length * 0.22, 1120 * k, length * 0.5, 1030 * k, length, 690 * k]),
      amp: line([0, 0, length * 0.12, 0.8, length * 0.35, 1, length * 0.7, 0.6, length, 0]),
      formants: [
        [line([0, 1150, length * 0.3, 1900, length, 1300]), 480, 1],
        [3150, 600, 0.7],
        [4700, 900, 0.3],
      ],
      tilt: 0.65,
      breath: 0.12,
      rough: 0.16,
    })
  for (const [at, length, k, gain] of [
    [0, 0.6, 0.88, 0.9],
    [0.68, 0.36, 1.02, 1],
    [1.06, 0.3, 1.04, 1],
    [1.39, 0.28, 1.03, 0.9],
    [1.7, 0.28, 0.99, 0.8],
    // a second bird, farther off
    [0.9, 0.5, 1.2, 0.22],
    [1.95, 0.55, 1.17, 0.3],
    [2.5, 0.35, 1.2, 0.25],
  ] as const)
    mix(out, cry(length, k), sr, at, gain)
  return outdoors(out, sr, rng, 0.6, 0.35)
}

const woodpecker: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const drum = (from: number, pitch: number, gain: number) => {
    let at = from
    for (let k = 0; k < 13; k++) {
      const u = k / 12
      const knock = partials(0.09, sr, pitch * (0.99 + 0.02 * rng.next()), [
        [1, 1, 0.014],
        [1.62, 0.7, 0.01],
        [2.71, 0.45, 0.006],
        [4.1, 0.25, 0.004],
      ])
      const beak = breathNoise(sr, rng, 0.02, [[3200, 2500, 1]], hit(0.0005, 0.0015))
      mix(knock, beak, sr, 0, 0.5)
      // it speeds up and dies away
      mix(out, knock, sr, at, gain * Math.min(1, 0.6 + 0.2 * k) * (1 - 0.6 * u * u))
      at += 0.058 - 0.014 * u
    }
  }
  drum(0, 720, 1)
  drum(1.15, 890, 0.4)
  return outdoors(out, sr, rng, 0.45, 0.6)
}

const pigeon: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const coo = (at: number, points: Points, trill: number, gain: number) => {
    const x = whistle(sr, points, [1, 0.2, 0.08, 0.03], 0.8)
    mix(out, shape(x, sr, pulsing(21, trill)), sr, at, gain)
  }
  coo(0, [0, 260, 0.1, 310, 0.42, 285], 0.6, 0.75)
  coo(0.5, [0, 300, 0.16, 400, 0.36, 370, 0.7, 290], 0.75, 1)
  coo(1.26, [0, 280, 0.05, 320, 0.16, 290], 0.2, 0.6)
  coo(1.5, [0, 290, 0.18, 375, 0.6, 275], 0.5, 0.85)
  const chest = breathNoise(sr, rng, seconds, [[420, 200, 1]], () => 1)
  let near = 0
  for (let i = 0; i < out.length; i++) {
    near += (Math.abs(out[i]!) - near) * 0.002
    out[i] = out[i]! + chest[i]! * near * 0.12
  }
  return out
}

const dawnBirds: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  const sing = (at: number, points: Points, gain: number, amps?: number[]) =>
    around(out, whistle(sr, points, amps), sr, at, gain)
  // blackbird: slow fluted notes, then a squeaky end
  for (const [at, k] of [
    [0.3, 1],
    [3.5, 1.08],
    [6.5, 0.95],
  ] as const) {
    let t = at
    for (let n = 0; n < 5; n++) {
      const f = k * [1850, 2250, 1700, 2450, 2050][(n + Math.round(at)) % 5]!
      const length = 0.16 + 0.12 * rng.next()
      sing(t, [0, f, length * 0.5, f * (0.92 + 0.2 * rng.next()), length, f * 0.96], 0.8)
      t += length + 0.03 + 0.05 * rng.next()
    }
    for (let n = 0; n < 4; n++, t += 0.06)
      sing(t, [0, 4200 + 900 * rng.next(), 0.05, 5400 - 900 * rng.next()], 0.2)
  }
  // great tit: two notes, over and over
  for (const at of [2, 7.9])
    for (let n = 0; n < 5; n++) {
      sing(at + n * 0.3, [0, 5100, 0.09, 4900], 0.32)
      sing(at + n * 0.3 + 0.13, [0, 3750, 0.13, 3700], 0.38)
    }
  // robin: thin falling trickles
  for (const at of [1.5, 5.3])
    for (let n = 0; n < 11; n++) {
      const f = 5600 - 260 * n + 700 * (rng.next() - 0.5)
      sing(at + n * 0.085, [0, f, 0.03, f * 1.12, 0.075, f * 0.85], 0.26)
    }
  // wren: a fast loud trill
  for (let n = 0; n < 22; n++) sing(4.7 + n * 0.055, [0, 5900, 0.045, 4300], 0.24)
  // sparrows near the listener
  for (let n = 0; n < 13; n++) {
    const f = 3000 + 900 * rng.next()
    sing(rng.next() * seconds, [0, f, 0.03, f * 1.35, 0.09, f * 0.9], 0.22, [1, 0.3, 0.12])
  }
  const all = outdoors(out, sr, rng, 0.8, 0.8, true)
  return joined(mix(all, air(sr, rng, seconds, 300, 2500), sr, 0, 0.03), sr, 0.42)
}

const wings: Sfx1Recipe = (sr, rng, seconds) => {
  const out = buffer(seconds, sr)
  let at = 0
  // a pigeon takes off: hard clapping strokes that ease as it gets away
  for (let k = 0; at + 0.16 < seconds; k++) {
    const u = at / seconds
    const gain = (k < 2 ? 0.7 : 1) * (1 - u) ** 1.1 + 0.05
    const down = breathNoise(
      sr,
      rng,
      0.1,
      [
        [340 + 60 * rng.next(), 260, 1],
        [1100 * (1 - 0.3 * u), 800, 0.7],
        [3000, 2000, 0.3 * (1 - u)],
      ],
      line([0, 0, 0.012, 0.8, 0.03, 1, 0.055, 0.35, 0.1, 0]),
    )
    const up = breathNoise(sr, rng, 0.06, [[1900, 1300, 1]], swell(0.06))
    mix(out, down, sr, at, gain)
    mix(out, up, sr, at + 0.062, gain * 0.28)
    at += 0.112 + 0.02 * u + 0.006 * rng.next()
  }
  return out
}

export const birds: Sfx2Sound[] = [
  animal('crow', 'Crow', 'crow', 1.7, ['caw', 'raven', 'bird', 'spooky'], crow),
  animal('owl', 'Owl', 'owl', 3.1, ['hoot', 'night', 'bird', 'forest', 'spooky'], owl),
  animal('cuckoo', 'Cuckoo', 'cuckoo', 2.2, ['bird', 'spring', 'forest', 'clock'], cuckoo),
  animal(
    'seagulls',
    'Seagulls',
    'gulls',
    3.1,
    ['gull', 'sea', 'beach', 'bird', 'harbour'],
    seagulls,
  ),
  animal(
    'woodpecker',
    'Woodpecker',
    'pecker',
    2.1,
    ['drum', 'tree', 'bird', 'forest', 'knock'],
    woodpecker,
  ),
  animal('pigeon', 'Pigeon', 'pigeon', 2.2, ['coo', 'dove', 'bird', 'city'], pigeon),
  animal(
    'dawn-chorus-loop',
    'Songbirds at dawn',
    'dawnloop',
    9.5,
    ['birds', 'morning', 'forest', 'spring', 'loop'],
    dawnBirds,
  ),
  animal(
    'wings',
    'Wings flapping',
    'wings',
    1.9,
    ['bird', 'flap', 'fly', 'feathers', 'pigeon'],
    wings,
  ),
]
