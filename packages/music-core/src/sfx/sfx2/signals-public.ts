// SPDX-License-Identifier: Apache-2.0
/** Sirens, chimes, warnings and signals of streets, stations and halls, part of signals.ts. */
import { mulberry32 } from '../../synth/prng'
import { hit, lowpass, mix, type Signal } from '../dsp'
import type { Sfx1Module as Sfx2Sound } from '../sfx1/types'
import { line, type Curve, type Mode } from './kit'
import {
  CAR,
  between,
  blare,
  clack,
  engine,
  punch,
  sound,
  unit,
  type Peak,
  type Take,
} from './machines-kit'
import {
  CUT,
  DRIVEN,
  SPEAKER,
  bed,
  beep,
  chimed,
  ding,
  dying,
  heard,
  hz,
  play,
  vibes,
} from './signals-kit'

/** the chopped air of a siren's rotor */
const rotor = (c: Take, pitch: Curve): Signal =>
  c.tone(pitch, [1, 0.75, 0.6, 0.4, 0.34, 0.22, 0.18, 0.1, 0.1, 0.06])

const emergencies: Sfx2Sound[] = [
  sound(
    'car-alarm-loop',
    'vehicles',
    'Car alarm',
    'caralarm',
    8,
    'thief, vehicle, parking, siren, street',
    (c) => {
      // four patterns of two seconds, one after another
      const pitch = (t: number) => {
        const u = t % 2
        if (t < 2) return 900 + 1100 * (1 - Math.abs(((u * 4) % 1) * 2 - 1))
        if (t < 4) return (u * 3) % 1 < 0.5 ? 1750 : 1250
        if (t < 6) return 1000 * 2.1 ** ((u * 8) % 1)
        return 2300 - 1500 * ((u * 2) % 1) ** 0.7
      }
      const out = c.peaks(c.tone(heard(c, pitch), DRIVEN), SPEAKER, 0.4)
      return c.room(out, 1.3, 0.4, 3500)
    },
    CUT,
  ),
  sound(
    'air-raid-siren-loop',
    'machines',
    'Civil defence siren',
    'airraid',
    10,
    'war, disaster, wail, warning, air raid',
    (c) => {
      // the motor runs up, is cut off and runs down; its two rotors stand a minor third apart
      const up = 1 - Math.exp(-3)
      const rest = Math.exp(-2.7)
      const run = (t: number) =>
        t < 4.6
          ? (1 - Math.exp((-3 * t) / 4.6)) / up
          : (Math.exp((-2.7 * (t - 4.6)) / 5.4) - rest) / (1 - rest)
      // a value for each millisecond: worked out for every sample it would take seconds
      const turns = Float64Array.from({ length: 10_001 }, (_, k) => 215 * 2.05 ** run(k / 1000))
      const pitch = heard(c, (t) => turns[Math.round(t * 1000)]!)
      const out = mix(
        rotor(c, pitch),
        rotor(c, (t) => 1.2 * pitch(t)),
        c.sr,
        0,
        0.85,
      )
      // the faster it turns, the louder it is
      c.shape(out, (t) => pitch(t) / 440)
      return c.room(lowpass(lowpass(out, c.sr, 1900), c.sr, 1900), 3.2, 0.7, 1600)
    },
    CUT,
  ),
  sound(
    'fire-engine-loop',
    'vehicles',
    'Fire engine',
    'fireengn',
    6,
    'emergency, siren, horn, rescue, truck',
    (c) => {
      const wail = (t: number) => 330 * 2.6 ** (0.5 - 0.5 * Math.cos((2 * Math.PI * t) / 6))
      const out = unit(rotor(c, heard(c, wail)), 0.55)
      // two air horns, leaned on twice
      const body: Peak[] = [
        [420, 1.6, 1],
        [950, 2, 0.8],
        [1900, 2, 0.4],
      ]
      const twice = heard(c, (t) =>
        Math.max(between(1.4, 2.1, 0.03)(t), between(2.35, 3.7, 0.03)(t)),
      )
      for (const [f, g] of [
        [277, 0.95],
        [349, 0.75],
      ] as const)
        mix(out, c.shape(blare(c, f, 1500, body), twice), c.sr, 0, g)
      mix(out, engine(c, 62, CAR), c.sr, 0, 0.28)
      return c.room(out, 1.1, 0.35, 2600)
    },
    CUT,
  ),
  sound(
    'foghorn',
    'vehicles',
    'Foghorn',
    'foghorn',
    3.5,
    'lighthouse, sea, coast, mist, ship warning',
    (c) => {
      // a diaphone: a rough blast, and the grunt as the air runs out
      const pitch = line([0, 168], [0.12, 180], [1.75, 180], [1.83, 98], [2.3, 88])
      const body: Peak[] = [
        [190, 1.6, 1],
        [380, 2, 0.8],
        [760, 2, 0.4],
      ]
      const out = blare(c, pitch, 900, body)
      mix(out, c.hiss('band', 520, 0.6), c.sr, 0, 0.1)
      const level = line(
        [0, 0],
        [0.1, 1],
        [1.74, 1],
        [1.8, 0.55],
        [1.88, 1.1],
        [2.2, 0.9],
        [2.32, 0],
      )
      return c.shape(c.room(c.shape(out, level), 3, 0.55, 1100), between(0, 3.5, 0.3))
    },
  ),
  sound(
    'evacuation-tone-loop',
    'machines',
    'Evacuation tone',
    'evacuate',
    8,
    'fire drill, building, leave, warning, alarm',
    (c) => {
      // a slow whoop and a short rest; the loop is cut just inside a whoop, where it is level
      const inside = (t: number) => (t + 0.08) % 4
      const pitch = heard(c, (t) => 500 + 700 * Math.min(1, inside(t) / 3.5))
      const level = heard(c, (t) => between(0, 3.5, 0.02)(inside(t)))
      return c.room(c.peaks(c.tone(pitch, DRIVEN, level), SPEAKER, 0.4), 1.8, 0.4)
    },
    CUT,
  ),
]

/** a long tube struck at its cap */
function tube(c: Take, note: number, tau: number): Signal {
  const f = hz(note)
  const modes: Mode[] = [
    [f * 0.5, 0.12, tau],
    [f, 1, tau],
    [f * 1.0009, 0.4, tau],
    [f * 1.52, 0.5, tau * 0.8],
    [f * 2.13, 0.4, tau * 0.55],
    [f * 2.83, 0.22, tau * 0.35],
    [f * 3.62, 0.12, tau * 0.2],
  ]
  return chimed(c, modes, 2400, 0.06)
}

const chimes: Sfx2Sound[] = [
  sound(
    'station-chime-rising',
    'music',
    'Rising station chime',
    'statrise',
    3.4,
    'announcement, train, platform, attention, railway',
    (c) => {
      const out = c.silence()
      const notes = [67, 71, 74, 81]
      notes.forEach((note, k) =>
        play(c, out, vibes(c, note, k === 3 ? 0.75 : 0.5), 0.005 + k * 0.33, 0.9),
      )
      return c.shape(c.room(out, 2.2, 0.45), dying(3.4, 0.3))
    },
  ),
  sound(
    'station-chime-bells',
    'music',
    'Station chime with bells',
    'statbell',
    3.5,
    'announcement, train, platform, attention, tubular bells',
    (c) => {
      const out = c.silence()
      const notes = [73, 68, 64, 66]
      notes.forEach((note, k) => play(c, out, tube(c, note, 0.7), 0.005 + k * 0.47, 0.8))
      return c.shape(c.room(out, 2.4, 0.4), dying(3.5, 0.4))
    },
  ),
  sound(
    'station-chime-chords',
    'music',
    'Two-chord station chime',
    'statchrd',
    3.1,
    'announcement, train, platform, attention, electronic',
    (c) => {
      const out = c.silence()
      const amps = [1, 0.35, 0.3, 0.1, 0.08]
      for (const note of [62, 69, 73, 78])
        play(c, out, ding(c, hz(note), 0.62, 0.4, amps), 0.005, 0.35)
      for (const note of [67, 71, 74, 81]) play(c, out, ding(c, hz(note), 2, 0.8, amps), 0.62, 0.35)
      return c.shape(c.room(out, 2, 0.4), dying(3.1, 0.3))
    },
  ),
  sound(
    'airport-chime',
    'music',
    'Airport chime',
    'airchime',
    3.5,
    'announcement, terminal, gate, flight, attention',
    (c) => {
      const out = c.silence()
      // soft electronic tones from many ceiling loudspeakers, some of them further away
      const notes = [74, 78, 71]
      for (const [late, g] of [
        [0, 0.7],
        [0.031, 0.3],
        [0.083, 0.2],
      ] as const)
        notes.forEach((note, k) => {
          const last = k === 2
          const x = ding(c, hz(note), last ? 2.2 : 1.2, last ? 0.6 : 0.36, [1, 0.12, 0.05])
          play(c, out, x, 0.005 + k * 0.52 + late, g)
        })
      return c.shape(c.room(c.filter(out, 'high', 250), 3, 0.7, 2400), dying(3.5, 0.4))
    },
  ),
  sound(
    'cabin-chime',
    'vehicles',
    'Cabin sign chime',
    'cabchime',
    2.6,
    'aeroplane, seat belt, flight, crew, ding',
    (c) => {
      const out = c.silence()
      play(c, out, ding(c, 587, 2, 0.4, [1, 0.3, 0.16, 0.05]), 0.12, 0.7)
      // the cabin's own air and engines
      mix(out, c.shape(c.hiss('low', 420), between(0, 2.6, 0.12)), c.sr, 0, 0.045)
      return c.room(bed(c, out, 2200, 0.006), 0.4, 0.2)
    },
  ),
  sound(
    'theatre-chime',
    'music',
    'Theatre interval chime',
    'theachim',
    3.5,
    'break, foyer, audience, seats, begin again',
    (c) => {
      const out = c.silence()
      // the usher's four bars, up and down with a soft mallet, slower at the end
      const strokes: [number, number][] = [
        [0.005, 65],
        [0.275, 69],
        [0.545, 72],
        [0.815, 77],
        [1.115, 72],
        [1.415, 69],
        [1.75, 65],
      ]
      for (const [t, note] of strokes) {
        const f = hz(note)
        const bar: Mode[] = [
          [f, 1, 0.7],
          [2.756 * f, 0.3, 0.22],
          [5.404 * f, 0.1, 0.07],
        ]
        play(c, out, chimed(c, bar, 900, 0.05, 0.002), t, note === 77 ? 1 : 0.8)
      }
      return c.shape(c.room(out, 0.8, 0.25, 1500), dying(3.5, 0.4))
    },
  ),
  sound(
    'queue-number',
    'machines',
    'Queue number called',
    'queuenum',
    2,
    'waiting room, ticket, next, counter, display',
    (c) => {
      const out = c.silence()
      // the leaves of the number fall over, then two notes call
      const draw = mulberry32(23)
      for (let k = 0; k < 7; k++) {
        const leaf = clack(c, 1150 + 500 * draw.next(), 0.005, 1)
        play(c, out, leaf, 0.005 + k * 0.045 + 0.008 * draw.next(), 0.35 + 0.15 * draw.next())
      }
      play(c, out, ding(c, hz(72), 1, 0.16, [1, 0.45, 0.1, 0.2]), 0.42, 0.8)
      play(c, out, ding(c, hz(77), 1.3, 0.36, [1, 0.45, 0.1, 0.2]), 0.64, 0.8)
      return c.room(out, 0.7, 0.3)
    },
  ),
]

/** a parking sensor's voice, and the car idling around it */
const SENSOR = [1, 0.3, 0.25, 0.08]
function idling(c: Take, out: Signal): Signal {
  const idle = c.shape(engine(c, 27, CAR), between(0, c.seconds, 0.1))
  mix(out, c.filter(idle, 'low', 260), c.sr, 0, 0.09)
  return c.room(out, 0.25, 0.2)
}

/** the box at a crossing, in its street */
function street(c: Take, out: Signal, quiet: number): Signal {
  return punch(bed(c, c.room(out, 0.9, 0.32, 2200), 300, quiet, 0.4), 2.5)
}

const streets: Sfx2Sound[] = [
  sound(
    'parking-sensor-slow',
    'vehicles',
    'Parking sensor',
    'parkslow',
    2.9,
    'car, reversing, distance, beep, obstacle',
    (c) => {
      const out = c.silence()
      for (let k = 0; k < 6; k++) play(c, out, beep(c, 1180, 0.1, SENSOR), 0.005 + k * 0.48)
      return idling(c, out)
    },
  ),
  sound(
    'parking-sensor-near',
    'vehicles',
    'Parking sensor, close',
    'parknear',
    3.1,
    'car, reversing, distance, warning, obstacle',
    (c) => {
      const out = c.silence()
      let t = 0.005
      for (let gap = 0.3; gap > 0.075; gap *= 0.86) {
        play(c, out, beep(c, 1180, 0.055, SENSOR), t)
        t += gap
      }
      // a hand's breadth away the beeps join
      play(c, out, beep(c, 1180, 2.85 - t, SENSOR), t)
      return idling(c, out)
    },
  ),
  sound(
    'crossing-wait',
    'vehicles',
    'Crossing signal, wait',
    'crosswai',
    3.3,
    'pedestrian, traffic light, street, blind, tick',
    (c) => {
      const out = c.silence()
      const box: Mode[] = [
        [760, 1, 0.028],
        [1530, 0.4, 0.016],
        [2600, 0.25, 0.008],
      ]
      const tock = chimed(c, box, 1800, 0.25)
      for (let k = 0; k < 4; k++) play(c, out, tock, 0.02 + k * 0.85)
      return street(c, out, 0.02)
    },
  ),
  sound(
    'crossing-go',
    'vehicles',
    'Crossing signal, go',
    'crossgo',
    3,
    'pedestrian, traffic light, walk, street, blind',
    (c) => {
      const out = c.silence()
      const p = c.part(0.3)
      const fall = p.tone((t) => 520 + 2300 * Math.exp(-t / 0.03), [1, 0.3, 0.2])
      play(c, out, p.shape(fall, hit(0.002, 0.045)), 0.005)
      const box: Mode[] = [
        [980, 1, 0.02],
        [1960, 0.45, 0.012],
        [3100, 0.25, 0.006],
      ]
      const tick = chimed(c, box, 2200, 0.2)
      for (let t = 0.16; t < 2.75; t += 0.118) play(c, out, tick, t, 0.9)
      return street(c, out, 0.015)
    },
  ),
  sound(
    'metal-detector',
    'machines',
    'Metal detector',
    'metaldet',
    3.4,
    'treasure, search, beach, security, find',
    (c) => {
      // the coil swings past something twice, then stays over it
      const pass = (t: number, at: number, w: number) => Math.exp(-(((t - at) / w) ** 2))
      const over = (t: number) =>
        Math.min(
          1,
          0.55 * pass(t, 0.65, 0.13) + 0.75 * pass(t, 1.45, 0.14) + between(2.05, 3.32, 0.28)(t),
        )
      const pitch = (t: number) =>
        310 + 620 * over(t) ** 1.3 + 14 * over(t) * Math.sin(2 * Math.PI * 9 * t)
      const level = (t: number) => (0.05 + 0.95 * over(t) ** 0.7) * between(0, 3.4, 0.06)(t)
      const cone: Peak[] = [
        [1200, 1.2, 0.9],
        [2600, 2, 0.5],
      ]
      return c.peaks(c.tone(pitch, [1, 0.5, 0.42, 0.25, 0.2, 0.12, 0.08], level), cone, 0.3)
    },
  ),
  sound(
    'geiger-counter',
    'machines',
    'Geiger counter',
    'geiger',
    3.4,
    'radiation, nuclear, radioactive, clicks, danger',
    (c) => {
      const out = c.silence()
      const draw = mulberry32(88)
      const cone: Mode[] = [
        [1750, 1, 0.0022],
        [3600, 0.6, 0.0012],
        [640, 0.35, 0.004],
      ]
      const click = chimed(c, cone, 3000, 0.5, 0.0001)
      // the clicks come by chance, more of them as the tube gets nearer
      let t = 0.01
      while (t < 3.35) {
        play(c, out, click, t, 0.75 + 0.25 * draw.next())
        const rate = 9 * 11 ** Math.min(1, t / 2.7)
        t += Math.min(0.25, 0.0015 - Math.log(1 - draw.next()) / rate)
      }
      return punch(c.room(out, 0.12, 0.12), 4)
    },
  ),
  sound(
    'sonar-closing-in',
    'machines',
    'Sonar closing in',
    'sonar',
    3.5,
    'submarine, underwater, ping, echo, navy',
    (c) => {
      const out = c.silence()
      const ping = (f: number, attack: number) => {
        const p = c.part(0.9)
        return p.shape(p.tone(f, [1, 0.05]), hit(attack, 0.13))
      }
      const echo = lowpass(ping(1452, 0.03), c.sr, 1800)
      // each echo is sooner and louder, and a little higher than its ping: the other comes nearer
      for (const [t, wait, g] of [
        [0.01, 0.62, 0.22],
        [1.25, 0.42, 0.32],
        [2.1, 0.24, 0.45],
        [2.65, 0.12, 0.6],
      ] as const) {
        play(c, out, ping(1420, 0.004), t, 0.8)
        play(c, out, echo, t + wait, g)
      }
      return c.shape(c.room(bed(c, out, 180, 0.03), 3, 0.5, 1500), dying(3.5, 0.2))
    },
  ),
  sound(
    'lottery-drum-loop',
    'games',
    'Lottery drum',
    'lottery',
    5,
    'balls, draw, numbers, bingo, luck',
    (c) => {
      const draw = mulberry32(49)
      const out = c.silence()
      // hollow plastic balls against each other and against the clear wall
      for (let k = 0; k < 230; k++) {
        const f = 1150 * 1.7 ** draw.next()
        const wall: Mode[] = [
          [f * 0.42, 0.9, 0.022],
          [f, 0.7, 0.01],
          [f * 2.3, 0.3, 0.005],
        ]
        const ball: Mode[] = [
          [f, 1, 0.009],
          [f * 2.2, 0.45, 0.005],
        ]
        const knock = chimed(c, draw.next() < 0.35 ? wall : ball, 3500, 0.12, 0.0002)
        play(c, out, knock, ((k + draw.next()) * 5) / 230, 0.3 + 0.7 * draw.next() ** 2)
      }
      const turn = (t: number) => 1 + 0.35 * Math.sin((2 * Math.PI * t * 3) / 5)
      mix(out, c.shape(c.hiss('band', 260, 0.7), turn), c.sr, 0, 0.05)
      return punch(c.room(out, 0.25, 0.3), 2.2)
    },
    CUT,
  ),
  sound(
    'last-lap-bell',
    'sport',
    'Last lap bell',
    'lastlap',
    3.3,
    'race, athletics, cycling, final round, hand bell',
    (c) => {
      const out = c.silence()
      const draw = mulberry32(400)
      // a big brass hand bell shaken hard: the clapper meets both sides
      const side = (tilt: number): Signal =>
        chimed(
          c,
          [
            [548, 0.35, 0.8],
            [1096, 0.9, 0.6],
            [1097.4, 0.5, 0.6],
            [1322, 0.5 * tilt, 0.45],
            [1660, 0.4, 0.4],
            [2210, 0.7 / tilt, 0.32],
            [2960, 0.5, 0.2],
            [4380, 0.35, 0.1],
          ],
          4200,
          0.35,
          0.0004,
        )
      const sides = [side(1), side(1.5)]
      for (let k = 0; k < 15; k++) {
        const t = 0.005 + k * 0.165 + 0.014 * draw.next()
        play(c, out, sides[k % 2]!, t, (k % 2 ? 0.7 : 0.95) - 0.15 * draw.next())
      }
      return punch(c.shape(c.room(out, 1, 0.18), dying(3.3, 0.3)), 2)
    },
  ),
  sound(
    'time-is-up',
    'games',
    'Time is up',
    'timeisup',
    2.9,
    'exam, test, end, school, stop writing',
    (c) => {
      const out = c.silence()
      const amps = Array.from({ length: 14 }, (_, k) => (k % 2 ? 0.25 : 1) / (k + 1) ** 0.9)
      const lengths = [0.42, 0.42, 1]
      lengths.forEach((s, k) => play(c, out, beep(c, 466, s, amps, 0.008), 0.005 + k * 0.6, 0.7))
      return c.room(c.peaks(out, SPEAKER, 0.5), 1.4, 0.4)
    },
  ),
  sound(
    'buzzer-team-one',
    'games',
    "First team's buzzer",
    'teamone',
    1.1,
    'quiz, game show, answer, button, contestant, first',
    (c) => {
      const out = play(c, c.silence(), clack(c, 420, 0.014, 0.7), 0.004, 1.2)
      const reed = Array.from({ length: 16 }, (_, k) => 1 / (k + 1) ** 0.7)
      const x = beep(c, (t) => (t < 0.09 ? 587 : 880), 0.6, reed, 0.008)
      c.part(0.6).shape(x, (t) => 0.72 + 0.28 * Math.tanh(4 * Math.sin(2 * Math.PI * 28 * t)))
      return c.room(play(c, out, lowpass(x, c.sr, 5000), 0.03, 0.6), 0.8, 0.3)
    },
  ),
  sound(
    'buzzer-team-two',
    'games',
    "Second team's buzzer",
    'teamtwo',
    1.2,
    'quiz, game show, answer, button, contestant, second',
    (c) => {
      const out = play(c, c.silence(), clack(c, 420, 0.014, 0.7), 0.004, 1.2)
      const body: Peak[] = [
        [380, 2, 1],
        [820, 2, 0.9],
        [1700, 2, 0.5],
      ]
      for (const [t, seconds] of [
        [0.03, 0.17],
        [0.25, 0.45],
      ] as const) {
        const p = c.part(seconds)
        const honk = mix(blare(p, 185, 1600, body), blare(p, 233, 1600, body), c.sr, 0, 0.8)
        play(c, out, p.shape(honk, between(0, seconds, 0.012)), t, 0.4)
      }
      return punch(c.room(out, 0.8, 0.3), 1.8)
    },
  ),
  sound(
    'lift-doors-closing',
    'machines',
    'Lift doors closing',
    'liftdoor',
    2.8,
    'elevator, warning, chime, shut, floor',
    (c) => {
      const out = c.silence()
      const pip = ding(c, 1480, 0.3, 0.05, [1, 0.12, 0.2])
      for (let k = 0; k < 8; k++) play(c, out, pip, 0.005 + k * 0.235, 0.6)
      // two leaves on their rollers, until they meet
      const moving = between(0.55, 2.3, 0.3)
      mix(out, c.shape(c.hiss('band', 340, 0.8), moving), c.sr, 0, 0.11)
      const rollers: Peak[] = [
        [210, 4, 1],
        [520, 4, 0.5],
      ]
      const roll = unit(c.peaks(c.train(34, [1, 0.6], 0.4, 0.3), rollers))
      mix(out, c.shape(roll, moving), c.sr, 0, 0.09)
      play(c, out, clack(c, 125, 0.06, 0.5), 2.3, 0.9)
      return punch(c.room(out, 0.6, 0.3), 2)
    },
  ),
  sound(
    'ferry-leaving',
    'vehicles',
    'Ferry leaving',
    'ferry',
    3.5,
    'boat, departure, horn, harbour, port',
    (c) => {
      const body: Peak[] = [
        [310, 1.8, 1],
        [620, 2, 0.8],
        [1250, 2, 0.4],
      ]
      const level = (t: number) =>
        Math.max(
          between(0, 0.45, 0.05)(t),
          between(0.72, 1.17, 0.05)(t),
          between(1.44, 2.35, 0.06)(t),
        )
      const horn = c.silence()
      for (const f of [155.6, 196, 233.1]) mix(horn, blare(c, f, 1000, body), c.sr, 0, 0.5)
      const blast = c.shape(horn, level)
      // the quay across the harbour answers
      const out = mix(blast.slice(), lowpass(blast, c.sr, 700), c.sr, 0.58, 0.3)
      return c.shape(c.room(out, 2.4, 0.4, 1300), dying(3.5, 0.25))
    },
  ),
]

export const publicSignals: Sfx2Sound[] = [...emergencies, ...chimes, ...streets]
