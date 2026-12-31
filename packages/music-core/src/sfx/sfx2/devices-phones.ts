// SPDX-License-Identifier: Apache-2.0
/**
 * Telephones, signals on the line and radio. Tones of the line are generic pairs, heard
 * through the 300 to 3400 Hz of a telephone.
 */
import { hit, mix, shape, svf, tone, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { line, type Curve, type Mode } from './kit'
import { arc, board, device, plastic, steel, type Desk } from './devices-kit'
import { between, unit } from './machines-kit'

/** what a telephone line lets through */
function phoneLine(x: Signal, sr: number): Signal {
  const high = svf(svf(x, sr, 'high', 300), sr, 'high', 300)
  return svf(svf(high, sr, 'low', 3400), sr, 'low', 3400)
}

/** a pair of line tones under `envelope` */
function pair(d: Desk, low: number, high: number, envelope: Curve): Signal {
  return mix(d.tone(low, [1, 0.02], envelope), d.tone(high, [1, 0.02], envelope), d.sr)
}

/** the hiss that stays on the line between the signals */
const lineNoise = (d: Desk, gain: number) =>
  d.under(phoneLine(d.hiss('band', 1200, 0.5), d.sr), gain)

/** bits as two tones without a break in phase */
function keyed(d: Desk, seconds: number, rate: number, zero: number, one: number): Signal {
  const bits = Array.from({ length: Math.ceil(seconds * rate) + 1 }, () => d.rand(0, 1) < 0.5)
  const f = (t: number) => (bits[Math.floor(t * rate)] ? one : zero)
  return tone(Math.round(seconds * d.sr), d.sr, f, arc(seconds, 0.004, 0.004))
}

/** several steady tones at once */
function chord(d: Desk, seconds: number, list: number[], gain = 1): Signal {
  const p = d.part(seconds)
  const x = p.silence()
  const each = gain / Math.sqrt(list.length)
  for (const f of list) mix(x, p.tone(f, [1], arc(seconds, 0.005, 0.005)), d.sr, 0, each)
  return x
}

/** a keypad's tones: the row's and the column's */
const KEYS: Record<string, [number, number]> = {
  '0': [941, 1336],
  '2': [697, 1336],
  '4': [770, 1209],
  '5': [770, 1336],
  '7': [852, 1209],
  '8': [852, 1336],
  '9': [852, 1477],
}

/** a small brass bell, cast a little uneven, so that it beats slowly */
const gong = (f: number, k: number): Mode[] => [
  [f, 0.8, 0.5 * k],
  [f * 1.0011, 0.35, 0.55 * k],
  [f * 2.71, 0.75, 0.26 * k],
  [f * 4.93, 0.5, 0.13 * k],
  [f * 7.6, 0.25, 0.06 * k],
]

// one line per layer of a sound; the formatter would give every number triple its own
// prettier-ignore
export const phones: Sfx1Module[] = [
  device('rotary-dial', 'machines', 'Rotary dial', 'rotary', 3.2, 'telephone, dial, old, vintage, number', (d) => {
    // each number: the finger turns the disc against its spring to the stop, then a governor
    // lets it run back at an even speed, the contact opening ten times a second
    const number = (at: number, pulses: number) => {
      const pull = 0.16 + pulses * 0.035
      const back = 0.12 + pulses * 0.1
      const start = at + pull + 0.07
      d.slip(at, pull, 0.28,(t) => 45 + 60 * Math.sin((Math.PI * t) / pull), 0.2, [[900, 3, 0.7], [2100, 3, 1], [4300, 2, 0.5]], arc(pull, 0.03, 0.02))
      d.knock(at + pull, 0.75, steel(980, 0.012), 2600, 0.7)
      d.slip(start, back, 0.15, () => 128, 0.12, [[620, 4, 0.8], [1450, 5, 1], [2900, 3, 0.6]], arc(back, 0.03, 0.02))
      d.rub(start, back, 0.04,[[2400, 0.8, 1]], arc(back, 0.04, 0.02))
      for (let k = 0; k < pulses; k++) {
        d.knock(start + 0.06 + k * 0.1, 0.62, steel(1500, 0.006), 3400, 0.8, 0.0015)
        d.knock(start + 0.1 + k * 0.1, 0.3, steel(1750, 0.005), 3900, 0.7, 0.001)
      }
      d.knock(start + back, 1, plastic(430, 0.022), 1900, 0.7, 0.003)
      d.ring(start + back, 0.06, gong(1260, 0.5))
      return start + back
    }
    number(number(0.01, 8) + 0.26, 5)
    return d.done(3.4, 0.18, 0.25)
  }),
  device('old-phone-bell', 'machines', 'Old telephone bell', 'oldphone', 3.3, 'telephone, ring, bell, vintage, call', (d) => {
    // one clapper between two brass bells, struck in turn, on a hollow case
    const count = 86
    for (let k = 0; k < count; k++) {
      const at = 0.008 + k * 0.0235 + d.rand(0, 0.0015)
      const force = d.rand(0.75, 1) * Math.min(1, 0.6 + k * 0.1)
      // the clapper comes back before a bell can ring out; only its last two strokes do. Rung out
      // each time, the strokes would melt into one steady chord
      const free = k < count - 2 ? 0.12 : 0.85
      d.ring(at, 0.3 * force, gong(k % 2 ? 1322 : 1085, free))
      d.snap(at, 1.2 * force, 4200, 1, 0.0018)
      d.ring(at, 0.35 * force, board(310, 0.012))
    }
    return d.done(1.7, 0.22, 0.5, 0.5)
  }),
  device('desk-phone-ring', 'machines', 'Office phone ringing', 'deskphon', 2.7, 'telephone, ring, office, call, electronic', (d) => {
    // two tones changed fourteen times a second by a small loudspeaker in a plastic case
    const on: Curve = (t) => between(0.005, 0.955, 0.006)(t) + between(1.355, 2.305, 0.006)(t)
    const f: Curve = (t) => (Math.floor(t * 28) % 2 ? 1180 : 940)
    const x = d.tone(f, [1, 0.12, 0.42, 0.06, 0.2, 0.03, 0.08], on)
    d.under(d.peaks(x, [[1050, 1.4, 1], [2900, 1.8, 0.9]], 0.25), 1)
    return d.done(1.1, 0.24, 0.35, 0.2)
  }),
  device('dial-tone-loop', 'machines', 'Dial tone', 'dialtone', 4, 'telephone, line, hum, call, waiting', (d) => {
    d.under(pair(d, 350, 440, () => 1), 1)
    lineNoise(d, 0.02)
    return d.out
  }),
  device('busy-tone', 'machines', 'Busy tone', 'busytone', 3.3, 'telephone, engaged, line, call, beep', (d) => {
    d.under(pair(d, 480, 620, (t) => between(0, 0.38, 0.006)(t % 0.72)), 1)
    lineNoise(d, 0.025)
    return d.out
  }),
  device('ringing-tone', 'machines', 'Ringing at the other end', 'ringtone', 3.3, 'telephone, line, call, waiting, answer', (d) => {
    const on: Curve = (t) =>
      between(0.01, 0.43, 0.012)(t % 1.95) + between(0.64, 1.06, 0.012)(t % 1.95)
    d.under(pair(d, 440, 480, on), 1)
    lineNoise(d, 0.03)
    return d.out
  }),
  device('phone-put-down', 'machines', 'Receiver put down', 'hangup', 0.9, 'telephone, hang up, receiver, end call', (d) => {
    // one end of the receiver, then the other; the hook goes down and the bell inside shivers
    d.knock(0.01, 0.8, plastic(610, 0.017), 2300, 0.7, 0.003)
    d.knock(0.085, 1.3, plastic(395, 0.026), 1700, 0.8, 0.004)
    d.ring(0.085, 0.8, board(168, 0.03))
    d.knock(0.118, 0.55, steel(1250, 0.01), 3000, 0.6)
    d.knock(0.165, 0.3, plastic(700, 0.013), 2400, 0.6)
    d.ring(0.087, 0.075, gong(1085, 0.55))
    d.ring(0.12, 0.05, gong(1322, 0.5))
    return d.done(5.5, 0.22, 0.3, 0.3)
  }),
  device('phone-picked-up', 'machines', 'Receiver picked up', 'pickup', 2.2, 'telephone, answer, receiver, dial tone', (d) => {
    d.knock(0.01, 0.6, plastic(520, 0.018), 2100, 0.7, 0.003)
    d.rub(0.02, 0.2, 0.12, [[1500, 1, 1], [3600, 1, 0.5]], arc(0.2, 0.03, 0.12))
    d.knock(0.075, 0.9, steel(1120, 0.011), 2800, 0.7)
    d.knock(0.1, 0.5, plastic(840, 0.012), 2600, 0.6)
    d.ring(0.075, 0.05, gong(1085, 0.4))
    d.knock(0.33, 0.25, plastic(720, 0.012), 2000, 0.5)
    // the tone in the earpiece comes near the ear
    const near = line([0.42, 0], [0.7, 0.11], [2, 0.11],[2.2, 0])
    d.under(d.peaks(pair(d, 350, 440, near), [[900, 0.8, 1]], 0.4), 0.8)
    return d.done(2.4, 0.15, 0.25)
  }),
  device('phone-keypad', 'machines', 'Dialling on a keypad', 'keypad', 2.3, 'telephone, number, buttons, call, tones', (d) => {
    let at = 0.01
    for (const key of '2580479') {
      const on = d.rand(0.105, 0.15)
      d.add(chord(d, on, KEYS[key]!, 1.3), at + 0.012, 0.55)
      d.knock(at, 0.4, plastic(880, 0.009), 2300, 0.6)
      d.knock(at + on + 0.02, 0.16, plastic(1150, 0.007), 2900, 0.5)
      at += on + d.rand(0.13, 0.2)
    }
    return d.done(1.4, 0.14, 0.2, 0.1)
  }),
  device('walkie-talkie', 'machines', 'Walkie-talkie', 'walkie', 1.7, 'radio, two way, click, static, over', (d) => {
    // key down, the open channel, the tone that ends a message, then the burst of static before
    // the receiver mutes itself
    d.knock(0.01, 0.9, plastic(820, 0.012), 2600, 0.8)
    const open = line([0.03, 0], [0.035, 0.5], [0.6, 0.4], [0.61, 0.2], [0.98, 0.2], [0.985, 1.5], [1.23, 1.35], [1.236, 0])
    const x = shape(d.air(1.7, [[1100, 0.8, 1], [2300, 1.2, 0.8]]), d.sr, open)
    const beep: Curve = (t) => between(0.64, 0.77, 0.004)(t) + between(0.79, 0.93, 0.004)(t)
    mix(x, d.tone((t) => (t < 0.78 ? 1040 : 1390), [1, 0.25, 0.3], beep), d.sr, 0, 0.9)
    d.scatter(0.05, 0.6, () => 40, (t) => mix(x, d.burst(d.rand(900, 2600), 2, 0.0005, 0.003), d.sr, t, 2))
    d.under(phoneLine(x.map((v) => Math.tanh(1.6 * v)), d.sr), 1)
    d.knock(1.24, 1, plastic(700, 0.012), 2400, 0.8)
    d.knock(1.33, 0.7, plastic(980, 0.01), 3000, 0.7)
    return d.done(1.6, 0.12, 0.2, 0.2)
  }),
  device('intercom-buzz', 'home', 'Door intercom buzzer', 'intercom', 1.9, 'door, entry, buzzer, flat, open', (d) => {
    // the strike plate's coil on alternating current: its iron hits a stop a hundred times a second
    const buzz = d.shape(d.train(100, [1, 0.72], 0.12, 0.02), between(0.02, 1.42, 0.012))
    d.under(unit(d.peaks(buzz, [[210, 3, 0.7], [640, 4, 0.8], [1330, 5, 1], [2750, 4, 0.8], [4600, 3, 0.4]])), 0.7)
    d.knock(0.015, 1.3, steel(720, 0.016), 2200, 0.7)
    d.knock(1.43, 1.6, steel(610, 0.02), 1900, 0.8, 0.004)
    d.ring(1.43, 1, board(190, 0.03))
    return d.done(4, 0.3, 0.6, 0.3)
  }),
  device('modem', 'machines', 'Dial-up modem', 'modem', 3.5, 'internet, dial up, retro, handshake, connect', (d) => {
    // the answer tone, turned over in phase half way
    d.add(chord(d, 0.3, [2100]), 0.01, 0.9)
    d.add(chord(d, 0.28, [2100]), 0.314, -0.9)
    // both sides tell what they can do, slowly keyed: high against low
    d.add(keyed(d, 0.42, 300, 1850, 1650), 0.62, 0.75)
    d.add(keyed(d, 0.4, 300, 1180, 980), 0.84, 0.85)
    // the line is probed with combs of tones
    d.add(chord(d, 0.1, [1200, 2400]), 1.27)
    d.add(chord(d, 0.17, [300, 450, 600, 750, 1050, 1350, 1500, 1650, 1950, 2100, 2250, 2550, 2700, 2850, 3000, 3150], 1.3), 1.38)
    d.add(chord(d, 0.09, [1200, 1800]), 1.56)
    d.add(chord(d, 0.19, [450, 600, 750, 1050, 1350, 1650, 1950, 2250, 2550, 2850, 3150], 1.3), 1.66)
    // training: a hoarse, turning buzz, then the scrambled data, which is noise
    d.slip(1.87, 0.34, 0.65, () => 200, 0.1, [[1800, 1, 1], [900, 1.5, 0.6]], arc(0.34, 0.01, 0.01))
    d.rub(2.23, 0.28, 0.65, [[1700, 0.7, 1]], arc(0.28, 0.004, 0.004))
    d.add(chord(d, 0.07, [1800]), 2.52, 0.9)
    d.rub(2.6, 0.88, 0.8, [[900, 0.7, 0.8], [1900, 0.7, 1], [2900, 1, 0.6]], line([0, 0], [0.005, 1], [0.6, 1], [0.87, 0]))
    lineNoise(d, 0.02)
    return phoneLine(d.out, d.sr)
  }),
  device('fax', 'machines', 'Fax machine', 'fax', 3.4, 'office, document, telephone, send, paper', (d) => {
    const speaker = d.silence()
    mix(speaker, chord(d, 0.5, [2100]), d.sr, 0.01, 0.75)
    mix(speaker, keyed(d, 0.62, 300, 1850, 1650), d.sr, 0.56, 0.8)
    mix(speaker, shape(d.air(0.36, [[1750, 0.8, 1]]), d.sr, arc(0.36, 0.004, 0.02)), d.sr, 1.22, 0.7)
    d.under(phoneLine(speaker, d.sr), 0.8)
    // the page comes out line by line: a stepping motor in short runs, paper over the edge
    for (let k = 0; k < 17; k++) {
      const t = 1.62 + k * 0.082
      d.slip(t, 0.052, 0.55, () => 420, 0.05, [[420, 6, 1], [1260, 6, 0.8], [2900, 3, 0.5]], arc(0.052, 0.004, 0.012))
      d.knock(t + 0.055, 0.3, plastic(900, 0.007), 2600, 0.6)
    }
    d.rub(1.62, 1.42, 0.1, [[4200, 0.8, 1]], arc(1.42, 0.05, 0.05))
    d.knock(3.08, 1.3, steel(760, 0.018), 2600, 1, 0.005)
    d.snap(3.075, 0.8, 3800, 0.8, 0.012)
    return d.done(1.5, 0.16, 0.25, 0.15)
  }),
  device('telegraph', 'machines', 'Telegraph', 'telegrph', 2.6, 'morse, code, signal, old, message', (d) => {
    // the sounder's brass arm falls on its anvil and springs back to the upper stop
    let at = 0.02
    for (const sign of '-. .-- -.- ..') {
      if (sign === ' ') {
        at += 0.12
        continue
      }
      const long = sign === '-' ? 0.185 : 0.066
      d.knock(at, 1, steel(1240, 0.014), 3200, 0.7, 0.0018)
      d.ring(at, 0.7, board(330, 0.018))
      d.knock(at + long, 0.55, steel(1690, 0.01), 3900, 0.6, 0.0014)
      d.ring(at + long, 0.3, board(410, 0.014))
      at += long + 0.075
    }
    return d.done(3.4, 0.2, 0.25, 0.2)
  }),
  device('radio-tuning', 'machines', 'Tuning a radio', 'radiotun', 3.5, 'radio, static, search, station, old', (d) => {
    // a carrier whistles down to nothing and up again as the dial passes each station
    const seconds = 3.5
    const dial = line([0, 0], [1.05, 0.9], [1.3, 1], [2.2, 2.05], [2.5, 2.1], [3.5, 3.1])
    const stations = [0.45, 1.02, 1.6, 2.1, 2.75]
    const beside = (t: number, station: number) =>
      Math.min(6000, Math.abs(dial(t) - station) * 11000)
    const level: Curve = (t) => {
      let nearest = 6000
      for (const station of stations) nearest = Math.min(nearest, beside(t, station))
      return Math.exp(-((nearest / 900) ** 2))
    }
    const x = d.silence()
    stations.forEach((station, k) => {
      const heard: Curve = (t) => {
        const f = beside(t, station)
        return (Math.min(1, f / 260) * (1 - f / 6000)) / (1 + (f / 1900) ** 2)
      }
      mix(x, d.tone((t) => 20 + beside(t, station), [1, 0.15], heard), d.sr, 0, k % 2 ? 0.75 : 0.45)
    })
    // what a station plays: loose chords, heard only while the dial stands on it
    for (let t = 0; t < 3.4; t += 0.24) {
      const root = 330 * 2 ** (Math.floor(d.rand(0, 5)) / 6)
      const near = level(t + 0.12)
      if (near > 0.05)
        for (const ratio of [1, 1.26, 1.5, 2])
          mix(x, d.part(0.26).tone(root * ratio, [1, 0.6, 0.45, 0.3, 0.2], hit(0.01, 0.16)), d.sr, t, 0.22 * near)
    }
    const hiss = d.air(seconds, [[1300, 0.6, 1], [2800, 0.9, 0.6]])
    mix(x, shape(hiss, d.sr, (t) => 0.55 * (1 - 0.82 * level(t))), d.sr)
    d.scatter(0.05, 3.4, () => 14, (t) => mix(x, d.burst(d.rand(800, 2600), 1, 0.0004, 0.005), d.sr, t, d.rand(0.6, 2) * (1 - 0.7 * level(t))))
    const cone = d.peaks(phoneLine(x, d.sr), [[520, 1.5, 0.5], [1500, 1, 0.6]], 0.6)
    d.under(shape(cone, d.sr, arc(seconds, 0.03, 0.25)), 1)
    return d.done(1.5, 0.12, 0.25)
  }),
]
