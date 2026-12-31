// SPDX-License-Identifier: Apache-2.0
/** Forces of the earth and machines that do not exist yet. */
import { hit } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { BAR, IRON, LUMP, PLATE, WOOD, body, line, push, scene } from './adventure-kit'
import { glide, hold, ramp } from './people-sport-kit'

const TAU = 2 * Math.PI

/** harmonics of a buzzing wave, the upper ones weaker by `roll` */
const buzz = (count: number, roll: number) =>
  Array.from({ length: count }, (_, k) => (k + 1) ** -roll)

export const future: Sfx1Module[] = [
  scene(
    'nature',
    'meteor',
    'Meteor strike',
    3.5,
    'meteor, asteroid, impact, space, fireball, disaster',
    2.2,
    (s) => {
      const flame = s.flutter(13, 0.35)
      const near = (t: number) => (0.03 + 0.97 * (t / 1.75) ** 1.3) * (1 - ramp(t, 1.72, 1.78))
      s.air(0, 1, 1.8, line([0, 900], [1.2, 620], [1.78, 260]), 0.8, (t) => near(t) * flame(t))
      s.air(0, 0.4, 1.8, glide(3400, 1300, 1.75), 1.6, near)
      s.tone(0, 0.12, 1.8, glide(410, 150, 1.75), near, buzz(12, 1))
      s.puff(1.77, 2, 1500, 0.4, 0.02)
      s.thump(1.77, 2.6, 110, 38, 0.24)
      s.air(1.77, 2, 1.7, line([0, 700], [0.2, 260], [1.7, 120]), 0.5, hit(0.003, 0.24))
      s.scatter(
        1.95,
        3.3,
        () => 24,
        (t) =>
          s.blow(
            t,
            0.7 * Math.exp((1.95 - t) * 2.2) * s.rand(0.2, 1),
            body(s.rand(260, 1300), LUMP, [45, 0.012]),
            0.0003,
          ),
      )
      s.room(2, 0.2, 0.7)
    },
  ),

  scene(
    'nature',
    'geyser',
    'Geyser',
    3.5,
    'geyser, hot spring, steam, eruption, water, nature',
    1.5,
    (s) => {
      // the pipe gulps, then the column shoots up in surges
      s.scatter(
        0.02,
        1.1,
        (t) => 14 + 30 * t,
        (t) => s.bubble(t, s.rand(0.2, 0.6), s.rand(110, 330), s.rand(0.018, 0.035)),
      )
      s.scatter(
        0.02,
        1.1,
        () => 12,
        (t) => s.puff(t, s.rand(0.1, 0.35), s.rand(400, 800), 0.8, 0.018, 0.004),
      )
      s.air(0, 0.35, 1.3, 95, 1, (t) => 0.15 + 0.85 * ramp(t, 0, 1.1))
      const surge = s.flutter(5, 0.3)
      const jet = (t: number) =>
        ramp(t, 0, 0.22) * (1 - 0.35 * ramp(t, 0.5, 1.4)) * (1 - ramp(t, 1.5, 2.4)) * surge(t)
      s.air(1.05, 1, 2.45, line([0, 500], [0.3, 1300], [2.4, 900]), 0.6, jet)
      s.air(1.05, 0.5, 2.45, line([0, 2500], [0.3, 5200], [2.4, 4000]), 0.7, jet)
      s.air(1.05, 0.45, 2.45, 170, 0.8, jet)
      s.scatter(
        1.7,
        3.35,
        () => 45,
        (t) =>
          s.puff(
            t,
            s.rand(0.05, 0.4) * push(1.8, 0.8)(t - 1.6),
            s.rand(700, 2400),
            1,
            s.rand(0.006, 0.014),
            0.001,
          ),
      )
    },
  ),

  scene(
    'nature',
    'lava-loop',
    'Bubbling lava',
    8,
    'lava, volcano, magma, bubbles, molten, hell',
    1.6,
    (s) => {
      s.bed(0.08, 62, 1.1, s.flutter(1.2, 0.3))
      s.bed(0.05, 260, 0.8, s.flutter(2, 0.35))
      // thick skin stretches, then a slow bubble tears it
      s.scatter(
        0,
        8,
        () => 5,
        (t) => {
          const g = s.rand(0.25, 1)
          const f = s.rand(90, 260)
          const long = s.rand(0.07, 0.15)
          s.air(t, 0.5 * g, long, line([0, f * 2], [long, f * 3.6]), 1.6, (u) => (u / long) ** 2)
          s.tone(
            t + long,
            0.9 * g,
            0.4,
            (u) => f * (1 + 0.5 * Math.min(1, u / 0.09)),
            hit(0.006, 0.05),
            [1, 0.5, 0.25, 0.12],
          )
          s.puff(t + long, 0.9 * g, s.rand(330, 700), 0.9, 0.018, 0.002)
          for (let k = 0; k < 3; k++)
            s.puff(t + long + s.rand(0.05, 0.25), 0.18 * g, s.rand(500, 1300), 1, 0.009, 0.001)
        },
      )
      s.grains(
        0,
        8,
        () => 0.3,
        () => 22,
        [1400, 5000],
        0.002,
      )
      s.room(1.2, 0.2, 0.7)
    },
  ),

  scene(
    'science-fiction',
    'blaster-shots',
    'Blaster shots',
    1.3,
    'blaster, laser, shots, space battle, weapon, future',
    1.8,
    (s) => {
      for (const [k, t] of [0.02, 0.24, 0.46].entries()) {
        const p = [1, 0.96, 1.05][k]!
        s.tone(
          t,
          0.8,
          0.3,
          (u) => p * (170 + 1500 * Math.exp(-u / 0.035)),
          hit(0.0015, 0.055),
          buzz(22, 0.9),
        )
        s.tone(
          t,
          0.3,
          0.3,
          (u) => p * (173 + 3100 * Math.exp(-u / 0.03)),
          hit(0.001, 0.05),
          [1, 0, 0.4],
        )
        s.puff(t, 0.9, 2600, 0.6, 0.012)
        s.thump(t, 0.9, 240, 85, 0.04)
        s.air(t + 0.03, 0.25, 0.4, glide(2600, 700, 0.3), 2.5, hit(0.01, 0.09))
      }
      s.room(1.1, 0.25)
    },
  ),

  scene(
    'science-fiction',
    'robot-walk-loop',
    'Robot walking',
    4.8,
    'robot, walk, steps, servo, android, machine',
    2,
    (s) => {
      for (let k = 0; k < 6; k++) {
        const t = 0.8 * k
        const side = k % 2 ? 1.06 : 1
        s.thump(t, 1.2, 125, 66, 0.06)
        s.blow(t, 0.7, body(310, PLATE, [34, 0.005]), 0.0003, side)
        s.blow(t + 0.05, 0.3, body(720, PLATE, IRON), 0.0002, side)
        s.air(t + 0.06, 0.2, 0.14, 4200, 0.9, hit(0.004, 0.035))
        // the hip motor swings the other leg forward
        const turn = (u: number) => side * (95 + 120 * push(0.46, 0.8)(u))
        s.tone(t + 0.24, 0.17, 0.46, turn, push(0.46, 0.4), buzz(10, 0.8))
        s.tone(t + 0.24, 0.07, 0.46, (u) => 9 * turn(u), push(0.46, 0.4), [1, 0.4, 0.2])
        s.blow(t + 0.71, 0.18, body(1400, PLATE, [90, 0.004]), 0.0001)
      }
      s.bed(0.02, 240, 1)
      s.room(0.7, 0.2)
    },
    0.45,
  ),

  scene(
    'science-fiction',
    'robot-chatter',
    'Robot chatter',
    2,
    'robot, beeps, talking, droid, cute, computer',
    0.6,
    (s) => {
      let t = 0.02
      for (let k = 0; t < 1.75; k++) {
        const long = k % 5 === 4 ? s.rand(0.2, 0.3) : s.rand(0.05, 0.11)
        const f = 480 * 2 ** (s.rand(0, 24) / 12)
        const to = f * 2 ** s.rand(-0.7, 0.7)
        const trill = k % 3 === 1 ? 0.22 : 0
        const wide = k % 2 ? [1, 0.1, 0.4, 0.05, 0.2] : [1, 0.25, 0.08]
        s.tone(
          t,
          0.6,
          long,
          (u) => glide(f, to, long)(u) * (1 + trill * Math.sin(TAU * 34 * u)),
          (u) => hold(long, 0.006, 0.012)(u) * Math.exp((-1.6 * u) / long),
          wide,
        )
        t += long + (k % 5 === 4 ? s.rand(0.08, 0.14) : s.rand(0.01, 0.045))
      }
      s.room(0.4, 0.15)
    },
  ),

  scene(
    'science-fiction',
    'robot-shutdown',
    'Robot shuts down',
    3,
    'robot, off, power, battery, android, stop',
    1.7,
    (s) => {
      for (const [t, f, long] of [
        [0.02, 990, 0.1],
        [0.26, 880, 0.13],
        [0.58, 700, 0.18],
      ] as const)
        s.tone(
          t,
          0.4,
          long,
          (u) => f * (1 - 0.25 * (u / long)),
          hold(long, 0.006, 0.03),
          [1, 0.1, 0.3],
        )
      const run = (t: number) => 24 + 230 * (1 - ramp(t, 0, 1.75))
      s.tone(0.1, 0.24, 1.8, run, (t) => 1 - ramp(t, 1.2, 1.8), buzz(16, 0.8))
      s.tone(
        0.1,
        0.09,
        1.8,
        (t) => 11 * run(t),
        (t) => 1 - ramp(t, 0.8, 1.6),
        [1, 0.3],
      )
      // the arms drop, then the head
      for (const [t, g, f] of [
        [1.72, 0.7, 330],
        [1.86, 0.55, 365],
        [2.3, 1, 260],
      ] as const) {
        s.thump(t, 0.9 * g, 140, 78, 0.04)
        s.blow(t, 0.9 * g, body(f, PLATE, [26, 0.004]), 0.0002)
      }
      s.blow(2.41, 0.35, body(275, PLATE, [26, 0.004]), 0.0002)
      s.air(1.95, 0.2, 0.7, glide(3600, 1800, 0.6), 1, hit(0.03, 0.16))
      s.room(0.7, 0.2)
    },
  ),

  scene(
    'science-fiction',
    'future-door',
    'Sliding future door',
    1.5,
    'door, sliding, spaceship, automatic, science fiction, open',
    1.7,
    (s) => {
      s.air(0.01, 0.8, 0.3, line([0, 5200], [0.2, 2600]), 0.9, hit(0.004, 0.04))
      s.blow(0.02, 0.35, body(980, PLATE, [80, 0.004]), 0.0002)
      // both leaves run off on their magnets
      s.air(0.12, 0.6, 0.5, line([0, 700], [0.3, 2300], [0.5, 1500]), 1.4, push(0.5, 0.8))
      s.tone(0.12, 0.2, 0.5, line([0, 130], [0.3, 390], [0.5, 280]), push(0.5, 0.7), buzz(8, 1.1))
      s.thump(0.62, 1.2, 150, 72, 0.05)
      s.blow(0.62, 0.6, body(420, PLATE, [34, 0.006]), 0.0003)
      s.air(0.63, 0.3, 0.6, glide(4600, 2600, 0.4), 0.9, hit(0.01, 0.1))
      s.room(0.9, 0.2)
    },
  ),

  scene(
    'science-fiction',
    'warp-start',
    'Warp start',
    3.5,
    'warp, light speed, spaceship, space, jump, launch',
    1.8,
    (s) => {
      const climb = (t: number) => 48 * 2 ** (3.1 * (t / 2) ** 1.7)
      const load = (t: number) => (0.15 + 0.85 * (t / 2) ** 1.5) * (1 - ramp(t, 1.97, 2.02))
      s.tone(0, 0.7, 2.03, climb, load, buzz(26, 0.85))
      s.tone(0, 0.5, 2.03, (t) => 1.507 * climb(t), load, buzz(18, 0.95))
      s.air(0, 0.35, 2.03, (t) => 9 * climb(t), 3, load)
      // a breath held, then everything streaks away
      s.puff(2.1, 1.6, 2400, 0.4, 0.02)
      s.thump(2.1, 2.4, 130, 40, 0.2)
      s.air(2.1, 1.3, 1.4, glide(5200, 260, 1.1), 0.9, hit(0.004, 0.3))
      s.tone(2.1, 0.35, 1.4, glide(1500, 70, 0.9), hit(0.004, 0.22), buzz(14, 1))
      s.room(2.2, 0.25)
    },
  ),

  scene(
    'science-fiction',
    'warp-end',
    'Warp end',
    3,
    'warp, arrival, spaceship, space, slow down, science fiction',
    1.8,
    (s) => {
      s.air(
        0,
        1,
        0.62,
        glide(420, 5200, 0.6),
        1,
        (t) => (0.03 + 0.97 * (t / 0.6) ** 2.5) * (1 - ramp(t, 0.59, 0.62)),
      )
      s.thump(0.62, 2.2, 150, 46, 0.18)
      s.puff(0.62, 1, 900, 0.5, 0.03)
      // the drive runs down to the hum of an idle ship
      const fall = (t: number) => 62 + 900 * Math.exp(-t / 0.2)
      const idle = (t: number) => (0.42 + 0.58 * Math.exp(-t / 0.35)) * (1 - ramp(t, 1.5, 2.35))
      s.tone(0.62, 0.5, 2.38, fall, idle, buzz(20, 0.9))
      s.tone(0.62, 0.4, 2.38, (t) => 1.009 * fall(t), idle, buzz(12, 1))
      s.air(0.62, 0.3, 2.38, (t) => 4 * fall(t), 1.5, idle)
      s.room(1.8, 0.25)
    },
  ),

  scene(
    'science-fiction',
    'landing-thrusters',
    'Spaceship lands',
    3.5,
    'spaceship, landing, thrusters, touchdown, space, engine',
    1.6,
    (s) => {
      const shake = s.flutter(17, 0.3)
      const power = (t: number) =>
        ramp(t, 0, 0.25) * (0.7 + 0.3 * ramp(t, 1, 2)) * (1 - ramp(t, 2.12, 2.55))
      s.air(0, 0.95, 2.6, line([0, 420], [2, 300], [2.6, 130]), 0.7, (t) => power(t) * shake(t))
      s.air(
        0,
        0.24,
        2.6,
        line([0, 2300], [2.1, 1700], [2.6, 700]),
        0.6,
        (t) => power(t) * shake(t + 1),
      )
      s.tone(0, 0.2, 2.9, line([0, 330], [2.1, 245], [2.9, 60]), (t) => power(t * 0.9), buzz(9, 1))
      for (const t of [0.42, 0.95, 1.25, 1.72])
        s.air(t, 1.3, 0.4, 4400, 0.9, hold(s.rand(0.1, 0.18), 0.006, 0.05))
      // the legs take the weight
      s.thump(2.14, 2.2, 105, 50, 0.12)
      s.blow(2.14, 1.3, body(190, PLATE, [16, 0.004]), 0.0004)
      s.blow(2.24, 0.6, body(222, PLATE, [18, 0.004]), 0.0004)
      s.air(2.55, 0.5, 0.9, glide(5200, 3200, 0.8), 0.9, hit(0.02, 0.22))
      s.room(1.4, 0.2)
    },
  ),

  scene(
    'science-fiction',
    'scanner-beam',
    'Scanner beam',
    2.7,
    'scanner, scan, beam, laser, science fiction, analysis',
    1.3,
    (s) => {
      const sweep = (t: number) => 0.5 - 0.5 * Math.cos((TAU * t) / 1.2)
      const on = hold(2.5, 0.05, 0.1)
      const beat = (t: number) => on(t) * (0.6 + 0.4 * Math.sin(TAU * 27 * t))
      s.tone(
        0.02,
        0.3,
        2.5,
        (t) => 140 * 2 ** (0.5 * sweep(t)),
        beat,
        [0.3, 0.3, 0.4, 0.6, 0.8, 1, 0.9, 0.7, 0.5, 0.4, 0.3, 0.2],
      )
      s.tone(0.02, 0.22, 2.5, (t) => 880 * 2 ** (1.4 * sweep(t)), on, [1, 0.12])
      s.air(0.02, 0.25, 2.5, (t) => 1300 * 2 ** (1.7 * sweep(t)), 5, beat)
      for (const t of [2.44, 2.54])
        s.tone(t, 0.45, 0.07, () => 2093, hold(0.07, 0.004, 0.02), [1, 0.1])
      s.room(0.5, 0.15)
    },
  ),

  scene(
    'science-fiction',
    'cryo-chamber',
    'Cryo chamber opens',
    3.5,
    'cryo, freezer, steam, capsule, laboratory, spaceship',
    1.6,
    (s) => {
      for (const [t, f] of [
        [0.02, 520],
        [0.24, 560],
      ] as const) {
        s.blow(t, 1, body(f, PLATE, [44, 0.005]), 0.0002)
        s.thump(t, 0.7, 170, 95, 0.03)
      }
      // cold gas escapes, then falls to the floor
      s.air(
        0.42,
        1,
        3,
        line([0, 6200], [0.5, 4300], [3, 2400]),
        0.7,
        (t) => ramp(t, 0, 0.03) * (0.25 + 0.75 * Math.exp(-t / 0.4)) * (1 - ramp(t, 1.6, 2.9)),
      )
      s.air(0.42, 0.45, 1.6, 700, 0.7, hit(0.02, 0.3))
      s.tone(
        0.75,
        0.16,
        1.7,
        line([0, 70], [0.3, 118], [1.4, 118], [1.7, 64]),
        push(1.7, 0.5),
        buzz(12, 0.9),
      )
      s.thump(2.47, 1, 130, 76, 0.05)
      s.blow(2.47, 0.5, body(300, PLATE, [40, 0.006]), 0.0003)
      s.grains(
        0.8,
        3.3,
        (t) => 1.4 * push(2.6, 0.7)(t - 0.75),
        () => 34,
        [2600, 7200],
        0.006,
      )
      s.room(1.2, 0.22)
    },
  ),

  scene(
    'science-fiction',
    'alien-signal',
    'Alien signal',
    3.4,
    'alien, signal, radio, space, message, mystery',
    1.3,
    (s) => {
      s.air(0, 0.13, 3.4, (t) => 1500 + 700 * Math.sin(TAU * 0.7 * t), 1.2, hold(3.3, 0.1, 0.4))
      s.grains(
        0.05,
        3.1,
        () => 0.5,
        () => 30,
        [1200, 5000],
        0.002,
      )
      // the same five signs come twice: two tones multiplied, so nothing in them is a chord
      const signs = [
        [620, 0.16],
        [930, 0.09],
        [540, 0.09],
        [1240, 0.24],
        [700, 0.3],
      ] as const
      for (const start of [0.1, 1.62]) {
        let t = start
        for (const [k, [f, long]] of signs.entries()) {
          const amp = hold(long, 0.015, 0.04)
          const mod = 1.414 * f
          const bend = (u: number) => f * (1 + (k === 3 ? 0.35 : 0.04) * (u / long))
          s.tone(t, 0.5, long, bend, (u) => amp(u) * Math.sin(TAU * mod * u), [1, 0.3])
          s.tone(t, 0.16, long, (u) => bend(u) / 2, amp, [1, 0.4, 0.2])
          t += long + 0.055
        }
      }
      s.echo(3000, [0.19, 0.35], [0.38, 0.16])
      s.room(2.4, 0.25)
    },
  ),

  scene(
    'vehicles',
    'drone-swarm-loop',
    'Drone swarm',
    6,
    'drones, swarm, robots, flying, propellers, future',
    1.3,
    (s) => {
      for (let k = 0; k < 9; k++) {
        // whole turns in the loop, so every motor runs on over the join
        const f = Math.round(s.rand(135, 300) * 6) / 6
        const steer = s.flutter(0.5, 0.05)
        const near = s.flutter(0.3, 0.6)
        let mean = 0
        for (let i = 0; i < 6000; i++) mean += steer(i / 1000) / 6000
        s.tone(
          s.rand(0, 6),
          0.12,
          6,
          (t) => (f * steer(t)) / mean,
          near,
          [1, 0.8, 0.45, 0.6, 0.3, 0.35, 0.2, 0.2, 0.12, 0.1],
        )
        s.bed(0.035, 11 * f, 2.5, near)
      }
      s.bed(0.06, 700, 0.6, s.flutter(0.4, 0.3))
    },
  ),

  scene(
    'science-fiction',
    'time-machine',
    'Time machine',
    3.5,
    'time travel, clock, machine, ticking, science fiction, past',
    1.9,
    (s) => {
      // the clock runs away
      let k = 0
      for (let t = 0.03; t < 2.25; t += 0.36 * Math.exp(-1.35 * t)) {
        const f = k++ % 2 ? 1650 : 2050
        const g = 2.2 - 0.6 * t
        s.blow(t, g, body(f, BAR, [120, 0.006]), 0.0001)
        s.blow(t, 0.4 * g, body(470, LUMP, WOOD), 0.0003)
      }
      const spin = (t: number) => 60 * 2 ** (3 * (t / 2.3) ** 1.6)
      const load = (t: number) => (t / 2.3) ** 1.4 * (1 - ramp(t, 2.24, 2.3))
      s.tone(
        0,
        0.26,
        2.3,
        spin,
        (t) => load(t) * (0.75 + 0.25 * Math.sin(TAU * 9 * t)),
        buzz(20, 0.9),
      )
      s.air(0, 0.3, 2.3, (t) => 8 * spin(t), 2.5, load)
      // it lets go: one bell struck in another century
      s.thump(2.3, 2, 140, 48, 0.12)
      s.puff(2.3, 1, 1800, 0.5, 0.02)
      s.blow(2.3, 0.6, body(392, [0.5, 1, 1.19, 1.5, 2, 2.67, 3.01], [2.6, 0.0011]), 0.0002)
      s.room(2.4, 0.3)
    },
  ),

  scene(
    'people',
    'space-suit-loop',
    'Breath in a space suit',
    6,
    'space suit, breathing, astronaut, helmet, oxygen, space',
    1.3,
    (s) => {
      s.tone(
        0,
        0.03,
        6,
        () => 100,
        () => 1,
        [1, 0.6, 0.5, 0.3],
      )
      s.bed(0.03, 420, 0.8)
      for (const at of [0.1, 3.1]) {
        // in: the valve opens and gas hisses; out: warm air close to the glass
        s.blow(at, 0.2, body(1500, PLATE, [130, 0.004]), 0.0001)
        const inward = push(1.05, 0.7)
        s.air(at, 0.34, 1.05, line([0, 1500], [1.05, 2150]), 2.4, inward)
        s.air(at, 0.12, 1.05, 4300, 1.2, inward)
        s.blow(at + 1.12, 0.14, body(1150, PLATE, [130, 0.004]), 0.0001)
        const outward = (t: number) => ramp(t, 0, 0.12) * (1 - ramp(t, 0.35, 1.35))
        s.air(at + 1.3, 0.42, 1.35, line([0, 760], [1.35, 520]), 1.6, outward)
        s.air(at + 1.3, 0.12, 1.35, 1700, 1.8, outward)
      }
      s.room(0.25, 0.3, 0.6)
    },
    0.4,
  ),
]
