// SPDX-License-Identifier: Apache-2.0
/**
 * Doors, water, snow and falling things that the films call for (docs/spec/sound-effects.md,
 * Adding sounds). Each is one event of one thing. The layers of a sound are brought to their
 * share of its energy (dB), so that what names the thing leads whatever the number of its grains.
 */
import { lowpass, mix, svf, type Signal } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { IRON, LUMP, PLATE, scene, Stage, STONE, WOOD } from './adventure-kit'
import { body, hold, level, line, push, ramp, type Curve, type Material, type Mode } from './kit'
import { around, bubble } from './places-kit'

type Range = readonly [low: number, high: number]

/** thin sheet steel hung in rails or on hinges */
const SHEET: Material = [16, 0.004]
/** the shell of an empty 200-litre drum, and its air between the two ends (195 Hz) */
const DRUM: Mode[] = [
  [128, 0.7, 0.16],
  [195, 1, 0.12],
  [263, 0.9, 0.26],
  [347, 1, 0.3],
  [468, 0.9, 0.26],
  [611, 0.7, 0.2],
  [834, 0.55, 0.14],
  [1180, 0.4, 0.09],
  [1730, 0.25, 0.06],
]

/** one layer, made by itself and brought to `db` of RMS over the whole sound */
function layer(s: Stage, db: number, play: (l: Stage) => void): void {
  const l = new Stage(s.sr, s.rng, s.seconds, s.loop)
  play(l)
  mix(s.out, level(l.out), s.sr, 0, 10 ** (db / 20))
}

/** what has sounded so far heard through these resonances: Hz, Q, gain */
function through(
  s: Stage,
  dry: number,
  peaks: readonly (readonly [number | Curve, number, number])[],
): void {
  const heard = (x: Signal) => {
    const out = x.map((v) => v * dry)
    for (const [f, q, gain] of peaks) mix(out, svf(x, s.sr, 'band', f, q), s.sr, 0, gain)
    return out
  }
  s.out = s.loop ? around(s.out, heard) : heard(s.out)
}

/** heard from some metres away: the air and what stands between take the top */
const away = (s: Stage, cutoff: number) => {
  s.out = lowpass(lowpass(s.out, s.sr, cutoff), s.sr, cutoff)
}

/** air bubbles closing, `rate(t)` a second: most of them small, so high in the range */
function bubbles(
  s: Stage,
  from: number,
  to: number,
  rate: Curve,
  [low, high]: Range,
  gain: Curve = () => 1,
  rise = 0.08,
): void {
  s.scatter(from, to, rate, (t) => {
    const f = high * (low / high) ** (s.rand(0, 1) ** 1.4)
    s.put(bubble(s.sr, 3260 / f, rise), t, gain(t) * s.rand(0.2, 1) * (low / f) ** 0.5)
  })
}

/** drops or crumbs landing on something soft: dull specks of noise */
function specks(
  s: Stage,
  from: number,
  to: number,
  rate: Curve,
  [low, high]: Range,
  tau: number,
  gain: Curve,
): void {
  s.scatter(from, to, rate, (t) =>
    s.puff(t, gain(t) * s.rand(0.15, 1) ** 2, low * (high / low) ** s.rand(0, 1), 1.2, tau, 0.0004),
  )
}

/** a stone or a brick landing, with its smaller second contact */
function stone(s: Stage, t: number, gain: number, f: number): void {
  s.blow(t, gain, body(f, LUMP, STONE, 0.3), 0.0003)
  s.puff(t, 0.5 * gain, 2.4 * f, 0.7, 0.004)
  s.blow(t + s.rand(0.03, 0.08), 0.4 * gain, body(f * 1.03, LUMP, STONE, 0.3), 0.0002)
}

// one line per layer of a sound; the formatter would give every number pair its own
// prettier-ignore
export const filmThings: Sfx1Module[] = [
  // ── doors, shutters, drawers ──
  scene('home', 'small-shutters-open', 'Small shutters open', 0.35, 'shutters, window, hinge, creak, wood, open', 1.4, (s) => {
    const load = hold(0.33, 0.03, 0.14)
    layer(s, 0, (l) => l.creak(0.003, 1, 0.34, line([0, 150], [0.16, 265], [0.34, 190]), 0.16, [[530, 0.8, 0.009], [1120, 1, 0.007], [1980, 0.6, 0.004], [3300, 0.25, 0.002]], load))
    layer(s, -17, (l) => l.air(0, 1, 0.35, 700, 0.7, load))
  }),
  scene('home', 'window-shutters-open', 'Window shutters open', 1.3, 'shutters, window, open, latch, wood, morning', 1.7, (s) => {
    const latch = body(1250, PLATE, IRON, 0.2)
    s.blow(0.006, 0.5, latch, 0.0002)
    s.puff(0.006, 0.25, 2600, 0.8, 0.003)
    s.blow(0.075, 0.35, latch, 0.0002, 1.12)
    // the hinge stays under the knocks: a loud one would be a haunted house
    s.creak(0.2, 0.085, 0.6, line([0, 85], [0.3, 160], [0.6, 105]), 0.2, [[460, 1, 0.01], [980, 0.8, 0.007], [1750, 0.35, 0.004]], push(0.6, 1.2))
    s.air(0.15, 0.06, 0.8, 420, 0.7, push(0.8, 1))
    // each leaf meets the wall, and gives once more
    for (const [t, g, f] of [[0.86, 1, 176], [0.97, 0.3, 180], [1.03, 0.75, 204], [1.12, 0.2, 207]] as const) {
      s.blow(t, 1.6 * g, body(f, [1, 1.62, 2.41, 3.3, 4.7], WOOD, 0.3), 0.0009)
      s.puff(t, 0.35 * g, 900, 0.7, 0.007)
    }
    away(s, 4200)
  }),
  scene('home', 'roller-shutter-down', 'Window shutter let down', 1, 'roller shutter, blind, slats, window, rattle, evening', 1.6, (s) => {
    // slat after slat leaves the roll and drops on the one below, faster as the roll gets thin
    const slat: Mode[] = [[610, 0.8, 0.008], [1060, 1, 0.006], [1720, 0.8, 0.005], [2650, 0.6, 0.003], [3900, 0.3, 0.002]]
    layer(s, 0, (l) => {
      let t = 0.008
      while (t < 0.7) {
        const g = l.rand(0.6, 1) * (0.7 + 0.4 * t)
        l.blow(t, g, slat, 0.0002, l.rand(0.94, 1.06))
        l.puff(t, 0.3 * g, 2300, 0.8, 0.003)
        l.blow(t + 0.009, 0.4 * g, slat, 0.0002, l.rand(1.05, 1.2))
        t += (0.042 - 0.02 * t) * l.rand(0.86, 1.14)
      }
    })
    layer(s, -12, (l) => l.air(0, 1, 0.74, 420, 0.8, hold(0.74, 0.03, 0.05)))
    layer(s, -4, (l) => {
      l.blow(0.735, 1.4, [[142, 1, 0.035], [236, 0.9, 0.028], [398, 0.6, 0.018], [720, 0.35, 0.01]], 0.0012)
      l.puff(0.735, 0.5, 800, 0.7, 0.009)
      // the gaps between the slats close
      for (const t of [0.765, 0.787, 0.812, 0.845]) l.blow(t, 1.5 * (0.95 - t), slat, 0.0002, l.rand(0.9, 1.05))
    })
    away(s, 5500)
  }),
  scene('machines', 'roller-shutter', 'Metal shop shutter', 1.7, 'roller shutter, garage door, shop, metal, rattle, close', 1.7, (s) => {
    const curtain = body(235, [1, 1.45, 2.14, 2.9, 3.8, 5.1, 6.9, 9.2], SHEET, 0.1)
    const end = 1.32
    layer(s, 0, (l) => {
      let t = 0.008
      while (t < end - 0.02) {
        const g = l.rand(0.45, 1) * (0.65 + 0.35 * (t / end))
        l.blow(t, g, curtain, 0.0002, l.rand(0.9, 1.12))
        l.puff(t, 0.22 * g, 3000, 0.7, 0.003)
        // its other end in the other rail
        l.blow(t + l.rand(0.006, 0.016), 0.6 * g, curtain, 0.00015, l.rand(1.1, 1.4))
        t += (0.05 - 0.013 * t) * l.rand(0.75, 1.25)
      }
    })
    layer(s, -5, (l) => {
      l.air(0, 1, end, 160, 0.8, (t) => hold(end, 0.03, 0.03)(t) * (0.8 + 0.2 * Math.sin(41 * t)))
      through(l, 0.6, [[96, 6, 0.8], [188, 7, 1], [325, 8, 0.8]])
    })
    layer(s, -1, (l) => {
      l.thump(end, 1.2, 105, 62, 0.06)
      l.blow(end, 1.5, body(150, [1, 1.45, 2.14, 2.9, 3.8, 5.1, 6.9], [9, 0.003], 0.2), 0.0005)
      l.puff(end, 0.7, 1200, 0.6, 0.009)
      for (const [t, g] of [[0.05, 0.4], [0.085, 0.28], [0.13, 0.2], [0.18, 0.1]] as const) l.blow(end + t, g, curtain, 0.0002, l.rand(0.95, 1.1))
    })
    away(s, 6000)
  }),
  scene('objects', 'cinema-seat-drops', 'Cinema seat drops', 0.7, 'cinema, seat, folding seat, theatre, chair, clunk', 1.8, (s) => {
    layer(s, -7, (l) => l.creak(0.003, 1, 0.21, line([0, 420], [0.12, 610], [0.21, 480]), 0.07, [[940, 0.8, 0.005], [1650, 1, 0.005], [2700, 0.5, 0.003]], push(0.21, 0.8)))
    layer(s, 0, (l) => {
      // the padded seat meets its wooden stop, and rocks once
      for (const [t, g] of [[0.235, 1], [0.335, 0.22]] as const) {
        l.thump(t, 0.5 * g, 128, 88, 0.035)
        l.blow(t, 1.4 * g, body(168, [1, 1.62, 2.41, 3.6, 5.3], WOOD, 0.35), 0.0011)
        l.puff(t, 0.35 * g, 620, 0.7, 0.012)
      }
      l.blow(0.243, 0.14, body(890, PLATE, IRON, 0.3), 0.0003)
    })
  }),
  scene('objects', 'locker-door-open', 'Steel locker opens', 1.9, 'locker, school, metal door, steel, bang, corridor', 1.8, (s) => {
    const latch = body(1080, PLATE, IRON, 0.1)
    const door = body(118, [1, 1.52, 2.2, 2.9, 3.7, 4.9, 6.4, 8.3, 11.5, 15], [10, 0.0022], 0.05)
    s.blow(0.005, 1, latch, 0.00015)
    s.puff(0.005, 0.5, 3000, 0.7, 0.003)
    s.blow(0.052, 0.8, latch, 0.00015, 0.86)
    s.blow(0.056, 0.45, door, 0.0004)
    // the thin sheet hums as it swings
    s.creak(0.1, 0.05, 1.1, line([0, 60], [0.6, 95], [1.1, 70]), 0.3, [[310, 1, 0.02], [720, 0.8, 0.015], [1430, 0.4, 0.008]], push(1.1, 0.7))
    s.blow(1.2, 1.7, door, 0.0004)
    s.thump(1.2, 0.6, 130, 85, 0.035)
    s.puff(1.2, 0.6, 1900, 0.6, 0.006)
    let t = 1.245
    for (let gap = 0.052, g = 0.5; gap > 0.012; gap *= 0.83, g *= 0.74) {
      s.blow(t, g, door, 0.00015, s.rand(1.2, 1.5))
      s.puff(t, 0.3 * g, 4200, 0.8, 0.002)
      t += gap * s.rand(0.85, 1.15)
    }
  }),
  scene('home', 'door-slam', 'Door slammed', 1, 'door, slam, bang, angry, shut, house', 2.1, (s) => {
    s.thump(0.004, 0.7, 118, 66, 0.055)
    s.blow(0.004, 1.7, [[83, 0.6, 0.06], [131, 0.8, 0.055], [204, 1, 0.05], [312, 1.1, 0.045], [447, 1.1, 0.036], [690, 0.9, 0.024], [1120, 0.7, 0.014]], 0.0003)
    s.puff(0.004, 2, 780, 0.5, 0.014)
    s.blow(0.009, 0.4, body(1300, PLATE, IRON, 0.2), 0.0002)
    // the frame and what hangs on the wall shake after it
    for (const [t, g] of [[0.048, 0.32], [0.083, 0.24], [0.121, 0.15], [0.17, 0.09]] as const) s.blow(t, g, body(255, PLATE, WOOD, 0.2), 0.0005, s.rand(0.9, 1.15))
    away(s, 3600)
    s.room(0.8, 1.1, 0.5)
  }),
  scene('home', 'wooden-drawer-opens', 'Small wooden drawer', 0.5, 'drawer, wood, open, slide, card catalogue, archive', 1.8, (s) => {
    const slide = hold(0.35, 0.025, 0.03)
    layer(s, 0, (l) => {
      l.air(0, 1, 0.36, 900, 0.35, (t) => slide(t) * (0.75 + 0.25 * Math.sin(95 * t)))
      through(l, 0.12, [[245, 4, 0.8], [520, 5, 1], [930, 5, 0.9], [1640, 5, 0.6], [2700, 4, 0.3]])
    })
    layer(s, -8, (l) => l.creak(0.004, 1, 0.34, line([0, 70], [0.18, 150], [0.34, 95]), 0.5, [[390, 1, 0.009], [860, 0.8, 0.006], [1900, 0.4, 0.003]], slide))
    layer(s, -2, (l) => {
      l.blow(0.352, 1, body(196, [1, 1.7, 2.6, 3.9, 5.6], WOOD, 0.3), 0.0012)
      l.puff(0.352, 0.25, 1000, 0.7, 0.006)
    })
  }),
  scene('objects', 'safe-bolts-open', 'Safe bolts slide back', 1, 'safe, vault, bolts, unlock, steel, bank', 1.7, (s) => {
    const slide = line([0, 0], [0.05, 0.55], [0.3, 0.7], [0.48, 1], [0.51, 0])
    layer(s, -7, (l) => {
      // greased steel in steel: a low, close-grained slide without a squeal
      l.air(0, 1, 0.52, 800, 0.35, slide)
      through(l, 0.08, [[310, 5, 1], [540, 6, 0.9], [960, 7, 0.6], [1720, 7, 0.35]])
    })
    layer(s, 0, (l) => {
      const door: Mode[] = [[72, 0.7, 0.07], [118, 1, 0.09], [187, 1, 0.1], [296, 0.9, 0.09], [455, 0.7, 0.07], [742, 0.55, 0.05], [1240, 0.4, 0.03], [2150, 0.25, 0.016]]
      for (const [t, g, p] of [[0.505, 1, 1], [0.518, 0.7, 1.07], [0.537, 0.55, 0.95]] as const) {
        l.blow(t, g, door, 0.0004, p)
        l.puff(t, 0.3 * g, 1700, 0.7, 0.004)
      }
      l.thump(0.505, 0.7, 98, 60, 0.05)
    })
  }),
  scene('home', 'doorbell-electric-ring', 'Old electric doorbell', 0.8, 'doorbell, ring, electric bell, trill, flat, visitor', 1.5, (s) => {
    // a small steel cup; its modes come in pairs a few Hz apart
    const cup: Mode[] = [[1720, 1, 0.15], [1724, 0.6, 0.15], [2960, 0.5, 0.1], [4530, 1, 0.08], [4538, 0.5, 0.08], [7100, 0.5, 0.04]]
    // each stroke stops the ringing of the one before; the last rings on
    const held = cup.map(([f, a, tau]): Mode => [f, a, 0.22 * tau])
    for (let t = 0.004; t < 0.55; t += 0.041 * s.rand(0.97, 1.03)) {
      s.blow(t, s.rand(0.8, 1), t < 0.505 ? held : cup, 0.00006)
      s.blow(t, 0.35, [[620, 1, 0.006], [1050, 0.7, 0.004]], 0.0003)
      // the contact breaks and sparks on the way back
      s.puff(t + 0.02, 0.12, 2400, 0.8, 0.002)
    }
    away(s, 5200)
    s.room(0.7, 0.16, 0.5)
  }),
  // ── things set down, rolled, brought down ──
  scene('objects', 'wooden-crate-down', 'Wooden crate set down', 0.7, 'crate, box, wood, cargo, put down, knock', 1.9, (s) => {
    const crate: Mode[] = [[104, 1, 0.045], [163, 1, 0.042], [247, 0.9, 0.034], [388, 0.65, 0.022], [610, 0.4, 0.014], [980, 0.25, 0.008]]
    s.blow(0.006, 1.5, crate, 0.0009)
    s.thump(0.006, 0.6, 108, 70, 0.04)
    s.puff(0.006, 0.4, 950, 0.6, 0.008)
    // the edge that was still up
    s.blow(0.052, 0.7, crate, 0.0008, 1.09)
    s.creak(0.1, 0.13, 0.4, line([0, 95], [0.15, 62], [0.4, 34]), 0.3, [[330, 0.8, 0.012], [760, 1, 0.009], [1420, 0.6, 0.005]], line([0, 0], [0.05, 1], [0.4, 0]))
  }),
  scene('objects', 'oil-drum-roll', 'Oil drum rolls', 2.8, 'oil drum, steel barrel, roll, metal, hollow, concrete', 1.8, (s) => {
    const rest = 2.12
    const speed = line([0, 1], [0.7, 0.85], [1.5, 0.5], [rest, 0.12])
    layer(s, 0, (l) => {
      l.scatter(0.004, rest, (t) => 26 + 70 * speed(t), (t) => l.puff(t, speed(t) * l.rand(0.2, 1) ** 2.5, 900, 0.4, 0.0012, 0.0003))
      l.air(0, 0.12, rest, 300, 0.4, (t) => speed(t) * hold(rest, 0.02, 0.1)(t))
      // its seam knocks once in every turn, and the turns get longer
      for (const t of [0.02, 0.44, 0.98, 1.74]) l.puff(t, 1.5 * speed(t), 700, 0.4, 0.002, 0.0004)
      // a narrow band answers a knock the more weakly the longer it rings: its gain makes up for that
      through(l, 0.3, DRUM.map(([f, a, tau]) => [f, Math.PI * f * tau, 200 * a * tau] as const))
    })
    layer(s, -7, (l) => {
      l.blow(rest, 1, DRUM, 0.0005)
      l.puff(rest, 0.3, 1600, 0.7, 0.003)
      l.blow(rest + 0.17, 0.35, DRUM, 0.0006, 1.004)
      l.blow(rest + 0.29, 0.14, DRUM, 0.0007)
    })
  }),
  scene('objects', 'masonry-collapse', 'Brick wall comes down', 2.5, 'building, collapse, demolition, bricks, rubble, crash', 1.7, (s) => {
    // the wall falls in pieces, the largest first
    layer(s, 0, (l) => {
      for (const [t, g] of [[0.006, 1], [0.1, 0.55], [0.21, 0.8], [0.37, 0.5], [0.55, 0.4], [0.78, 0.22]] as const) {
        l.thump(t, 0.9 * g, l.rand(84, 98), l.rand(44, 52), 0.11, 0.006)
        l.puff(t, 1.3 * g, l.rand(210, 330), 0.5, 0.09, 0.006)
        l.puff(t, 0.6 * g, l.rand(650, 950), 0.5, 0.05, 0.003)
      }
    })
    layer(s, 0, (l) => l.scatter(0.02, 2.25, (t) => 70 * Math.exp(-t / 0.9) + 6, (t) => stone(l, t, l.rand(0.2, 1) ** 1.6 * (Math.exp(-t / 1.1) + 0.05), 330 * 3.4 ** l.rand(0, 1))))
    layer(s, -14, (l) => l.air(0, 1, 2.5, line([0, 1500], [2.5, 900]), 0.5, line([0, 0], [0.25, 1], [0.9, 0.6], [2.4, 0])))
    away(s, 2900)
  }),
  scene('sport', 'ball-in-glove', 'Ball in a leather glove', 0.5, 'baseball, catch, glove, mitt, leather, smack', 2.6, (s) => {
    s.puff(0.004, 1.9, 950, 0.55, 0.012, 0.0004)
    s.puff(0.004, 0.9, 2700, 0.7, 0.003, 0.0003)
    // the pocket closes round the ball
    s.thump(0.005, 0.5, 235, 128, 0.028, 0.0012)
    s.blow(0.005, 0.7, [[342, 1, 0.016], [560, 0.7, 0.01]], 0.0008)
    s.puff(0.03, 0.12, 620, 0.7, 0.05, 0.01)
  }),
  scene('objects', 'powder-hits-cloth', 'Powder hits cloth', 0.6, 'powder, colour, holi, cloth, puff, throw', 1.9, (s) => {
    s.puff(0.004, 1, 430, 0.5, 0.032, 0.004)
    s.puff(0.004, 0.45, 1250, 0.6, 0.014, 0.002)
    s.thump(0.006, 0.35, 150, 92, 0.03, 0.004)
    // the sheet swings back
    s.puff(0.13, 0.16, 330, 0.8, 0.06, 0.05)
    away(s, 1700)
    s.grains(0.03, 0.5, (t) => 0.1 * Math.exp(-t / 0.16), () => 420, [2200, 5500], 0.0007)
    s.air(0.02, 0.07, 0.56, 3000, 0.6, (t) => Math.exp(-t / 0.15) * ramp(t, 0, 0.04))
  }),
  scene('nature', 'big-leaf-folded', 'Big leaf folded', 0.7, 'leaf, banana leaf, fold, wrap, rustle, cooking', 1.7, (s) => {
    const fold = line([0, 0], [0.04, 0.6], [0.2, 0.75], [0.36, 1], [0.44, 0.25], [0.5, 0])
    // thick and moist: it bends in small dull cracks, lower than paper
    layer(s, 0, (l) => l.grains(0.005, 0.48, fold, (t) => 90 + 420 * fold(t), [650, 3200], 0.0022))
    layer(s, -5, (l) => l.air(0, 1, 0.5, line([0, 1100], [0.4, 1900]), 0.7, (t) => fold(t) * (0.65 + 0.35 * Math.sin(70 * t + 2 * Math.sin(23 * t)))))
    layer(s, -7, (l) => {
      l.puff(0.455, 1, 520, 0.6, 0.022, 0.006)
      l.thump(0.455, 0.6, 165, 105, 0.022, 0.004)
      l.grains(0.46, 0.6, (t) => 0.3 * Math.exp((0.46 - t) / 0.04), () => 150, [700, 2400], 0.002)
    })
  }),
  scene('home', 'potting-soil-poured', 'Potting soil poured', 0.8, 'soil, earth, pot, plant, garden, crumbs', 1.7, (s) => {
    const flow = line([0, 0], [0.04, 1], [0.32, 0.8], [0.55, 0.2], [0.76, 0])
    layer(s, 0, (l) => specks(l, 0.004, 0.75, (t) => 20 + 330 * flow(t), [330, 1500], 0.0045, (t) => 0.3 + flow(t)))
    layer(s, -9, (l) => l.air(0, 1, 0.76, 1900, 0.6, flow))
    layer(s, -12, (l) => l.grains(0.01, 0.74, flow, () => 160, [1800, 4200], 0.001))
  }),
  scene('nature', 'gravel-slope-slide', 'Slide down gravel', 3.4, 'gravel, slope, slide, stones, scree, dust', 1.7, (s) => {
    const go = line([0, 0.3], [0.1, 0.85], [0.8, 1], [2.5, 0.9], [2.85, 0.3], [3.3, 0])
    const rub = s.flutter(5, 0.4)
    layer(s, 0, (l) => l.grains(0.004, 3.3, (t) => (0.1 + go(t)) * rub(t), (t) => 60 + 900 * go(t), [900, 5200], 0.0013))
    // seat and boots on the ground
    layer(s, -5, (l) => {
      l.air(0, 1, 3.3, 520, 0.45, (t) => go(t) * rub(t))
      through(l, 0.5, [[240, 2, 0.7], [780, 2, 0.6]])
    })
    layer(s, -6, (l) => l.scatter(0.05, 3.25, (t) => 5 + 13 * go(t), (t) => {
      const f = l.rand(900, 2100)
      let at = t
      for (let gap = l.rand(0.05, 0.11), g = l.rand(0.3, 1) * (0.35 + 0.65 * go(t)); gap > 0.025 && at < 3.3; gap *= 0.74, g *= 0.62) {
        l.blow(at, g, body(f, LUMP, STONE, 0.3), 0.0002, l.rand(0.94, 1.06))
        at += gap
      }
    }))
  }),
  scene('machines', 'wheelbarrow-roll-loop', 'Wheelbarrow', 8, 'wheelbarrow, garden, wheel, squeak, push, path', 1.6, (s) => {
    const turns = 8
    const ground = s.flutter(3, 0.4)
    layer(s, 0, (l) => {
      l.bed(1, 210, 0.6, ground)
      l.bed(0.4, 620, 0.6, ground)
    })
    layer(s, -7, (l) => l.grains(0, 8, ground, () => 70, [500, 2300], 0.003))
    // the dry axle: a longer squeak and its short answer in every turn
    layer(s, -5, (l) => {
      for (let k = 0; k < turns; k++) {
        const at = (8 * k) / turns + l.rand(0, 0.03)
        const pitch = l.rand(0.97, 1.03)
        const axle: Mode[] = [[1010 * pitch, 1, 0.012], [2030 * pitch, 0.5, 0.007], [3060 * pitch, 0.2, 0.004]]
        l.creak(at, l.rand(0.75, 1), 0.2, line([0, 455 * pitch], [0.12, 520 * pitch], [0.2, 490 * pitch]), 0.05, axle, push(0.2, 1))
        l.creak(at + 0.47, l.rand(0.25, 0.45), 0.11, () => 430 * pitch, 0.07, axle, push(0.11, 1))
      }
    })
    layer(s, -8, (l) => l.scatter(0, 8, (t) => 5 * ground(t), (t) => {
      const [f, g] = [l.rand(620, 1500), l.rand(0.2, 1) ** 2]
      l.blow(t, g, body(f, PLATE, IRON, 0.2), 0.0003)
      l.blow(t + l.rand(0.02, 0.05), 0.5 * g, body(f, PLATE, IRON, 0.2), 0.0003, 1.02)
      l.blow(t, 0.5 * g, body(205, PLATE, SHEET, 0.3), 0.0008)
    }))
  }, 0.33),
  // ── squeaks and fire ──
  scene('machines', 'valve-wheel-squeak', 'Stiff valve wheel', 0.8, 'valve, hand wheel, squeak, water main, pipe, turn', 1.6, (s) => {
    for (const [at, f, long] of [[0.003, 690, 0.15], [0.245, 735, 0.14], [0.487, 660, 0.17]] as const) {
      const load = line([0, 0], [0.012, 1], [long * 0.6, 0.75], [long, 0])
      // brass thread in its gland: stick and slip locked to the wheel's own note
      s.creak(at, 1, long, line([0, f * 0.86], [0.04, f], [long, f * 0.93]), 0.045, [[f * 2, 1, 0.006], [f * 3, 0.9, 0.005], [f * 5, 0.5, 0.003], [f * 0.99, 0.4, 0.006]], load)
      s.air(at, 0.16, long, 1500, 0.6, load)
      s.blow(at, 0.5, body(480, PLATE, IRON, 0.3), 0.0005)
    }
  }),
  scene('home', 'clothesline-pulley', 'Clothesline pulley', 0.7, 'clothesline, washing line, pulley, squeak, rope, laundry', 1.5, (s) => {
    layer(s, 0, (l) => {
      // once in every turn of the little wheel
      for (const [at, f] of [[0.004, 1010], [0.168, 1055], [0.325, 1085], [0.487, 1040]] as const)
        l.creak(at, at > 0.4 ? 0.8 : 1, 0.125, line([0, f * 0.9], [0.05, f], [0.125, f * 0.94]), 0.04, [[2 * f, 1, 0.006], [3 * f, 0.5, 0.004], [f, 0.4, 0.006]], push(0.125, 0.9))
    })
    layer(s, -9, (l) => {
      l.air(0, 1, 0.68, 1150, 0.5, hold(0.67, 0.02, 0.12))
      l.grains(0.01, 0.62, () => 0.7, () => 110, [700, 2600], 0.002)
    })
  }),
  scene('objects', 'hand-sparkler-loop', 'Sparkler burning', 4, 'sparkler, firework, fizz, sparks, new year, party', 1.7, (s) => {
    const burn = s.flutter(9, 0.25)
    layer(s, 0, (l) => l.grains(0, 4, burn, () => 950, [3000, 9500], 0.0006))
    layer(s, -4, (l) => {
      l.bed(1, 5200, 0.6, burn)
      l.bed(0.7, 8200, 0.8, burn)
    })
    // a larger filing bursts
    layer(s, -7, (l) => l.scatter(0, 4, () => 38, (t) => l.puff(t, l.rand(0.2, 1) ** 1.5, l.rand(2400, 5200), 0.8, 0.0016, 0.0002)))
  }),
  scene('objects', 'fuse-burning', 'Fuse burning', 1.2, 'fuse, firework, burn, hiss, sparks, light', 1.8, (s) => {
    const spit = s.flutter(26, 0.75)
    const on = hold(1.2, 0.02, 0.15)
    layer(s, 0, (l) => {
      l.air(0, 1, 1.2, 3600, 0.6, (t) => on(t) * (0.12 + spit(t) ** 1.6))
      l.air(0, 0.5, 1.2, 1500, 0.7, (t) => on(t) * spit(t) ** 2)
    })
    layer(s, -5, (l) => l.scatter(0.004, 1.12, (t) => 60 * spit(t), (t) => l.puff(t, l.rand(0.2, 1) ** 2, l.rand(1300, 4200), 0.8, 0.0024, 0.0003)))
  }),
  // ── snow and ice ──
  scene('sport', 'ski-carve', 'Ski turn', 0.9, 'ski, snow, carve, turn, winter, slope', 1.6, (s) => {
    const press = line([0, 0.05], [0.1, 0.35], [0.42, 1], [0.56, 0.7], [0.68, 0.12], [0.88, 0])
    const chatter = s.flutter(34, 0.4)
    const edge = line([0, 1900], [0.42, 3600], [0.7, 2500])
    layer(s, 0, (l) => {
      l.air(0, 1, 0.88, edge, 0.75, (t) => press(t) * chatter(t))
      l.air(0, 0.35, 0.88, 6800, 0.7, (t) => press(t) ** 1.5 * chatter(t))
    })
    layer(s, -5, (l) => l.grains(0.004, 0.8, press, () => 520, [1500, 6500], 0.001))
    layer(s, -11, (l) => l.air(0, 1, 0.75, 330, 0.7, (t) => press(t) * chatter(t)))
    // the spray it throws falls back
    layer(s, -11, (l) => l.grains(0.5, 0.88, (t) => Math.exp((0.55 - t) / 0.12), () => 420, [2600, 7500], 0.0007))
  }),
  scene('nature', 'frost-rubbed-off-glass', 'Frost rubbed off glass', 1.2, 'frost, ice, windscreen, mitten, rub, winter', 1.7, (s) => {
    // round and round: each half circle is a stroke, the ice gives less every time
    const left = line([0, 1], [0.9, 0.75], [1.12, 0.5], [1.19, 0])
    const stroke = (t: number) => Math.abs(Math.sin((Math.PI * (t + 0.03)) / 0.295)) ** 0.8 * left(t)
    layer(s, 0, (l) => l.grains(0.003, 1.19, stroke, (t) => 80 + 800 * stroke(t), [2600, 8800], 0.0009))
    layer(s, -7, (l) => l.air(0, 1, 1.19, (t) => 2300 + 900 * stroke(t), 0.8, stroke))
    layer(s, -10, (l) => {
      // the wool, and the pane under it
      l.air(0, 1, 1.19, 720, 0.7, stroke)
      through(l, 0.7, [[410, 5, 0.6], [1130, 7, 0.4]])
    })
  }),
  // ── water ──
  scene('nature', 'watering-can', 'Watering can', 2.4, 'watering can, water, garden, plants, shower, soil', 1.8, (s) => {
    const flow = line([0, 0.2], [0.12, 1], [1.7, 1], [2.05, 0.35], [2.36, 0])
    layer(s, 0, (l) => specks(l, 0.003, 2.36, (t) => 40 + 620 * flow(t), [900, 4200], 0.0018, (t) => 0.35 + 0.65 * flow(t)))
    layer(s, -7, (l) => l.air(0, 1, 2.36, 3400, 0.5, flow))
    // on leaves
    layer(s, -7, (l) => l.scatter(0.02, 2.3, (t) => 4 + 34 * flow(t), (t) => l.blow(t, l.rand(0.2, 1), [[l.rand(420, 900), 1, 0.006], [l.rand(1200, 1900), 0.5, 0.003]], 0.0004)))
  }),
  scene('home', 'bucket-poured', 'Bucket poured out', 2.4, 'bucket, water, pour, gurgle, bowl, splash', 1.7, (s) => {
    const gulp = (t: number) => 0.72 + 0.28 * Math.sin(27 * t + 1.6 * Math.sin(7 * t))
    const flow = line([0, 0], [0.05, 0.8], [0.4, 1], [1.4, 0.9], [1.75, 0.35], [1.95, 0])
    layer(s, 0, (l) => bubbles(l, 0.004, 1.9, (t) => 20 + 210 * flow(t), [260, 1700], (t) => (0.25 + flow(t)) * gulp(t), 0.1))
    layer(s, -8, (l) => {
      l.air(0, 1, 1.95, 900, 0.5, (t) => flow(t) * gulp(t))
      l.air(0, 0.45, 1.95, 3200, 0.6, flow)
    })
    for (const [t, g, f] of [[1.99, 0.9, 940], [2.12, 0.65, 1230], [2.27, 0.45, 1090]] as const) s.put(bubble(s.sr, 3260 / f, 0.22), t, 1.6 * g)
  }),
  scene('nature', 'barrel-filling', 'Barrel fills with water', 3.5, 'barrel, water, fill, spout, rain water, gurgle', 1.6, (s) => {
    const flow = hold(3.48, 0.05, 0.22)
    // the air over the water is a closed pipe that shortens: 0.8 m to 0.25 m
    const pipe = (t: number) => 343 / (4 * (0.8 - 0.55 * Math.min(1, t / 3.4)))
    layer(s, 0, (l) => {
      l.scatter(0.003, 3.4, () => 150, (t) => l.put(bubble(l.sr, 3260 / (pipe(t) * l.rand(1.6, 6)), 0.08), t, flow(t) * l.rand(0.2, 1)))
      l.air(0, 0.5, 3.48, 500, 0.4, flow)
      through(l, 0.12, [[pipe, 9, 1.6], [(t) => 3 * pipe(t), 10, 1.4], [(t) => 5 * pipe(t), 10, 0.6]])
    })
    layer(s, -15, (l) => l.air(0, 1, 3.48, 2800, 0.5, flow))
  }),
  scene('nature', 'tub-filling-loop', 'Water into a wooden tub', 6, 'water, tub, spout, rain water, fill, splash', 1.7, (s) => {
    const run = s.flutter(4, 0.25)
    layer(s, 0, (l) => {
      bubbles(l, 0, 6, () => 150, [330, 1900], run, 0.08)
      l.bed(0.12, 700, 0.5, run)
      // the staves and the air in the tub
      through(l, 0.4, [[172, 5, 0.9], [345, 6, 1], [560, 6, 0.6]])
    })
    layer(s, -12, (l) => l.bed(1, 3000, 0.5, run))
  }, 0.7),
  scene('nature', 'drain-gurgle', 'Drain gurgles', 1.4, 'drain, water, gurgle, street, rain, sink', 1.6, (s) => {
    layer(s, 0, (l) => {
      // gulps of air come up against the water, each a large bubble and its small ones
      const strength = line([0, 1], [0.7, 0.9], [1.2, 0.5])
      let t = 0.006
      while (t < 1.15) {
        const g = l.rand(0.55, 1) * strength(t)
        const f = l.rand(190, 330)
        l.put(bubble(l.sr, 3260 / f, 0.2), t, g)
        for (let k = 0; k < 4; k++) l.put(bubble(l.sr, 3260 / (f * l.rand(1.6, 4)), 0.15), t + l.rand(0.005, 0.06), 0.4 * g * l.rand(0.3, 1))
        t += l.rand(0.055, 0.13)
      }
      through(l, 0.5, [[158, 4, 0.6], [310, 5, 0.8], [520, 6, 0.6]])
    })
    // then it draws air
    layer(s, -7, (l) => {
      const suck = line([0, 0], [0.3, 0.12], [0.8, 0.5], [1.08, 1], [1.22, 0.3], [1.36, 0])
      const rattle = l.flutter(24, 0.7)
      l.air(0, 1, 1.38, line([0, 380], [0.8, 520], [1.15, 1050], [1.38, 700]), 3.5, (t) => suck(t) * rattle(t))
    })
    away(s, 3800)
  }),
  scene('nature', 'flood-water-step', 'Flood reaches a step', 1.4, 'flood, river, water, rising, stone, slap', 1.7, (s) => {
    layer(s, 0, (l) => {
      l.air(0, 1, 1.3, line([0, 170], [0.4, 330], [1.2, 190]), 0.6, line([0, 0.15], [0.12, 0.5], [0.4, 1], [0.7, 0.45], [1.3, 0]))
      l.air(0, 0.3, 1.2, 700, 0.6, line([0, 0], [0.38, 0.7], [0.5, 1], [0.8, 0.3], [1.2, 0]))
    })
    layer(s, -3, (l) => {
      l.puff(0.42, 1, 430, 0.6, 0.045, 0.006)
      l.puff(0.422, 0.6, 1150, 0.6, 0.026, 0.004)
      l.thump(0.42, 0.7, 140, 84, 0.04, 0.005)
    })
    layer(s, -3, (l) => bubbles(l, 0.46, 1.25, (t) => 42 * Math.exp((0.46 - t) / 0.5) + 6, [210, 760], (t) => Math.exp((0.46 - t) / 0.45), 0.16))
    away(s, 3200)
  }),
]
