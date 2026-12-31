// SPDX-License-Identifier: Apache-2.0
/**
 * Sounds for explainer films, slides and social clips (docs/spec/sound-effects.md): here what
 * hands do on paper and with things; explain-screen.ts has charts, maps, reactions and titles.
 */
import type { Sfx1Module } from '../sfx1/types'
import {
  BAR,
  CARD,
  CHINA,
  DISC,
  LUMP,
  PLASTIC,
  STEEL,
  WOOD,
  body,
  midi,
  path,
  scene,
  span,
  type Scene,
} from './explain-kit'
import { explainScreen } from './explain-screen'
import { bounces, cycle, hold, struck, sweep, type Mode } from './people-sport-kit'

const TABLE = body(165, LUMP, WOOD, 0.9)
const COIN = body(3900, DISC, STEEL, 0.4)
const constant = (v: number) => () => v

/** a tip drawn over paper that lies on a table: fibres under the tip, and the table's answer */
function line(s: Scene, at: number, gain: number, long: number, f: number, rate: number) {
  const speed = hold(long, long * 0.25, long * 0.35)
  const fibres = (t: number) => rate * (0.3 + speed(t))
  const peaks = [
    [f, 1.1, 1],
    [f * 2.1, 1.4, 0.5],
    [390, 2, 0.35],
  ] as const
  s.rub(at, gain, long, fibres, 1, peaks, speed)
}

/** a felt tip: a broad wet drag, and a squeak where the felt sticks and slips */
function felt(s: Scene, at: number, gain: number, long: number, f: number, squeak: number) {
  const speed = hold(long, 0.03, long * 0.3)
  s.puff(at, gain * 0.8, 480, 1.2, 0.008)
  s.air(at, gain, long, (t) => f * (1 + (0.5 * t) / long), 0.9, speed)
  const pitch = path([0, squeak], [long * 0.5, squeak * 1.18], [long, squeak * 1.05])
  const peaks = [
    [squeak * 1.1, 3, 1],
    [squeak * 3.2, 4, 0.6],
  ] as const
  s.rub(at, gain * 0.4, long, pitch, 0.05, peaks, (t) => speed(t) ** 2)
}

/** a hand laid flat on something */
function pat(s: Scene, at: number, gain: number, f = 520) {
  s.puff(at, gain, f, 0.8, 0.014)
  s.puff(at, gain * 0.35, 2300, 0.8, 0.005)
  s.thud(at, gain * 0.7, 190, 120, 0.022)
}

/** adhesive tape leaving its roll: it lets go in jumps, a few hundred a second */
function tape(s: Scene, at: number, gain: number, long: number, rate: number) {
  const jumps = (t: number) => rate * (0.7 + 0.5 * (t / long))
  const peaks = [
    [1150, 2, 0.7],
    [2700, 2, 1],
    [5200, 1.5, 0.8],
  ] as const
  s.rub(at, gain, long, jumps, 0.4, peaks, hold(long, 0.04, 0.03))
}

// one line per layer of a sound; the formatter would give every number pair its own
// prettier-ignore
const paper: Sfx1Module[] = [
  scene('objects', 'arrow-drawn', 'Arrow drawn', 0.98, 'marker, pen, point, direction, draw', (s) => {
    felt(s, 0.005, 1, 0.42, 1500, 700)
    felt(s, 0.54, 0.9, 0.14, 2000, 860)
    felt(s, 0.75, 1, 0.16, 1800, 800)
    return s.close(0.25, 0.1, 1.2)
  }),
  scene('objects', 'circle-drawn', 'Circle drawn in pencil', 1.15, 'pencil, round, mark, sketch, highlight', (s) => {
    // twice round: the hand is fastest on the way down, and the tone turns with the direction
    const turn = (t: number) => Math.sin((2 * Math.PI * t) / 0.5)
    const speed = (t: number) => hold(1.05, 0.06, 0.2)(t) * (0.62 + 0.38 * turn(t))
    s.puff(0.004, 0.6, 700, 1.5, 0.006)
    s.rub(0.005, 0.7, 1.05, (t) => 250 + 900 * speed(t), 1, [[2000, 1.2, 1], [390, 2, 0.4]], speed)
    s.air(0.005, 0.7, 1.05, (t) => 3100 * (1 + 0.35 * turn(t)), 1.6, speed)
    return s.close(0.25, 0.1, 1.2)
  }),
  scene('objects', 'highlighter', 'Highlighter pen', 1.15, 'marker, text, important, felt tip, study', (s) => {
    // the cap comes off with a small pop, then one broad slow stroke
    s.strike(0.01, 0.9, body(820, BAR, PLASTIC))
    s.tone(0.012, 0.8, 0.09, (t) => 640 + 900 * t, (t) => Math.exp(-t / 0.013) * Math.min(1, t / 0.001))
    felt(s, 0.34, 0.8, 0.66, 820, 470)
    s.air(0.34, 0.35, 0.66, 3000, 0.8, hold(0.66, 0.05, 0.25))
    return s.close(0.25, 0.1, 1.3)
  }),
  scene('objects', 'chalk-underline', 'Underlined in chalk', 1.25, 'blackboard, line, school, teacher, emphasis', (s) => {
    const board = body(290, LUMP, WOOD, 0.4)
    for (const [at, long, squeal] of [[0.006, 0.56, 1950], [0.74, 0.38, 2250]] as const) {
      s.strike(at, 0.9, board)
      s.puff(at, 0.5, 3300, 1, 0.003)
      const press = hold(long, 0.03, 0.1)
      s.rub(at, 0.55, long, constant(1500), 1, [[2900, 1, 1], [5600, 1.2, 0.7], [620, 2, 0.35]], press)
      // near the end of the stroke the stick catches and sings
      const catches = span(long * 0.35, long * 0.85, 0.09)
      s.rub(at, 0.3, long, (t) => squeal * (1 + (0.12 * t) / long), 0.03, [[squeal * 1.06, 9, 1], [squeal * 2.1, 6, 0.3]], catches)
    }
    return s.close(0.6, 0.18, 1.3)
  }),
  scene('objects', 'tick-mark', 'Tick on a list', 0.42, 'check, done, pen, yes, task', (s) => {
    s.strike(0.004, 0.55, TABLE)
    line(s, 0.004, 0.7, 0.07, 1500, 1500)
    s.strike(0.085, 0.3, TABLE, 0.0004, 1.25)
    line(s, 0.082, 1, 0.24, 2700, 2600)
    s.air(0.082, 0.45, 0.24, (t) => 2300 + 9000 * t, 1.5, hold(0.24, 0.03, 0.12))
    return s.close(0.2, 0.1, 1.5)
  }),
  scene('objects', 'cross-mark', 'Cross on a list', 0.66, 'wrong, no, pen, reject, delete', (s) => {
    // two hard strokes downwards, each stopped dead
    for (const [at, f] of [[0.004, 2300], [0.31, 1950]] as const) {
      s.strike(at, 0.8, TABLE)
      line(s, at, 1, 0.17, f, 1900)
      s.air(at, 0.5, 0.17, (t) => f * (1.4 - 3.5 * t), 1.3, hold(0.17, 0.02, 0.03))
      s.strike(at + 0.165, 0.6, TABLE, 0.0003, 0.9)
    }
    return s.close(0.2, 0.1, 1.5)
  }),
  scene('objects', 'blueprint', 'Lines along a ruler', 2.1, 'blueprint, plan, technical drawing, architect, design', (s) => {
    const ruler = body(540, BAR, WOOD, 0.6)
    let at = 0.006
    for (const [long, f] of [[0.46, 4300], [0.3, 4700], [0.52, 4100]] as const) {
      // the ruler is laid down flat, one end first
      s.strike(at, 0.8, ruler)
      s.strike(at + 0.032, 0.5, ruler, 0.0003, 1.12)
      const run = hold(long, 0.02, 0.02)
      s.air(at + 0.13, 0.5, long, f, 2.2, run)
      s.rub(at + 0.13, 0.35, long, constant(700), 1, [[f * 0.6, 1.5, 1], [430, 2, 0.4]], run)
      s.strike(at + 0.13 + long, 0.3, TABLE, 0.0002, 1.6)
      at += long + 0.22
    }
    return s.close(0.3, 0.12, 1.4)
  }),
  scene('objects', 'rubber-stamp', 'Rubber stamp', 0.95, 'approved, office, document, official, seal', (s) => {
    const handle = body(330, LUMP, WOOD, 0.8)
    // on the ink pad, softly, and off it again
    s.thud(0.006, 0.4, 210, 150, 0.018)
    s.puff(0.006, 0.45, 620, 1, 0.012)
    s.rub(0.09, 0.14, 0.07, constant(420), 1, [[1500, 1.2, 1]], hold(0.07, 0.02, 0.03))
    // on the paper with the arm's weight
    s.thud(0.42, 0.8, 170, 82, 0.05)
    s.strike(0.42, 1.5, handle)
    s.strike(0.424, 1.2, TABLE)
    s.puff(0.42, 0.9, 700, 0.7, 0.007)
    s.rub(0.6, 0.16, 0.05, constant(500), 1, [[1900, 1.2, 1]], hold(0.05, 0.02, 0.02))
    return s.close(0.35, 0.2, 2)
  }),
  scene('objects', 'sticker', 'Sticker stuck on', 1.15, 'peel, label, badge, stick, decorate', (s) => {
    // peeled from its sheet, faster and faster, then pressed down and smoothed
    const peel = path([0, 0.3], [0.44, 1])
    const force = (t: number) => peel(t) * hold(0.48, 0.05, 0.02)(t)
    s.rub(0.005, 0.6, 0.48, (t) => 130 + 620 * peel(t) ** 2, 1, [[2300, 1.3, 1], [5200, 1.2, 0.8]], force)
    s.puff(0.485, 0.7, 2600, 0.8, 0.005)
    pat(s, 0.72, 1.2)
    s.air(0.8, 0.22, 0.26, (t) => 1500 + 2600 * t, 1, hold(0.26, 0.06, 0.14))
    return s.close(0.25, 0.12, 1.5)
  }),
  scene('objects', 'photo-pile', 'Photo on a pile', 0.62, 'picture, print, album, memories, collage', (s) => {
    // the sheet rides on its own air, slaps down and slides a little further
    s.air(0.004, 0.25, 0.13, (t) => 700 + 5000 * t, 0.9, (t) => (t / 0.13) ** 2)
    s.puff(0.13, 1.2, 1500, 0.5, 0.008)
    s.strike(0.13, 0.9, body(260, DISC, CARD, 0.3))
    s.strike(0.152, 0.45, body(330, DISC, CARD, 0.3))
    const slides = (t: number) => Math.exp(-t / 0.07) * hold(0.26, 0.02, 0.1)(t)
    s.air(0.15, 0.3, 0.26, (t) => 3600 - 5000 * t, 1, slides)
    return s.close(0.25, 0.12, 2.8)
  }),
  scene('objects', 'puzzle-piece', 'Puzzle piece', 0.62, 'jigsaw, fit, snap, solution, together', (s) => {
    const board = body(410, DISC, CARD, 0.25)
    s.rub(0.004, 0.16, 0.2, constant(800), 1, [[1100, 1.2, 1], [2600, 1.5, 0.4]], hold(0.2, 0.04, 0.06))
    // one side goes in, then the other; the table takes the thumb's push
    s.strike(0.27, 0.8, board, 0.0002, 1.25)
    s.strike(0.305, 1.3, board, 0.0002)
    s.puff(0.305, 0.8, 2600, 1, 0.003)
    s.thud(0.307, 0.8, 200, 130, 0.025)
    return s.close(0.25, 0.15, 2.6)
  }),
]

// prettier-ignore
const things: Sfx1Module[] = [
  scene('machines', 'gears-loop', 'Gears turning', 6, 'cogs, machine, mechanism, clockwork, process', (s) => {
    // 15 teeth on the small wheel and 45 on the large one, neither quite round
    const teeth = 45
    const small = body(1150, DISC, [45, 0.004], 0.6)
    const large = body(430, DISC, [30, 0.004], 0.6)
    return cycle(s.sr, s.rng, s.seconds, { f: 420, q: 0.8, gain: 0.06 }, 0.5, 0.15, (put) => {
      for (let k = 0; k < teeth; k++) {
        // the loop's join lies between two teeth
        const at = 0.055 + (k * s.seconds) / teeth
        const turn = (2 * Math.PI * k) / teeth
        const force = 0.75 + 0.2 * Math.sin(3 * turn) + 0.1 * Math.cos(turn)
        const pitch = s.pick(0.985, 1.015)
        put(struck(s.sr, large, 0.0005, pitch), at, 0.8 * force)
        put(struck(s.sr, small, 0.0003, pitch), at + 0.016, 0.45 * force * s.pick(0.8, 1.1))
        // the flanks slide over each other until the next tooth takes the load
        put(sweep(s.sr, s.rng, 0.09, 1700, 1.2, hold(0.09, 0.03, 0.05)), at + 0.03, 0.14 * force)
      }
    })
  }),
  scene('objects', 'magnets', 'Magnets snap together', 0.75, 'attract, click, connect, metal, join', (s) => {
    // two hard magnets tossed close: they chatter faster and faster until they hold
    const steel = body(2700, LUMP, [70, 0.0022], 0.2)
    let at = 0.006
    for (let gap = 0.052; gap > 0.0022; gap *= 0.89) {
      s.strike(at, s.pick(0.5, 0.7), steel, 0.0001, s.pick(0.97, 1.03))
      at += gap
    }
    s.strike(at, 1.3, steel, 0.0001)
    s.strike(at, 0.8, body(900, LUMP, [80, 0.004]))
    return s.close(0.3, 0.15, 1.8)
  }),
  scene('objects', 'scales-tip', 'Scales tipping', 2.1, 'balance, weigh, compare, justice, decision', (s) => {
    const dish = body(760, DISC, [7, 0.0012], 0.7)
    // the weight is set on its dish; the beam groans over and strikes its stop, and rocks
    s.strike(0.006, 1, dish)
    s.strike(0.006, 0.7, body(1900, LUMP, [60, 0.004]))
    s.strike(0.075, 0.4, dish, 0.0003, 1.004)
    s.rub(0.2, 0.16, 0.5, path([0, 95], [0.3, 170], [0.5, 120]), 0.12, [[760, 5, 1], [1500, 6, 0.7]], hold(0.5, 0.15, 0.1))
    for (const [at, force] of [[0.72, 1], [1.08, 0.5], [1.34, 0.26], [1.53, 0.13]] as const) {
      s.strike(at, 0.9 * force, body(390, BAR, [16, 0.003], 0.5))
      s.strike(at + 0.008, 0.45 * force, dish, 0.0004, 1.19)
      // the chains of the dishes
      for (let k = 0; k < 6; k++) s.strike(at + s.pick(0.01, 0.13), force * s.pick(0.06, 0.2), COIN, 0.0001, s.pick(0.8, 1.25))
    }
    return s.close(0.5, 0.15, 1.3, 0.3)
  }),
  scene('objects', 'clock-race', 'Clock hands racing', 2.6, 'time flies, fast, hours, clockwork, wait', (s) => {
    const tick = body(2300, LUMP, [140, 0.006], 0.3)
    const box = body(520, LUMP, [90, 0.01], 0.5)
    // from three ticks a second to forty, then the hands stop on the hour
    let at = 0.01
    for (let k = 0; at < 1.78; k++) {
      const gain = 0.95 - 0.1 * (at / 1.78)
      s.strike(at, gain, tick, 0.0001, k % 2 ? 1 : 1.13)
      s.strike(at, gain * 0.6, box, 0.0004, k % 2 ? 1 : 1.1)
      at += 1 / (3.2 * 12.5 ** (at / 1.7))
    }
    s.strike(1.84, 1.1, box)
    s.strike(1.84, 0.9, tick)
    s.strike(1.86, 0.4, [[1568, 1, 0.33], [1569.2, 0.4, 0.4], [4260, 0.3, 0.12], [8100, 0.12, 0.05]])
    return s.close(0.4, 0.12, 1.5, 0.3)
  }),
  scene('objects', 'dominoes', 'Row of dominoes', 1.9, 'chain reaction, fall, topple, cause, effect', (s) => {
    const tile = body(1450, LUMP, [90, 0.012], 0.3)
    let at = 0.006
    // the wave gains speed over the first tiles and then keeps it
    for (let k = 0; at < 1.5; k++) {
      const pitch = s.pick(0.88, 1.12)
      const gain = s.pick(0.6, 0.9)
      s.strike(at, gain, tile, 0.0002, pitch)
      s.strike(at + 0.021, gain * 0.5, TABLE, 0.0005, 1.3 * pitch)
      at += 0.047 + 0.075 * Math.exp(-k / 3)
    }
    s.strike(at + 0.05, 1.1, tile, 0.0002, 0.8)
    s.strike(at + 0.05, 1, TABLE)
    s.strike(at + 0.13, 0.35, tile, 0.0002, 0.84)
    return s.close(0.35, 0.15, 1.8)
  }),
  scene('objects', 'coin-stack', 'Coins stacked', 1.75, 'money, savings, grow, count, profit', (s) => {
    for (let k = 0; k < 8; k++) {
      // the pile under it holds each coin: it chatters twice and is still
      const at = 0.006 + k * 0.2 + s.pick(-0.012, 0.012) * Math.sign(k)
      const pitch = s.pick(0.98, 1.02) * (1 + 0.012 * k)
      const free = k === 7 ? 0.8 : 0.3
      const held = COIN.map(([f, a, tau]): Mode => [f, a, tau * free])
      for (const [late, force] of bounces(s.rng, 0.026, 0.55, 4))
        s.strike(at + late, 0.8 * force, held, 0.0001, pitch)
      s.strike(at, 0.35, TABLE, 0.0006, 1.8 - 0.06 * k)
    }
    return s.close(0.3, 0.12, 1.6, 0.15)
  }),
  scene('objects', 'piggy-bank', 'Coin in a piggy bank', 0.9, 'money, save, savings, budget, ceramic', (s) => {
    const pot = body(640, [1, 1.9, 2.7, 3.6, 4.9], CHINA, 0.7)
    // the coin grates through the slot, then drops on the others inside the hollow pot
    s.strike(0.006, 0.3, COIN, 0.0001, 0.92)
    s.strike(0.006, 0.25, pot, 0.0003, 1.5)
    s.rub(0.02, 0.14, 0.11, constant(330), 0.6, [[3600, 3, 1], [1250, 3, 0.7]], hold(0.11, 0.02, 0.03))
    for (const [late, force] of bounces(s.rng, 0.12, 0.6, 6)) {
      s.strike(0.3 + late, 1.1 * force, pot, 0.0003, s.pick(0.97, 1.03))
      s.strike(0.3 + late, 0.7 * force, COIN, 0.0001, s.pick(0.95, 1.08))
      s.strike(0.309 + late, 0.35 * force, COIN, 0.0001, s.pick(1.1, 1.3))
    }
    s.air(0.3, 0.08, 0.5, 410, 7, (t) => Math.exp(-t / 0.1) * hold(0.5, 0.004, 0.2)(t))
    return s.close(0.18, 0.25, 1.6, 0.2)
  }),
  scene('objects', 'price-gun', 'Price label gun', 0.6, 'shop, sale, tag, discount, store', (s) => {
    const shell = body(560, LUMP, PLASTIC, 0.4)
    s.strike(0.006, 0.7, shell, 0.0002, 1.2)
    for (let k = 0; k < 4; k++) s.strike(0.045 + k * 0.024, 0.4, shell, 0.0001, 2.3 + 0.06 * k)
    // the printing head comes down, the spring throws the trigger back
    s.strike(0.17, 1.3, shell, 0.0002, 0.85)
    s.puff(0.17, 0.7, 2400, 0.8, 0.005)
    s.thud(0.17, 0.6, 180, 130, 0.02)
    s.strike(0.31, 0.9, shell, 0.0002, 1.45)
    s.strike(0.312, 0.25, body(1250, BAR, [30, 0.003]))
    return s.close(0.25, 0.15, 1.9)
  }),
  scene('objects', 'cart-filled', 'Into the shopping cart', 0.9, 'trolley, basket, buy, shop, order', (s) => {
    // a box lands on a floor of wires, which shake against each other
    const wires = [610, 870, 1190, 1630, 2140, 2890, 3750].map((f): Mode => [f, 0.4, 60 / f])
    for (const [late, force] of bounces(s.rng, 0.15, 0.5, 4)) {
      s.thud(late + 0.004, 0.9 * force, 180, 105, 0.03)
      s.strike(late + 0.004, 0.7 * force, body(230, DISC, CARD, 0.4))
      s.strike(late + 0.004, 0.8 * force, wires, 0.0003, s.pick(0.97, 1.03))
      for (let k = 0; k < 7; k++) {
        const shake = s.pick(0, 1)
        s.strike(late + 0.02 + 0.22 * shake, 0.45 * force * (1 - 0.7 * shake), wires, 0.0002, s.pick(0.9, 1.6))
      }
    }
    return s.close(0.4, 0.15, 1.6, 0.25)
  }),
  scene('objects', 'parcel-sealed', 'Parcel sealed', 2.0, 'package, box, delivery, shipping, tape', (s) => {
    const flap = body(150, DISC, CARD, 0.5)
    for (const [at, pitch] of [[0.05, 1], [0.34, 1.12]] as const) {
      s.air(at - 0.045, 0.2, 0.06, 600, 0.7, hold(0.06, 0.04, 0.01))
      s.strike(at, 1.8, flap, 0.0006, pitch)
      s.puff(at, 1, 950, 0.7, 0.012)
    }
    tape(s, 0.66, 0.65, 0.52, 310)
    s.puff(1.19, 0.9, 3800, 0.8, 0.007)
    for (const at of [1.45, 1.66]) {
      pat(s, at, 1.3, 430)
      s.strike(at, 1.2, flap, 0.0008, 0.9)
    }
    return s.close(0.4, 0.15, 1.5)
  }),
  scene('nature', 'seed-sprouts', 'Seed sprouting', 2.3, 'plant, grow, leaf, garden, idea', (s) => {
    // crumbs of earth are lifted, the stem stretches, two leaves spring open
    for (let k = 0; k < 46; k++) {
      const at = 0.01 + 1.2 * s.pick(0, 1) ** 1.3
      s.puff(at, s.pick(0.3, 1), s.pick(450, 1900), 2, s.pick(0.002, 0.007))
    }
    const stretch = (t: number) => hold(1.1, 0.5, 0.08)(t) * (0.7 + 0.3 * Math.sin(31 * t))
    s.rub(0.35, 0.22, 1.1, path([0, 75], [1.1, 330]), 0.1, [[620, 4, 1], [1350, 5, 0.6]], stretch)
    for (const [at, pitch] of [[1.47, 76], [1.72, 83]] as const) {
      s.puff(at, 0.7, 2300, 0.7, 0.012)
      s.puff(at + 0.022, 0.45, 1500, 0.8, 0.008)
      s.note(at, 0.6, pitch, 0.12)
    }
    s.tone(1.72, 0.12, 0.5, constant(midi(71)), (t) => Math.min(1, t / 0.02) * Math.exp(-t / 0.13))
    return s.close(0.5, 0.18, 1.3, 0.2)
  }),
]

export const explain: Sfx1Module[] = [...explainScreen, ...paper, ...things]
