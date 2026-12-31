// SPDX-License-Identifier: Apache-2.0
/** The office and the shop counter: paper tools, furniture, machines, the till. */
import type { Sfx1Module } from '../sfx1/types'
import { line, type Curve, type Mode } from './kit'
import { arc, board, device, plastic, steel, type Desk } from './devices-kit'
import { unit } from './machines-kit'

/** a coin on others: high, close pairs, damped by its neighbours */
const COIN: Mode[] = [
  [4150, 0.8, 0.03],
  [4210, 0.5, 0.034],
  [6900, 0.6, 0.02],
  [9600, 0.35, 0.012],
]

function coin(d: Desk, at: number, gain: number) {
  d.ring(at, gain, COIN, d.rand(0.78, 1.25))
  d.snap(at, 0.4 * gain, 6200, 1, 0.0012)
}

/** the panels of a steel cabinet */
const CABINET: Mode[] = [
  [92, 1.2, 0.12],
  [147, 1, 0.14],
  [231, 0.9, 0.12],
  [388, 0.8, 0.09],
  [615, 0.6, 0.07],
  [1040, 0.45, 0.05],
  [1720, 0.3, 0.035],
  [2900, 0.2, 0.02],
]

/** the small sounder of a card terminal: no bass */
const beep = (d: Desk, at: number, seconds: number, f: number, gain: number) =>
  d.add(d.part(seconds).tone(f, [1, 0.05, 0.3, 0.02, 0.12], arc(seconds, 0.004, 0.008)), at, gain)

// one line per layer of a sound; the formatter would give every number triple its own
// prettier-ignore
export const office: Sfx1Module[] = [
  device('guillotine', 'objects', 'Paper guillotine', 'guillotn', 1.2, 'paper, cut, blade, office, trim', (d) => {
    d.knock(0.01, 0.4, steel(560, 0.02), 1900, 0.6)
    // the blade shears along the edge: steel on steel, and the sheets parting one by one
    const cut = arc(0.42, 0.07, 0.02)
    d.sweep(0.12, 0.42, 0.42, line([0, 2300], [0.42, 5200]), 1.6, cut)
    d.slip(0.12, 0.42, 0.34, line([0, 330], [0.42, 620]), 0.5, [[3100, 9, 1], [4850, 11, 0.8], [7300, 9, 0.4]], cut)
    d.tear(0.13, 0.4, 0.75, () => 330, line([0, 1500], [0.4, 2600]))
    d.knock(0.545, 1.5, steel(390, 0.03), 1500, 0.8, 0.006)
    d.ring(0.545, 1.5, board(118, 0.045))
    d.ring(0.545, 0.12, [[3100, 1, 0.16], [4850, 0.7, 0.12]])
    // the cut strip falls
    d.rub(0.72, 0.16, 0.12, [[3400, 0.8, 1]], arc(0.16, 0.06, 0.06))
    d.knock(0.86, 0.22, board(420, 0.01), 3000, 1.4, 0.006)
    return d.done(2.4, 0.22, 0.35, 0.35)
  }),
  device('envelope-open', 'objects', 'Envelope opened', 'envopen', 1.8, 'letter, paper, tear, post, mail', (d) => {
    // a finger along the fold, in three pulls, then the letter drawn out
    for (const [at, long] of [[0.02, 0.24], [0.33, 0.27], [0.68, 0.24]] as const) {
      d.tear(at, long, 1.1, (t) => 60 + 520 * Math.sin((Math.PI * t) / long), line([0, 1500], [long, 3000]))
      d.rub(at, long, 0.16, [[1400, 1, 0.7], [3800, 0.8, 1]], arc(long, 0.06, 0.04))
    }
    d.rub(1.12, 0.42, 0.2, [[1900, 0.9, 0.6], [5200, 0.8, 1]], arc(0.42, 0.1, 0.12))
    d.tear(1.12, 0.45, 0.4, () => 60, () => 3400)
    d.knock(1.58, 0.35, board(480, 0.01), 2600, 1.5, 0.007)
    return d.done(1.9, 0.12, 0.2, 0.15)
  }),
  device('envelope-seal', 'objects', 'Envelope sealed', 'envseal', 1.7, 'letter, paper, close, post, mail', (d) => {
    // the flap is folded over with a crackle, pressed down, and stroked flat both ways
    d.tear(0.01, 0.2, 0.6, () => 90, () => 2600)
    d.knock(0.24, 0.8, board(230, 0.02), 1700, 1.1, 0.008)
    for (const [at, long, from, to] of [[0.42, 0.42, 1100, 2300], [0.95, 0.46, 2400, 1200]] as const) {
      d.sweep(at, long, 0.5, line([0, from], [long, to]), 1.3, arc(long, 0.06, 0.08))
      d.rub(at, long, 0.12, [[5000, 0.8, 1]], arc(long, 0.08, 0.08))
      d.slip(at, long, 0.16, () => 95, 0.5, [[260, 3, 1], [900, 3, 0.6]], arc(long, 0.05, 0.08))
    }
    d.knock(1.47, 0.6, board(210, 0.022), 1500, 0.8, 0.006)
    return d.done(1.7, 0.12, 0.2, 0.15)
  }),
  device('marker-squeak', 'objects', 'Squeaky marker', 'marker', 2.3, 'pen, whiteboard, write, felt tip, draw', (d) => {
    // the felt sticks and slips on the smooth board, which sings with it; not in every stroke
    for (const [at, long, from, to, sing] of [
      [0.02, 0.3, 1500, 2150, 1], [0.42, 0.2, 2300, 1900, 0.35], [0.7, 0.42, 1750, 2650, 1.1],
      [1.22, 0.16, 2050, 2300, 0.2], [1.46, 0.24, 2600, 2000, 0.9], [1.78, 0.38, 1650, 2450, 1],
    ] as const) {
      const stroke = arc(long, 0.05, 0.05)
      const shake = 2 * Math.PI * d.rand(17, 26)
      d.rub(at, long, 0.17, [[1300, 0.8, 1], [3400, 0.9, 0.7]], arc(long, 0.03, 0.04))
      d.knock(at, 0.4, board(240, 0.016), 1500, 0.6, 0.003)
      const f: Curve = (t) => from + (to - from) * (t / long) ** 0.7 + 35 * Math.sin(shake * t)
      const amp: Curve = (t) => stroke(t) * (0.7 + 0.3 * Math.sin(1.7 * shake * t))
      d.add(d.part(long).tone(f, [1, 0.45, 0.25, 0.12], amp), at, 0.42 * sing)
    }
    return d.done(1.6, 0.2, 0.35, 0.15)
  }),
  device('whiteboard-wipe', 'objects', 'Whiteboard wiped', 'wbwipe', 2.2, 'eraser, clean, board, class, meeting', (d) => {
    d.knock(0.01, 0.9, board(165, 0.035), 900, 0.6, 0.006)
    // the felt block goes to and fro; the panel behind it booms along
    const long = 0.255
    const push: Curve = (t) => Math.sin((Math.PI * Math.min(t, long)) / long) ** 0.8
    for (let k = 0; k < 7; k++) {
      const at = 0.04 + k * 0.285
      d.sweep(at, long, k % 2 ? 0.55 : 0.68, (t) => (k % 2 ? 1150 : 900) + 900 * push(t), 1, push)
      d.rub(at, long, 0.5, [[165, 4, 1], [290, 5, 0.8], [455, 5, 0.5]], push)
      d.knock(at + long + 0.005, 0.3, board(190, 0.02), 1100, 0.5, 0.004)
    }
    return d.done(1.6, 0.18, 0.35, 0.15)
  }),
  device('sticky-note', 'objects', 'Sticky note peeled off', 'stickynt', 0.65, 'paper, note, peel, office, memo', (d) => {
    // the strip of glue lets go faster and faster, then the sheet springs free and flutters
    d.tear(0.01, 0.34, 0.85, line([0, 90], [0.34, 620]), line([0, 1900], [0.34, 3600]))
    d.rub(0.01, 0.34, 0.12, [[2600, 0.9, 1]], line([0, 0.2], [0.3, 1], [0.34, 0]))
    d.knock(0.352, 0.9, board(640, 0.008), 2600, 1.4, 0.005)
    for (let k = 0; k < 5; k++) d.snap(0.385 + k * 0.03, 0.55 * 0.7 ** k, 1700 + 150 * k, 1.2, 0.006, 0.003)
    return d.done(2.4, 0.12, 0.2, 0.15)
  }),
  device('ring-binder', 'objects', 'Ring binder', 'ringbind', 1.4, 'folder, file, snap, open, office', (d) => {
    // the sprung steel bar snaps the rings apart, and together again
    const rings = (at: number, gain: number, pitch: number) => {
      d.knock(at, gain, steel(1080 * pitch, 0.035), 3300, 0.9, 0.003)
      d.knock(at + 0.004, 0.6 * gain, steel(1490 * pitch, 0.03), 4200, 0.7)
      d.ring(at, 0.9 * gain, board(205, 0.028))
    }
    d.slip(0.01, 0.1, 0.14, () => 120, 0.4, [[900, 4, 1], [2300, 4, 0.7]], arc(0.1, 0.04, 0.01))
    rings(0.115, 1, 1)
    d.rub(0.42, 0.3, 0.12, [[2100, 0.9, 0.7], [5000, 0.8, 1]], arc(0.3, 0.1, 0.1))
    d.knock(0.72, 0.25, board(400, 0.012), 2500, 1.2, 0.005)
    rings(1.02, 1.25, 0.94)
    return d.done(4, 0.2, 0.3, 0.3)
  }),
  device('clipboard', 'objects', 'Clipboard', 'clipbrd', 1.2, 'paper, clip, snap, checklist, office', (d) => {
    // the spring is pressed open, the sheets go under, the clamp falls on them
    d.slip(0.01, 0.2, 0.26, line([0, 90], [0.2, 170]), 0.35, [[1400, 7, 1], [2650, 8, 0.8], [4100, 6, 0.4]], arc(0.2, 0.05, 0.05))
    d.rub(0.3, 0.22, 0.16, [[3300, 0.8, 1]], arc(0.22, 0.06, 0.05))
    d.knock(0.52, 0.3, board(520, 0.01), 2500, 1, 0.004)
    d.knock(0.69, 1.3, steel(820, 0.026), 2600, 0.8, 0.004)
    d.ring(0.69, 1.6, board(262, 0.03))
    d.ring(0.69, 0.18, [[1400, 1, 0.09], [2650, 0.8, 0.07]])
    d.knock(0.728, 0.35, steel(900, 0.018), 2600, 0.6)
    return d.done(3, 0.2, 0.3, 0.25)
  }),
  device('filing-cabinet', 'objects', 'Filing cabinet closed', 'filing', 1.8, 'drawer, metal, office, files, shut', (d) => {
    // a full drawer on ball bearings, faster to the end; then the whole steel case speaks
    const roll = line([0, 0], [0.15, 0.45], [1, 1], [1.06, 0])
    d.slip(0.02, 1.06, 0.5, line([0, 38], [1.06, 130]), 0.6, [[185, 5, 1], [340, 6, 0.8], [760, 6, 0.6], [1650, 4, 0.4]], roll)
    d.rub(0.02, 1.06, 0.12, [[2200, 0.7, 1]], roll)
    d.scatter(0.1, 1.05, (t) => 9 + 12 * t, (t) => d.knock(t, d.rand(0.1, 0.3), steel(d.rand(600, 900), 0.02), 2600, 0.5))
    d.knock(1.085, 1.5, CABINET, 1700, 0.9, 0.006)
    d.knock(1.115, 0.6, steel(1150, 0.02), 3200, 0.8)
    d.knock(1.16, 0.35, CABINET, 1900, 0.6)
    return d.done(3, 0.3, 0.55, 0.5)
  }),
  device('swivel-chair', 'objects', 'Office chair', 'swivel', 2.5, 'chair, squeak, turn, castors, sit', (d) => {
    // the weight goes down with a creak, the seat turns and squeaks, the castors roll away
    d.knock(0.01, 0.6, board(110, 0.05), 500, 0.6, 0.012)
    d.slip(0.04, 0.3, 0.42, line([0, 60], [0.3, 105]), 0.3, [[480, 8, 1], [1150, 9, 0.8], [2300, 7, 0.4]], arc(0.3, 0.05, 0.1))
    for (const [at, long, from, to, gain] of [[0.55, 0.32, 540, 760, 0.4], [0.98, 0.4, 790, 560, 0.32]] as const)
      d.slip(at, long, gain, line([0, from], [long * 0.6, to], [long, to * 0.94]), 0.05, [[1300, 5, 1], [2350, 7, 1], [3900, 6, 0.4]], arc(long, 0.09, 0.14))
    d.slip(1.42, 0.95, 0.5, line([0, 35], [0.3, 75], [0.95, 25]), 0.6, [[130, 3, 1], [310, 4, 0.8], [880, 4, 0.5]], line([0, 0], [0.2, 1], [0.6, 0.8], [0.95, 0]))
    d.scatter(1.5, 2.25, () => 16, (t) => d.knock(t, d.rand(0.15, 0.4), plastic(d.rand(500, 800), 0.014), 1900, 0.6))
    return d.done(2, 0.2, 0.35, 0.15)
  }),
  device('shredder', 'machines', 'Paper shredder', 'shredder', 3.3, 'paper, destroy, office, cut, secret', (d) => {
    const turn = line([0, 20], [0.18, 98], [0.55, 100], [0.65, 80], [2.2, 78], [2.32, 99], [2.65, 98], [3.1, 25])
    d.knock(0.01, 0.7, plastic(700, 0.014), 2300, 0.7)
    d.run(0.02, 3.1, 0.4, turn, [6, 0.45, 0.3], arc(3.1, 0.08, 0.45))
    // the cutters take the sheet: teeth through paper, a growl of torn strips
    d.slip(0.62, 1.62, 0.62, () => 172, 0.5, [[190, 2.5, 1], [420, 2, 1], [1250, 1.5, 1], [2900, 1.2, 0.6]], arc(1.62, 0.05, 0.08))
    d.tear(0.62, 1.6, 0.75, () => 420, () => 3000)
    return d.done(1.9, 0.18, 0.3, 0.15)
  }),
  device('receipt-printer', 'machines', 'Receipt printed', 'receipt', 1.9, 'shop, till, paper, bill, checkout', (d) => {
    // the paper is stepped on under the print head, faster for the blank end, then cut
    const lines = [0.09, 0.09, 0.05, 0.09, 0.09, 0.12, 0.05, 0.09, 0.09, 0.16]
    let at = 0.01
    lines.forEach((long, k) => {
      const hz = k === lines.length - 1 ? 880 : 610
      d.slip(at, long, 0.55, () => hz, 0.03, [[hz, 7, 1], [hz * 2, 6, 0.7], [2900, 2.5, 0.8], [5200, 2, 0.4]], arc(long, 0.005, 0.008))
      d.rub(at, long, 0.17, [[5600, 0.8, 1]], arc(long, 0.006, 0.01))
      at += long + 0.022
    })
    d.sweep(at + 0.05, 0.1, 0.5, line([0, 2600], [0.1, 5200]), 1.2, arc(0.1, 0.02, 0.01))
    d.knock(at + 0.155, 1.3, steel(690, 0.02), 2500, 0.9, 0.004)
    d.knock(at + 0.24, 0.6, plastic(620, 0.016), 2200, 0.7)
    // the slip is taken
    d.tear(at + 0.38, 0.09, 0.9, () => 500, () => 3300)
    d.rub(at + 0.38, 0.12, 0.2, [[4300, 0.8, 1]], arc(0.12, 0.02, 0.06))
    return d.done(1.9, 0.16, 0.25, 0.15)
  }),
  device('card-accepted', 'machines', 'Card payment accepted', 'cardyes', 1.1, 'pay, terminal, shop, approved, beep', (d) => {
    d.knock(0.01, 0.8, plastic(880, 0.012), 2800, 0.8)
    beep(d, 0.11, 0.1, 1980, 0.5)
    beep(d, 0.36, 0.12, 1980, 0.6)
    beep(d, 0.5, 0.3, 2640, 0.6)
    return d.done(1.4, 0.2, 0.3, 0.2)
  }),
  device('card-refused', 'machines', 'Card payment refused', 'cardno', 1.4, 'pay, terminal, shop, declined, error', (d) => {
    d.knock(0.01, 0.8, plastic(880, 0.012), 2800, 0.8)
    beep(d, 0.11, 0.1, 1980, 0.45)
    for (const at of [0.38, 0.62, 0.86]) beep(d, at, 0.17, 740, 0.75)
    return d.done(1.4, 0.2, 0.3, 0.25)
  }),
  device('till-drawer', 'objects', 'Till drawer opening', 'tilldrw', 1.1, 'shop, cash, money, coins, checkout', (d) => {
    // the magnet lets the drawer go, a spring drives it out, and the coins run on at its stop
    d.knock(0.01, 1.1, steel(620, 0.02), 2200, 0.8, 0.004)
    d.slip(0.03, 0.29, 0.55, line([0, 70], [0.29, 150]), 0.5, [[240, 4, 1], [620, 5, 0.8], [1500, 4, 0.5]], line([0, 0], [0.05, 0.8], [0.27, 1], [0.29, 0]))
    d.knock(0.325, 1.6, steel(330, 0.035), 1500, 0.8, 0.006)
    d.ring(0.325, 1.6, board(122, 0.06))
    d.scatter(0.325, 0.95, (t) => 170 * Math.exp(-(t - 0.325) / 0.11), (t) => coin(d, t, d.rand(0.25, 0.75) * Math.exp(-(t - 0.325) / 0.3)))
    d.knock(0.4, 0.4, steel(400, 0.025), 1700, 0.6)
    return d.done(2.8, 0.22, 0.35, 0.35)
  }),
  device('coin-counter-loop', 'machines', 'Coin counting machine', 'coincnt', 5, 'money, bank, coins, count, sort', (d) => {
    d.under(unit(d.tone(100, [1, 0.6, 0.35, 0.3, 0.15])), 0.07)
    d.under(d.hiss('band', 1500, 0.6), 0.05)
    // each coin is flicked past the counter, and falls among the others in the bag below
    for (let k = 0; k < 90; k++) {
      const at = k / 18 + d.rand(0, 0.006)
      d.knock(at, d.rand(0.35, 0.5), plastic(1350, 0.007), 3300, 0.8, 0.0014)
      coin(d, Math.min(4.99, at + d.rand(0.015, 0.03)), d.rand(0.2, 0.7))
    }
    d.scatter(0, 4.95, () => 26, (t) => coin(d, t, d.rand(0.1, 0.45)))
    return d.done(2, 0.15, 0.25)
  }),
  device('tape-dispenser', 'objects', 'Sticky tape torn off', 'tapetear', 0.9, 'tape, desk, tear, wrap, office', (d) => {
    // a short pull off a small roll, high and thin; then the teeth, one after another
    const pull = arc(0.36, 0.03, 0.05)
    d.slip(0.01, 0.36, 0.5, line([0, 420], [0.2, 900], [0.36, 640]), 0.4, [[2600, 2, 1], [4700, 1.8, 0.9], [7600, 1.5, 0.4]], pull)
    d.slip(0.01, 0.36, 0.22, () => 34, 0.3, [[520, 4, 1], [1100, 4, 0.6]], pull)
    d.knock(0.39, 0.4, plastic(480, 0.02), 1900, 0.6)
    for (let k = 0; k < 11; k++) d.snap(0.5 + k * 0.0052, 1.1 + 0.05 * k, d.rand(3200, 5600), 1.4, 0.0016, 0.0002)
    d.knock(0.562, 1.1, plastic(760, 0.013), 3000, 1, 0.004)
    d.knock(0.61, 0.4, board(230, 0.02), 1500, 0.6)
    return d.done(2.8, 0.14, 0.2, 0.2)
  }),
  device('pencil-sharpener', 'objects', 'Pencil sharpener', 'sharpen', 2.6, 'pencil, desk, crank, school, office', (d) => {
    // a crank machine: two cutters roll round the wood, heavier on the way down of each turn
    const turns = 3.1
    const load: Curve = (t) => 0.62 + 0.38 * Math.sin(2 * Math.PI * turns * t)
    const go = arc(2.05, 0.08, 0.06)
    d.slip(0.02, 2.05, 0.6, (t) => 115 + 50 * load(t), 0.45, [[560, 3, 0.9], [1350, 3, 1], [2700, 2, 0.5]], (t) => go(t) * load(t) ** 1.5)
    d.tear(0.05, 1.95, 0.35, (t) => 200 * load(t), () => 2300)
    d.rub(0.02, 2.05, 0.2, [[210, 3, 1], [430, 3, 0.6]], (t) => go(t) * load(t))
    for (let t = 0.1; t < 2; t += 1 / turns) d.knock(t, 0.45, steel(620, 0.018), 1900, 0.6)
    // the point is sharp: the last turn runs free
    d.slip(2.08, 0.3, 0.2, line([0, 90], [0.3, 40]), 0.3, [[900, 4, 1], [2200, 4, 0.7]], arc(0.3, 0.02, 0.15))
    return d.done(5, 0.18, 0.25, 0.15)
  }),
]
