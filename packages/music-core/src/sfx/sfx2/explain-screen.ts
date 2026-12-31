// SPDX-License-Identifier: Apache-2.0
/**
 * What moves on the screen of an explainer film: charts, maps, reactions in a social clip and
 * the titles between chapters. One soft tuned bar carries the pitches; height is pitch.
 */
import type { Sfx1Module } from '../sfx1/types'
import {
  BAR,
  CARD,
  LUMP,
  PLASTIC,
  WOOD,
  body,
  midi,
  path,
  scene,
  span,
  type Scene,
} from './explain-kit'
import { glide, hold, type Curve, type Mode } from './people-sport-kit'

const KNOCK = body(240, LUMP, WOOD, 0.8)
const TILE = body(980, LUMP, PLASTIC, 0.5)
/** a stopped pipe: hardly any even harmonics */
const HOLLOW = [1, 0, 0.18, 0, 0.05]

const pluck =
  (rise: number, tau: number): Curve =>
  (t) =>
    t < rise ? t / rise : Math.exp(-(t - rise) / tau)

/** a chart's line: its tone follows the values and a pen's fibres run under it */
function chartLine(s: Scene, long: number, value: Curve, base: number) {
  const on = hold(long, 0.04, 0.05)
  s.tone(0.004, 0.55, long, (t) => base * 2 ** (1.7 * value(t)), on, HOLLOW)
  const fibres = [
    [2600, 1, 1],
    [5200, 1.3, 0.5],
  ] as const
  s.rub(0.004, 0.24, long, () => 900, 1, fibres, on)
}

/** a string of a felt piano: a fast decay over a slow one */
function key(s: Scene, at: number, gain: number, pitch: number, tau: number) {
  const f = midi(pitch)
  const modes: Mode[] = []
  for (let k = 1; k <= 6; k++) {
    const partial = f * k * Math.sqrt(1 + 0.0004 * k * k)
    const amp = 0.7 / k ** 1.5
    modes.push([partial, amp, (tau * 0.3) / k ** 0.5])
    modes.push([partial * 1.0005, amp * 0.4, tau / k ** 0.7])
  }
  s.strike(at, gain, modes, 0.003)
  s.puff(at, gain * 0.16, 420, 1, 0.01)
}

// one line per layer of a sound; the formatter would give every number pair its own
// prettier-ignore
const charts: Sfx1Module[] = [
  scene('interface', 'bar-grows', 'Bar growing', 1.2, 'chart, graph, increase, statistics, rise', (s) => {
    // a step for every unit, quick at first and slower towards the top, where the bar is capped
    const steps = 15
    for (let k = 0; k < steps; k++) {
      const at = 0.006 + 0.82 * (1 - Math.sqrt(1 - k / steps))
      s.note(at, 0.4 + 0.025 * k, 55 + 1.6 * k, 0.05)
    }
    s.note(0.85, 1, 79, 0.12)
    s.strike(0.85, 0.7, KNOCK)
    return s.close(0.3, 0.12, 1.4)
  }),
  scene('interface', 'bars-in-turn', 'Bars one by one', 1.85, 'chart, graph, statistics, columns, data', (s) => {
    // each bar shoots up to its own height and stops
    for (const [k, note] of [60, 65, 62, 69, 74].entries()) {
      const at = 0.006 + k * 0.3
      const f = midi(note)
      s.tone(at, 0.6, 0.12, glide(f * 0.4, f, 0.1), span(0, 0.12, 0.02), HOLLOW)
      s.note(at + 0.1, 1, note, 0.09)
      s.strike(at + 0.1, 0.45, KNOCK, 0.0003, 1.5)
    }
    return s.close(0.3, 0.12, 1.5)
  }),
  scene('interface', 'pie-slice', 'Pie slice in', 0.62, 'chart, share, percent, segment, data', (s) => {
    // it swings round its corner and sits snug between its neighbours
    s.air(0.004, 0.5, 0.25, (t) => 480 + 4600 * t, 1.6, (t) => Math.sin(Math.PI * (t / 0.25) ** 1.4) ** 2)
    s.strike(0.235, 0.8, TILE, 0.0003, 0.8)
    s.strike(0.262, 1.1, TILE, 0.0004, 0.55)
    s.thud(0.262, 0.7, 260, 175, 0.03)
    return s.close(0.25, 0.14, 1.7)
  }),
  scene('interface', 'line-rises', 'Chart line rising', 1.75, 'graph, growth, trend, up, profit', (s) => {
    chartLine(s, 1.3, path([0, 0], [0.32, 0.4], [0.5, 0.22], [0.82, 0.68], [0.98, 0.52], [1.28, 1]), 294)
    s.note(1.3, 0.9, 86, 0.13)
    s.note(1.3, 0.5, 74, 0.13)
    return s.close(0.35, 0.14, 1.2, 0.15)
  }),
  scene('interface', 'line-falls', 'Chart line falling', 1.7, 'graph, loss, trend, down, crash', (s) => {
    chartLine(s, 1.25, path([0, 1], [0.3, 0.68], [0.46, 0.8], [0.8, 0.3], [0.94, 0.42], [1.22, -0.1]), 220)
    s.note(1.25, 1, 50, 0.1, 0.002)
    s.strike(1.25, 0.9, KNOCK, 0.0005, 0.75)
    return s.close(0.35, 0.14, 1.2, 0.15)
  }),
  scene('interface', 'points-appear', 'Points on a chart', 1.5, 'dots, scatter plot, data, graph, map', (s) => {
    const scale = [79, 81, 84, 86, 88, 91, 93, 96]
    for (let k = 0; k < 13; k++) {
      const at = 0.006 + 1.15 * (k / 13) + s.pick(0, 0.05) * Math.sign(k)
      const gain = s.pick(0.45, 1)
      s.note(at, gain, scale[Math.floor(s.pick(0, 8))]!, 0.035, 0.0004)
      s.puff(at, 0.3 * gain, 4800, 1, 0.0015)
    }
    return s.close(0.4, 0.2, 1.4, 0.12)
  }),
  scene('interface', 'table-row', 'Table row in', 0.68, 'cells, list, spreadsheet, line, data', (s) => {
    // a strip slides in and its cells fall into place from left to right
    s.air(0.004, 0.24, 0.4, (t) => 1700 + 3000 * t, 1.2, hold(0.4, 0.05, 0.2))
    for (let k = 0; k < 5; k++) s.strike(0.05 + k * 0.075, 0.5 + 0.08 * k, TILE, 0.0003, 1.5 - 0.02 * k)
    s.strike(0.42, 1.1, TILE, 0.0004, 0.75)
    s.strike(0.42, 0.7, KNOCK)
    return s.close(0.2, 0.1, 1.7)
  }),
]

// prettier-ignore
const maps: Sfx1Module[] = [
  scene('interface', 'map-pin', 'Map pin dropped', 0.62, 'location, place, marker, here, travel', (s) => {
    s.air(0.004, 0.4, 0.15, (t) => 4200 - 14_000 * t, 2, (t) => (t / 0.15) ** 2)
    // the point goes into the board, the head of the pin shivers
    s.strike(0.152, 1.3, body(255, LUMP, CARD, 0.5))
    s.puff(0.152, 0.9, 2800, 1, 0.003)
    s.thud(0.152, 0.7, 210, 150, 0.03)
    const shiver = (t: number) => pluck(0.002, 0.07)(t) * (0.55 + 0.45 * Math.cos(2 * Math.PI * 27 * t))
    s.tone(0.155, 0.32, 0.4, () => 1130, shiver, [1, 0, 0.3])
    return s.close(0.25, 0.14, 2.6)
  }),
  scene('interface', 'route-drawn', 'Route on a map', 2.3, 'journey, path, travel, way, navigation', (s) => {
    // a dotted line, one step after the other, and the place where it ends
    for (const [k, bend] of [0, 2, 4, 2, 0, -3, -1, 2, 5, 7, 5, 4, 7, 9, 10].entries()) {
      s.note(0.006 + k * 0.108, 0.55, 67 + bend, 0.03, 0.0008)
      s.strike(0.006 + k * 0.108, 0.3, KNOCK, 0.0004, k % 2 ? 2.1 : 1.85)
    }
    s.strike(1.68, 0.8, KNOCK)
    s.note(1.68, 0.9, 79, 0.16)
    s.note(1.7, 0.6, 84, 0.18)
    return s.close(0.4, 0.15, 1.3, 0.2)
  }),
  scene('interface', 'country-lit', 'Country lights up', 1.9, 'map, region, highlight, glow, area', (s) => {
    s.strike(0.006, 0.7, TILE, 0.0002, 1.3)
    s.strike(0.03, 0.4, TILE, 0.0002, 0.9)
    // the light comes up like a lamp behind paper: low tones first, then the upper ones
    for (const [k, note] of [50, 57, 62, 66, 69, 76].entries()) {
      const rise = 0.12 + 0.07 * k
      const on = hold(1.85, rise, 1.1)
      const glow = (t: number) => on(t) * Math.exp(-Math.max(0, t - rise) / 0.7)
      const f = midi(note)
      s.tone(0.02, 0.3, 1.85, () => f, glow, [1, 0.45, 0.22, 0.1, 0.05])
      s.tone(0.02, 0.2, 1.85, () => f * 1.0022, glow, [1, 0.45, 0.22, 0.1])
    }
    s.note(0.5, 0.3, 90, 0.2)
    return s.close(0.9, 0.2, 1.1, 0.3)
  }),
  scene('objects', 'globe-spin', 'Globe spinning', 3.1, 'world, earth, turn, geography, travel', (s) => {
    // pushed by hand: the hollow ball rumbles on its axle, and its seam ticks at every quarter
    const slow = 1.15
    const speed = (t: number) => Math.exp(-t / slow)
    const roll = (t: number) => speed(t) * hold(3, 0.05, 0.4)(t)
    const ball = body(205, [1, 1.52, 2.1, 2.9, 4.2], [28, 0.02], 0.8)
    s.strike(0.006, 1, ball, 0.0015)
    s.puff(0.006, 0.6, 700, 0.8, 0.02)
    s.air(0.03, 0.2, 3, (t) => 260 + 340 * speed(t), 2, roll)
    s.air(0.03, 0.09, 3, (t) => 1300 + 1500 * speed(t), 1.5, roll)
    const quarters = 15
    for (let k = 1; k < quarters; k++) {
      const at = -slow * Math.log(1 - k / (quarters + 0.6))
      const gain = 0.52 + 0.52 * speed(at)
      s.strike(at, gain, ball, 0.0006, k % 4 ? 1.35 : 1.1)
      s.strike(at, gain * 0.5, TILE, 0.0002, k % 4 ? 1.7 : 1.4)
    }
    return s.close(0.35, 0.15, 1.5, 0.2)
  }),
]

/** a flat card flicked over a glass screen */
function flick(s: Scene, from: number, to: number) {
  const arc = (t: number) => Math.sin(Math.PI * Math.min(1, t / 0.13)) ** 1.3
  s.air(0.004, 0.8, 0.13, glide(from, to, 0.12), 1.5, arc)
}

// prettier-ignore
const social: Sfx1Module[] = [
  scene('interface', 'like', 'Like', 0.5, 'heart, love, reaction, social media, favourite', (s) => {
    // two beats of a small heart, the second one brighter
    s.thud(0.006, 0.7, 330, 240, 0.02)
    s.note(0.006, 0.7, 74, 0.05)
    s.thud(0.125, 0.7, 440, 320, 0.02)
    s.note(0.125, 1, 81, 0.09)
    s.note(0.125, 0.35, 93, 0.06)
    return s.close(0.25, 0.14, 1.6)
  }),
  scene('interface', 'likes-flood', 'Many likes', 2.3, 'hearts, popular, live, viral, reactions', (s) => {
    // hearts stream up the screen: each a dry pluck, thickest in the middle, higher on the whole
    const scale = [0, 2, 4, 7, 9]
    for (let k = 0; k < 46; k++) {
      const u = (k + s.pick(0, 0.9)) / 46
      const at = 0.006 + 1.95 * (u + 0.09 * Math.sin(2 * Math.PI * u))
      const step = Math.floor(8 * u + s.pick(0, 5))
      const f = midi(67 + 12 * Math.floor(step / 5) + scale[step % 5]!)
      s.tone(at, s.pick(0.3, 0.7), 0.1, (t) => f * (1 + 1.4 * t), pluck(0.002, 0.018), [1, 0.4, 0.1])
      s.puff(at, 0.12, 3500, 1, 0.0015)
    }
    return s.close(0.4, 0.2, 1.3, 0.15)
  }),
  scene('interface', 'comment-pop', 'Comment pops up', 0.66, 'speech bubble, reply, chat, social media, text', (s) => {
    // three dots of someone writing, then the bubble springs open
    for (let k = 0; k < 3; k++) s.note(0.006 + k * 0.085, 0.45, 76, 0.018, 0.0006)
    s.puff(0.3, 0.8, 1500, 0.8, 0.005)
    s.tone(0.3, 1, 0.16, glide(340, 880, 0.045), pluck(0.003, 0.03), [1, 0.3, 0.12])
    s.note(0.335, 0.5, 81, 0.06)
    return s.close(0.25, 0.14, 1.6)
  }),
  scene('interface', 'new-follower', 'New follower', 1.5, 'subscriber, subscribe, bell, channel, social media', (s) => {
    // a small bell swung twice; its pair of near modes beats about once a second
    const bell: Mode[] = [[1318, 0.8, 0.34], [1319.1, 0.5, 0.42], [2660, 0.45, 0.2], [3990, 0.35, 0.13], [6320, 0.2, 0.06]]
    s.strike(0.006, 0.8, bell, 0.0002)
    s.strike(0.17, 1, bell, 0.0002)
    s.note(0.34, 0.8, 76, 0.12)
    s.note(0.45, 0.9, 83, 0.2)
    return s.close(0.5, 0.15, 1.3, 0.25)
  }),
  scene('interface', 'share', 'Share', 0.8, 'forward, spread, link, social media, publish', (s) => {
    // one goes out to three
    s.note(0.006, 1, 69, 0.05)
    s.air(0.05, 0.4, 0.22, (t) => 1100 + 9000 * t, 1.6, (t) => Math.sin((Math.PI * t) / 0.22) ** 2)
    for (const [k, note] of [76, 81, 85].entries()) s.note(0.2 + k * 0.048, 0.8, note, 0.1)
    return s.close(0.35, 0.18, 1.4, 0.15)
  }),
  scene('interface', 'story-next', 'Next story', 0.34, 'forward, tap, slide, social media, skip', (s) => {
    flick(s, 1300, 4200)
    s.strike(0.125, 0.9, TILE, 0.0002, 1.25)
    s.note(0.125, 0.6, 81, 0.03)
    return s.close(0.2, 0.1, 1.6)
  }),
  scene('interface', 'story-back', 'Previous story', 0.34, 'back, return, slide, social media, again', (s) => {
    s.strike(0.005, 0.7, TILE, 0.0002, 1.1)
    flick(s, 3600, 900)
    s.strike(0.135, 0.9, TILE, 0.0003, 0.7)
    s.note(0.135, 0.7, 69, 0.03)
    return s.close(0.2, 0.1, 1.6)
  }),
]

// prettier-ignore
const titles: Sfx1Module[] = [
  scene('music', 'chapter-starts', 'Chapter begins', 2.8, 'title, intro, section, opening, documentary', (s) => {
    s.air(0.002, 0.16, 0.24, (t) => 900 + 5000 * t, 1, (t) => (0.15 + (0.85 * t) / 0.24) * hold(0.24, 0.02, 0.03)(t))
    for (const [at, note, gain] of [[0.22, 38, 0.8], [0.22, 50, 0.9], [0.34, 57, 0.8], [0.46, 62, 0.8], [0.58, 69, 0.9]] as const)
      key(s, at, gain, note, 1.1)
    return s.close(1.4, 0.28, 1.1, 0.7)
  }),
  scene('music', 'chapter-ends', 'Chapter ends', 2.8, 'title, outro, section, closing, documentary', (s) => {
    for (const [at, note, gain] of [[0.006, 69, 0.8], [0.26, 66, 0.75], [0.56, 62, 0.8], [0.95, 50, 1], [0.95, 38, 0.8]] as const)
      key(s, at, gain, note, 1)
    return s.close(1.4, 0.28, 1.1, 0.8)
  }),
  scene('transitions', 'name-bar-in', 'Name bar slides in', 0.72, 'lower third, caption, title, interview, news', (s) => {
    // a flat bar runs along a rail, slower and slower, and stops
    s.air(0.004, 0.6, 0.36, (t) => 3000 - 5200 * t, 2.2, hold(0.36, 0.03, 0.2))
    s.rub(0.004, 0.14, 0.36, (t) => 150 - 260 * t, 0.15, [[900, 2, 1], [2100, 2, 0.6]], hold(0.36, 0.03, 0.1))
    s.strike(0.345, 1, TILE, 0.0004, 0.8)
    s.note(0.345, 0.7, 67, 0.09)
    s.note(0.42, 0.5, 74, 0.09)
    return s.close(0.25, 0.12, 1.5)
  }),
  scene('transitions', 'name-bar-out', 'Name bar slides out', 0.62, 'lower third, caption, title, leave, news', (s) => {
    s.strike(0.005, 0.9, TILE, 0.0004, 1)
    s.note(0.005, 0.6, 67, 0.05)
    // it gathers speed and is gone
    const run = hold(0.44, 0.26, 0.09)
    s.air(0.08, 0.7, 0.44, (t) => 900 + 5200 * t, 2.2, run)
    s.rub(0.08, 0.14, 0.44, (t) => 60 + 260 * t, 0.15, [[900, 2, 1], [2100, 2, 0.6]], run)
    return s.close(0.2, 0.1, 1.4)
  }),
  scene('interface', 'quote-marks', 'Quote appears', 1.3, 'quotation, citation, text, testimonial, words', (s) => {
    // two felt taps open it, a breath, two lower ones close it
    for (const [at, note] of [[0.006, 74], [0.1, 76], [0.62, 69], [0.72, 67]] as const) {
      s.note(at, 0.9, note, 0.1, 0.004)
      s.puff(at, 0.35, 650, 1, 0.01)
    }
    s.air(0.16, 0.09, 0.46, 2300, 0.8, (t) => Math.sin((Math.PI * t) / 0.46) ** 2)
    return s.close(0.6, 0.22, 1.3, 0.2)
  }),
  scene('music', 'logo-assembles', 'Logo comes together', 2.7, 'brand, build, parts, intro, reveal', (s) => {
    // the parts fly in one by one, closer and closer, and lock
    const flight = 0.09
    const near = (t: number) => (t / flight) ** 1.5 * hold(flight, 0.01, 0.01)(t)
    let at = 0.1
    for (const [k, note] of [62, 69, 66, 74, 69, 78, 74, 81].entries()) {
      s.air(at - flight, 0.35, flight, (t) => 1100 + 180 * k + 9000 * t, 1.8, near)
      s.strike(at, 0.8, TILE, 0.0002, 0.8 + 0.07 * k)
      s.note(at, 0.45, note, 0.05)
      at += 0.21 * 0.84 ** k
    }
    s.strike(at + 0.05, 1.2, KNOCK, 0.0004, 0.7)
    s.strike(at + 0.05, 1, TILE, 0.0003, 0.6)
    for (const [k, note] of [50, 57, 62, 66, 74, 81].entries()) s.note(at + 0.05 + 0.006 * k, 0.8, note, 0.42)
    return s.close(1.1, 0.25, 1.3, 0.5)
  }),
  scene('transitions', 'before-after', 'Before and after', 1.35, 'compare, slider, wipe, change, makeover', (s) => {
    // the divider crosses the picture: the same chord, dull on one side and clear on the other
    const across = path([0.1, 0], [0.85, 1])
    const on = hold(1.25, 0.06, 0.4)
    for (const note of [57, 64, 69, 73]) {
      const f = midi(note)
      for (let k = 1; k <= 7; k++) {
        const opens = path([0.085 * k, k === 1 ? 0.6 : 0], [0.4 + 0.085 * k, 1])
        s.tone(0.01, 0.3 / k, 1.25, () => f * k, (t) => opens(across(t)) * on(t), [1])
      }
    }
    s.strike(0.09, 0.8, TILE, 0.0003, 0.8)
    s.air(0.1, 0.4, 0.76, (t) => 700 + 4600 * across(t + 0.1), 1.4, hold(0.76, 0.12, 0.08))
    s.strike(0.86, 1, TILE, 0.0002, 1.35)
    return s.close(0.4, 0.15, 1.2, 0.15)
  }),
  scene('interface', 'molecule', 'Molecule joins', 1.7, 'atoms, chemistry, science, bond, model', (s) => {
    // balls of a building set are pushed on their rods; with the last one the whole rings
    const ball = body(720, BAR, PLASTIC, 0.3)
    for (const [k, note] of [64, 80, 71, 76].entries()) {
      const at = 0.02 + k * 0.24
      s.rub(at - 0.015, 0.22, 0.06, () => 420, 0.3, [[1700, 3, 1], [3400, 3, 0.5]], hold(0.06, 0.02, 0.02))
      s.strike(at + 0.045, 1.5, ball, 0.0002, 1 + 0.12 * (k % 3))
      s.strike(at + 0.057, 0.7, ball, 0.0002, 1.6)
      s.note(at + 0.045, 0.45, note, 0.07, 0.0006)
      s.note(0.785, 0.45, note, 0.3, 0.0006)
    }
    return s.close(0.5, 0.15, 1.5, 0.3)
  }),
]

export const explainScreen: Sfx1Module[] = [...charts, ...maps, ...social, ...titles]
