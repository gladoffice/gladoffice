// SPDX-License-Identifier: Apache-2.0
/**
 * Kitchen sounds the video templates asked for (docs/spec/sound-effects.md, Adding sounds):
 * china that is empty, full, nested or held, each with its own damping; dry grains as single
 * contacts on what they fall on; soft wet things as a slap with no note of its own.
 */
import { hit, swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { scene, type Stage } from './adventure-kit'
import { body, glide, hold, line, ramp, TAU, type Curve, type Material, type Mode } from './kit'

/** a cup or a glass: 2, 3, 4 and 5 waves round its wall; the handle splits the pairs */
const CUP = [1, 1.045, 2.36, 2.45, 4.3, 6.6]
/** a saucer, a plate or a tray, free at its edge */
const DISH = [1, 1.73, 2.33, 3.91, 5.1, 6.7]
/** a board's first modes */
const BOARD = [1, 1.62, 2.41, 3.3]

/** a drink inside carries the ring away */
const FULL: Material = [15, 0.0036]
/** held, or pressed against its neighbour */
const HELD: Material = [30, 0.006]
const WOOD: Material = [28, 0.018]
const PLASTIC: Material = [60, 0.022]

/** hard on hard: what is struck rings, and the contact itself ticks */
function clink(s: Stage, at: number, gain: number, modes: readonly Mode[], tick = 0.25): void {
  s.blow(at, gain, modes, 0.00008)
  s.puff(at, gain * tick, 5200, 0.9, 0.0012, 0.0002)
}

/** a liquid turning or falling back: no note, a few small bubbles */
function slosh(s: Stage, at: number, gain: number, long: number, f: number): void {
  const moving: Curve = (t) => f * (1 + 0.5 * Math.sin((Math.PI * t) / long))
  s.air(at, gain, long, moving, 1.1, swell(long, 0.7))
  s.scatter(
    at + 0.02,
    at + long,
    () => 22,
    (t) => {
      const hz = s.rand(1.1, 2.4) * f
      s.bubble(t, gain * s.rand(0.1, 0.4), hz, 4 / hz)
    },
  )
}

/** brittle stuff breaking: many weak cracks, few strong ones, the strong ones lower */
function cracks(
  s: Stage,
  from: number,
  to: number,
  gain: number,
  rate: Curve,
  [low, high]: readonly [number, number],
): void {
  s.scatter(from, to, rate, (t) => {
    const size = s.rand(0, 1) ** 4
    const f = high * (low / high) ** Math.min(1, s.rand(0, 0.7) + 0.5 * size)
    s.puff(t, gain * (0.12 + size), f, 1.5, 0.0006 + 0.0028 * size, 0.0002)
  })
}

// one line per layer of a sound; the formatter would give every number its own
// prettier-ignore
export const filmKitchen: Sfx1Module[] = [
  // ── cups, bowls and spoons ──────────────────────────────────────────────
  scene('kitchen', 'cup-on-saucer', 'Cup set on a saucer', 0.5, 'cup, saucer, coffee, tea, china, cafe', 1.8, (s) => {
    const cup = body(1480, CUP, FULL)
    const saucer = body(1130, DISH, [11, 0.003])
    for (const [t, g] of [[0.008, 1], [0.052, 0.34], [0.079, 0.2], [0.096, 0.1]] as const) {
      clink(s, t, 0.7 * g, cup)
      clink(s, t, 0.6 * g, saucer)
      s.thump(t, 0.5 * g, 190, 150, 0.018)
    }
  }),
  scene('kitchen', 'cup-on-cardboard', 'Cup set on a box', 0.5, 'cup, mug, cardboard, parcel, box, tap', 5, (s) => {
    // the lid of the box is a drum of paper: low, hollow and gone at once
    s.thump(0.006, 0.3, 160, 128, 0.018)
    s.blow(0.006, 1.3, [[172, 0.7, 0.02], [298, 1.3, 0.018], [455, 1.3, 0.014], [720, 1, 0.01]], 0.0006)
    s.puff(0.006, 1.5, 520, 0.6, 0.012, 0.001)
    s.blow(0.006, 0.5, body(1520, CUP, [17, 0.0033]), 0.00015)
    s.blow(0.058, 0.35, [[178, 0.8, 0.026], [310, 0.9, 0.018], [1520, 0.25, 0.036]], 0.0008)
  }),
  scene('kitchen', 'mug-set-down', 'Mug set down', 0.42, 'mug, stoneware, pottery, table, cup, clunk', 2.9, (s) => {
    // thick, porous stoneware on a table top: the wood speaks first, the clay is dull
    const mug = body(910, [1, 1.06, 2.42, 4.1], [34, 0.009])
    const table = body(158, BOARD, WOOD)
    for (const [t, g] of [[0.006, 1], [0.041, 0.24]] as const) {
      s.blow(t, 1.2 * g, table, 0.0007)
      s.thump(t, 0.4 * g, 150, 118, 0.018)
      s.blow(t, 1.25 * g, mug, 0.00025)
      s.puff(t, 0.4 * g, 1300, 0.7, 0.004)
    }
  }),
  scene('kitchen', 'cup-slides-counter', 'Cup slides on a counter', 0.9, 'cup, slide, counter, bar, coffee, push', 1.7, (s) => {
    const speed = (t: number) => ramp(t, 0, 0.035) * (1 - ramp(t, 0.12, 0.84)) ** 0.8
    // the rough foot ring on varnished wood: the counter speaks low, the cup hardly
    s.air(0, 0.75, 0.88, (t) => 260 + 210 * speed(t), 1, (t) => speed(t) ** 1.2)
    s.air(0, 0.3, 0.88, (t) => 900 + 700 * speed(t), 0.8, (t) => speed(t) ** 1.6)
    s.creak(0, 0.34, 0.88, (t) => 90 + 190 * speed(t), 0.7, [[205, 1, 0.012], [390, 0.9, 0.009], [760, 0.6, 0.006], [1480, 0.35, 0.008]], (t) => speed(t) ** 1.2)
  }),
  scene('kitchen', 'teacups-clink', 'Teacups touch', 0.55, 'tea, cups, cheers, china, clink, friends', 1.6, (s) => {
    clink(s, 0.005, 0.8, body(1610, CUP, [6, 0.0021]), 0.14)
    clink(s, 0.005, 0.7, body(1835, CUP, [6, 0.0021]), 0.14)
    s.blow(0.005, 0.4, [[640, 1, 0.018], [980, 0.7, 0.014]], 0.0004)
    slosh(s, 0.03, 0.03, 0.25, 420)
  }),
  scene('kitchen', 'china-cups-clatter', 'China cups clatter', 0.9, 'cups, china, clatter, slip, dishes, stack', 1.9, (s) => {
    const cups = [1690, 1840, 1985, 2170, 2390]
    const at = [0.006, 0.071, 0.113, 0.178, 0.209, 0.262, 0.291, 0.35, 0.377, 0.428, 0.495, 0.531, 0.612, 0.684]
    at.forEach((t, k) => {
      const g = s.rand(0.45, 1) * (k ? 1 - 0.8 * t : 1)
      const one = Math.floor(s.rand(0, 5))
      const two = (one + 1 + Math.floor(s.rand(0, 4))) % 5
      clink(s, t, 0.7 * g, body(cups[one]!, CUP, [12, 0.0028]))
      clink(s, t, 0.6 * g, body(cups[two]!, CUP, [16, 0.003]))
      s.blow(t, 0.35 * g, [[s.rand(560, 760), 1, 0.012]], 0.0004)
    })
  }),
  scene('kitchen', 'china-cups-stacked', 'China cups stacked', 0.6, 'cups, china, stack, dishes, tidy, washing up', 1.9, (s) => {
    for (let k = 0; k < 5; k++) {
      const at = 0.006 + 0.106 * k + (k ? s.rand(-0.007, 0.007) : 0)
      // each cup sits a little higher in the one below, so less of its wall is free
      const f = 1180 * 1.075 ** k
      const g = s.rand(0.8, 1)
      for (const [late, part] of [[0, 1], [s.rand(0.012, 0.019), 0.45]] as const) {
        clink(s, at + late, 0.8 * g * part, body(f, CUP, HELD), 0.16)
        s.blow(at + late, 0.75 * g * part, [[f * 0.44, 1, 0.014], [f * 0.68, 0.8, 0.011]], 0.0003)
      }
    }
  }),
  scene('kitchen', 'crockery-rattle', 'Crockery rattles', 1.6, 'dishes, plates, shelf, earthquake, shake, china', 1.9, (s) => {
    const things = [body(1240, CUP, [20, 0.004]), body(1720, DISH, [18, 0.0035]), body(1905, DISH, [18, 0.0035]), body(2260, DISH, [20, 0.0035])]
    const shake = (t: number) => Math.exp(-1.5 * t) * (1 - ramp(t, 1.25, 1.58))
    // the shelf goes to and fro some eleven times a second; at each turn a few things meet
    for (let k = 0; k < 17; k++) {
      const turn = 0.006 + k * 0.088 + (k ? s.rand(-0.016, 0.016) : 0)
      const count = k ? 1 + Math.floor(s.rand(0, 3.9)) : 2
      for (let j = 0; j < count; j++) {
        const t = turn + (j ? s.rand(0.004, 0.05) : 0)
        const g = shake(t) * s.rand(0.35, 1)
        clink(s, t, g, things[Math.floor(s.rand(0, 4))]!)
      }
      s.blow(turn, 0.5 * shake(turn), body(165, BOARD, WOOD), 0.001)
    }
  }),
  scene('kitchen', 'spoon-stirring-cup', 'Stirring a cup', 2.7, 'spoon, stir, coffee, tea, cup, clink', 1.8, (s) => {
    const cup = body(1560, CUP, FULL)
    const spoon = body(2750, [1, 2.76, 5.4], [40, 0.003])
    const turn = (t: number) => Math.sin(TAU * 2.25 * t)
    const stir = hold(2.65, 0.05, 0.3)
    s.air(0, 0.075, 2.68, (t) => 520 + 160 * turn(t), 1.1, (t) => stir(t) * (0.7 + 0.3 * turn(t)))
    for (let k = 0; k < 6; k++) {
      const at = 0.008 + k * 0.442 + (k ? s.rand(-0.02, 0.02) : 0)
      const g = s.rand(0.7, 1)
      clink(s, at, 0.8 * g, cup, 0.2)
      s.blow(at, 0.3 * g, spoon, 0.00006)
      // the spoon springs back and touches again, then runs along the wall
      const again = at + s.rand(0.05, 0.085)
      clink(s, again, 0.36 * g, cup, 0.2)
      s.creak(again, 0.035 * g, 0.12, () => 240, 0.8, [[1560, 1, 0.01], [3700, 0.8, 0.006]], swell(0.12))
      slosh(s, at + 0.1, 0.05, 0.26, 460)
    }
  }),
  scene('kitchen', 'spoon-in-soup-bowl', 'Spoon in a soup bowl', 0.5, 'spoon, soup, bowl, eat, clink, dinner', 1.7, (s) => {
    const bowl = body(1010, DISH, [26, 0.0055])
    clink(s, 0.008, 0.9, bowl, 0.1)
    s.blow(0.008, 0.22, body(2150, [1, 2.76], [45, 0.004]), 0.0001)
    s.thump(0.008, 0.3, 210, 170, 0.014)
    clink(s, 0.041, 0.22, bowl, 0.1)
    slosh(s, 0.02, 0.085, 0.34, 430)
  }),
  scene('kitchen', 'chopsticks-stir-bowl', 'Chopsticks beat an egg', 2, 'chopsticks, egg, bowl, stir, beat, cooking', 1.9, (s) => {
    const bowl = body(905, CUP, [24, 0.006])
    for (let k = 0; k < 8; k++) {
      const at = 0.008 + k * 0.243 + (k ? s.rand(-0.012, 0.012) : 0)
      const g = s.rand(0.7, 1)
      // two sticks held together strike a moment apart: wood on glaze
      for (const [late, part] of [[0, 1], [s.rand(0.009, 0.02), 0.6]] as const) {
        s.blow(at + late, 0.75 * g * part, bowl, 0.00022)
        s.blow(at + late, 1.1 * g * part, [[1180, 1, 0.006], [2240, 0.9, 0.004], [3650, 0.6, 0.003]], 0.0001, s.rand(0.96, 1.05))
      }
      slosh(s, at + 0.03, 0.2, 0.19, 480)
    }
  }),
  scene('kitchen', 'silver-cover-down', 'Silver cover set down', 0.9, 'dome, cloche, silver, tray, restaurant, serve', 1.6, (s) => {
    // a thin dome: near pairs beat slowly
    const dome: Mode[] = [[1140, 0.7, 0.2], [1149, 0.6, 0.18], [2390, 1, 0.16], [2404, 0.7, 0.15], [3980, 0.7, 0.1], [5710, 0.45, 0.07], [7900, 0.2, 0.04]]
    const tray: Mode[] = [[410, 0.8, 0.035], [735, 0.8, 0.045], [1290, 0.6, 0.04], [2050, 0.4, 0.03]]
    for (const [t, g] of [[0.006, 1], [0.061, 0.32], [0.093, 0.15]] as const) {
      clink(s, t, 0.7 * g, dome, 0.15)
      s.blow(t, 0.75 * g, tray, 0.0002)
    }
  }),
  // ── grains and pieces ───────────────────────────────────────────────────
  scene('kitchen', 'coffee-beans-poured', 'Coffee beans poured', 2.2, 'coffee, beans, pour, hopper, grinder, rattle', 2.4, (s) => {
    const hopper = body(610, [1, 1.58, 2.67, 4.3], PLASTIC, 0.1)
    const bean = (t: number, g: number) => {
      const full = ramp(t, 0.1, 1.6)
      s.blow(t, 0.2 * g * (1 - 0.85 * full), hopper, 0.0001, s.rand(0.85, 1.25))
      // the bean itself, hard and hollow; on other beans only this is left
      const f = s.rand(3300, 6800) * (1 - 0.7 * full)
      s.blow(t, 1.1 * g, [[f, 1, 0.0016], [f * 1.7, 0.7, 0.001]], 0.00005)
    }
    bean(0.004, 1)
    s.scatter(0.01, 1.72, (t) => 330 * ramp(t, -0.08, 0.12) * (1 - ramp(t, 1.2, 1.72)) + 6, (t) => bean(t, 0.2 + 0.8 * s.rand(0, 1) ** 2))
    for (const [t, g] of [[1.78, 0.6], [1.86, 0.45], [1.99, 0.5], [2.09, 0.3]] as const) bean(t, g)
  }),
  scene('kitchen', 'coffee-beans-tumbling-loop', 'Coffee beans roasting', 4, 'coffee, beans, roaster, drum, tumble, rattle, loop', 2, (s) => {
    const lift = s.flutter(2.2, 0.22)
    s.bed(0.24, 105, 1.3, s.flutter(3, 0.2))
    s.bed(0.1, 320, 1.2, lift)
    s.tone(0, 0.05, 4, () => 58, () => 1, [1, 0.6, 0.3])
    const drum: Mode[] = [[610, 1, 0.012], [1130, 0.8, 0.01], [1890, 0.6, 0.007]]
    s.scatter(0, 4, () => 300, (t) => {
      const g = lift(t) * (0.15 + 0.85 * s.rand(0, 1) ** 3)
      const f = s.rand(2100, 5000)
      s.blow(t, 1.3 * g, [[f, 1, 0.0016], [f * 1.7, 0.6, 0.001]], 0.00005)
      s.blow(t, 0.28 * g, drum, 0.00015, s.rand(0.9, 1.15))
    })
  }),
  scene('kitchen', 'coffee-grinder-loop', 'Coffee grinder', 5, 'coffee, grinder, beans, burr, motor, cafe, loop', 2, (s) => {
    // whole turns in the loop: motor hum, the gear's whine leaning with the load
    s.tone(0, 0.2, 5, () => 100, () => 1, [1, 0.8, 0.5, 0.55, 0.25, 0.3, 0.12, 0.15])
    const load = (t: number) => 1 + 0.012 * Math.sin((TAU * 7 * t) / 5) + 0.008 * Math.sin((TAU * 17 * t) / 5)
    s.tone(0, 0.1, 5, (t) => 468 * load(t), () => 1, [1, 0.5, 0.35, 0.15])
    const bite = s.flutter(9, 0.4)
    s.bed(0.34, 1500, 0.6, bite)
    s.bed(0.13, 4300, 0.8, bite)
    // beans caught between the burrs
    s.scatter(0, 5, () => 170, (t) => {
      const size = s.rand(0, 1) ** 3
      s.puff(t, bite(t) * (0.25 + 1.5 * size), s.rand(2200, 5200) * (1 - 0.6 * size), 1.4, 0.0012 + 0.005 * size, 0.0003)
    })
  }),
  scene('kitchen', 'dry-food-into-pan', 'Dry pasta into a pan', 0.5, 'pasta, rice, pan, pour, rattle, cooking', 2.3, (s) => {
    const pan: Mode[] = [[880, 0.6, 0.035], [1630, 0.8, 0.032], [2740, 1, 0.026], [4150, 0.9, 0.02], [6100, 0.6, 0.013]]
    const piece = (t: number, g: number) => {
      s.blow(t, 0.55 * g, pan, 0.00005, s.rand(0.94, 1.07))
      s.blow(t, 1.4 * g, [[s.rand(3200, 7200), 1, 0.0014]], 0.00004)
    }
    piece(0.004, 1)
    s.scatter(0.006, 0.42, (t) => 430 * Math.exp(-t / 0.13), (t) => piece(t, (0.2 + 0.8 * s.rand(0, 1) ** 2) * Math.exp(-t / 0.3)))
  }),
  scene('kitchen', 'chickpeas-into-jar', 'Chickpeas into a jar', 1, 'chickpeas, beans, jar, glass, fill, cooking', 2.1, (s) => {
    const jar = body(1180, CUP, [22, 0.004])
    const pea = (t: number, g: number) => {
      const fill = ramp(t, 0.05, 0.75)
      // glass under the first, peas under the last; the air above gets shorter
      s.blow(t, 0.75 * g * (1 - 0.92 * fill), jar, 0.0003, s.rand(0.97, 1.03))
      s.blow(t, 0.55 * g, [[560 + 260 * fill, 1, 0.011]], 0.0007)
      s.puff(t, (0.5 + 0.3 * fill) * g, s.rand(600, 1000) * (1 - 0.35 * fill), 0.9, 0.0045, 0.0007)
    }
    pea(0.006, 1)
    s.scatter(0.03, 0.8, (t) => 52 * (1 - ramp(t, 0.5, 0.85)) + 3, (t) => pea(t, s.rand(0.35, 1)))
    pea(0.87, 0.5)
  }),
  scene('kitchen', 'salad-jar-shaken', 'Salad jar shaken', 2.1, 'jar, shake, salad, dressing, mix, lunch', 2.1, (s) => {
    const glass = body(690, [1, 1.62, 2.36, 4.3], [45, 0.009])
    const lid: Mode[] = [[930, 1, 0.012], [1720, 0.9, 0.01], [2900, 0.6, 0.007]]
    for (let k = 0; k < 8; k++) {
      const at = 0.008 + k * 0.25 + (k ? s.rand(-0.01, 0.01) : 0)
      const g = s.rand(0.8, 1)
      for (let j = 0; j < 7; j++) {
        const t = at + (j ? s.rand(0.002, 0.06) : 0)
        const p = g * (j ? s.rand(0.2, 0.65) : 1)
        s.blow(t, 0.7 * p, k % 2 ? lid : glass, 0.0006, s.rand(0.95, 1.06))
        s.puff(t, 0.75 * p, s.rand(420, 900), 0.8, 0.009, 0.0015)
      }
      s.thump(at, 0.5 * g, 170, 120, 0.02)
      slosh(s, at + 0.03, 0.36, 0.2, 620)
    }
  }),
  scene('kitchen', 'flour-sieve-tapped', 'Flour sieve tapped', 1.7, 'flour, sieve, sift, baking, tap, icing sugar', 2, (s) => {
    const rim: Mode[] = [[390, 0.9, 0.024], [910, 1, 0.026], [1640, 0.8, 0.02], [2580, 0.6, 0.015], [3900, 0.35, 0.01]]
    for (let k = 0; k < 6; k++) {
      const at = 0.006 + k * 0.27 + (k ? s.rand(-0.008, 0.008) : 0)
      const g = s.rand(0.8, 1)
      s.blow(at, 0.8 * g, rim, 0.0004)
      s.puff(at, 0.55 * g, 420, 0.8, 0.008, 0.0015)
      // the mesh shivers, and the flour runs through it
      s.creak(at + 0.004, 0.14 * g, 0.09, (t) => 520 - 1500 * t, 0.7, [[2900, 1, 0.004], [4700, 0.9, 0.003]], (t) => Math.exp(-t / 0.028))
      s.air(at + 0.01, 0.2 * g, 0.17, 5600, 0.6, swell(0.17, 0.5))
    }
  }),
  // ── crusts, tin and scrapes ─────────────────────────────────────────────
  scene('kitchen', 'pizza-wheel-cut', 'Pizza cut with a wheel', 0.7, 'pizza, cutter, wheel, slice, crust, crispy', 2.2, (s) => {
    const roll = hold(0.66, 0.02, 0.12)
    s.air(0, 0.4, 0.68, 240, 1.1, roll)
    s.creak(0, 0.22, 0.66, (t) => 95 + 60 * Math.sin((Math.PI * t) / 0.66), 0.7, [[230, 1, 0.014], [470, 0.8, 0.01], [980, 0.5, 0.006]], roll)
    // through the thick rim, over the thin middle, through the rim again
    const crust = line([0, 900], [0.1, 760], [0.16, 260], [0.44, 280], [0.5, 800], [0.6, 700], [0.66, 60])
    const force = line([0, 1], [0.1, 0.9], [0.18, 0.5], [0.44, 0.5], [0.5, 1], [0.6, 0.8], [0.66, 0.3])
    s.puff(0.005, 0.9, 1500, 1, 0.005)
    for (let k = 0; k < 11; k++) cracks(s, 0.06 * k + 0.004, 0.06 * k + 0.064, 1.7 * force(0.06 * k + 0.03), crust, [1100, 5200])
  }),
  scene('kitchen', 'bread-crust-crack', 'Fresh bread broken', 1.2, 'bread, loaf, crust, crackle, bakery, crispy', 2.3, (s) => {
    // a crust gives way in jumps, each a small avalanche
    s.puff(0.005, 1.1, 1100, 0.9, 0.007)
    for (const [t, long, g] of [[0.004, 0.12, 1], [0.13, 0.08, 0.6], [0.23, 0.13, 0.95], [0.38, 0.09, 0.55], [0.49, 0.12, 0.7], [0.65, 0.1, 0.35], [0.8, 0.12, 0.2]] as const)
      cracks(s, t, t + long, 1.7 * g, (u) => 1500 * Math.exp((-2.6 * (u - t)) / long), [1100, 7600])
    // the crumb pulls apart: soft, damp fibres
    s.air(0.22, 0.14, 0.92, glide(620, 950, 0.9), 0.8, swell(0.92, 0.9))
    s.creak(0.3, 0.12, 0.8, (t) => 160 - 70 * t, 0.9, [[520, 1, 0.004], [1050, 0.8, 0.003], [1900, 0.4, 0.002]], swell(0.8, 0.8))
  }),
  scene('kitchen', 'knife-on-toast', 'Butter on toast', 0.9, 'toast, butter, knife, spread, breakfast, scrape', 1.8, (s) => {
    const stroke = (t: number) => ramp(t, 0, 0.05) * (1 - 0.35 * ramp(t, 0.2, 0.6)) * (1 - ramp(t, 0.66, 0.86))
    // the blade jumps from pore to pore of a dry, hollow slice
    const slice: Mode[] = [[780, 0.7, 0.003], [1750, 1, 0.0022], [3100, 0.9, 0.0016], [5200, 0.5, 0.0012]]
    s.creak(0, 0.55, 0.88, (t) => 620 + 260 * Math.sin((Math.PI * t) / 0.88), 0.95, slice, stroke)
    s.air(0, 0.3, 0.88, glide(2300, 3300, 0.8), 0.7, stroke)
    s.creak(0, 0.05, 0.88, () => 310, 0.9, [[2680, 1, 0.012], [5150, 0.7, 0.008]], stroke)
    cracks(s, 0.01, 0.8, 0.9, () => 90, [1300, 4500])
  }),
  scene('kitchen', 'sardine-tin-lid', 'Sardine tin opened', 1.8, 'tin, sardines, can, lid, key, metal, peel', 2, (s) => {
    // three turns of the key; the tin tears in small jumps and its lid groans as it curls
    const turns = (t: number) => 0.35 + 0.65 * Math.abs(Math.sin((Math.PI * (t + 0.18)) / 0.6)) ** 0.8
    const pull = (t: number) => turns(t) * ramp(t, 0, 0.03) * (1 - ramp(t, 1.62, 1.78))
    const sheet: Mode[] = [[640, 0.8, 0.012], [1270, 1, 0.014], [2130, 0.9, 0.011], [3380, 0.8, 0.008], [5100, 0.5, 0.005]]
    s.creak(0, 0.42, 1.78, (t) => 55 + 120 * pull(t), 0.75, sheet, pull)
    s.creak(0, 0.2, 1.78, (t) => 250 + 170 * pull(t) + 60 * t, 0.12, [[820, 1, 0.01], [1540, 0.9, 0.01], [2650, 0.5, 0.006]], (t) => pull(t) ** 2)
    s.air(0, 0.16, 1.78, 4300, 0.7, (t) => pull(t) ** 1.5)
    s.scatter(0.02, 1.68, (t) => 34 * pull(t), (t) => s.blow(t, s.rand(0.3, 0.9) * pull(t), sheet, 0.0001, s.rand(0.92, 1.12)))
  }),
  // ── soft and wet ────────────────────────────────────────────────────────
  scene('kitchen', 'batter-in-pan', 'Batter into a pan', 0.5, 'batter, pancake, pan, ladle, plop, cooking', 1.9, (s) => {
    s.thump(0.005, 0.75, 165, 105, 0.026, 0.004)
    s.puff(0.005, 1.1, 480, 0.8, 0.022, 0.004)
    s.puff(0.007, 0.35, 980, 0.8, 0.012, 0.003)
    s.blow(0.006, 0.3, [[340, 1, 0.022], [760, 0.7, 0.014]], 0.001)
    // it runs outwards, slower and slower
    s.air(0.02, 0.3, 0.42, glide(780, 330, 0.3), 1, hit(0.02, 0.09))
    s.scatter(0.04, 0.3, () => 45, (t) => s.puff(t, 0.35 * Math.exp(-t / 0.12), s.rand(500, 1500), 2.2, 0.005, 0.001))
  }),
  scene('kitchen', 'pancake-into-pan', 'Pancake lands in a pan', 0.8, 'pancake, flip, pan, toss, sizzle, breakfast', 2, (s) => {
    s.thump(0.004, 0.7, 175, 110, 0.022)
    s.puff(0.004, 1.2, 780, 0.7, 0.014, 0.0015)
    s.puff(0.004, 0.7, 2100, 0.8, 0.007)
    s.blow(0.005, 0.5, [[415, 1, 0.04], [890, 0.8, 0.032], [1540, 0.6, 0.022]], 0.0004)
    // the raw side meets the fat
    const fry = (t: number) => ramp(t, 0, 0.05) * Math.exp(-t / 0.24)
    s.air(0.012, 0.3, 0.78, 5000, 0.6, fry)
    s.scatter(0.015, 0.76, (t) => 480 * Math.exp(-t / 0.4), (t) => {
      const size = s.rand(0, 1) ** 4
      s.puff(t, (0.25 + size) * fry(t - 0.012), s.rand(2700, 7600) * (1 - 0.45 * size), 1.4, 0.0005 + 0.002 * size, 0.0002)
    })
  }),
  scene('kitchen', 'dough-slap', 'Dough slapped down', 0.6, 'dough, bread, knead, bakery, table, slap', 2.9, (s) => {
    s.thump(0.004, 0.65, 105, 78, 0.028, 0.003)
    s.blow(0.005, 0.8, body(138, BOARD, WOOD), 0.0014)
    s.puff(0.004, 1.2, 170, 0.6, 0.034, 0.003)
    s.puff(0.004, 1.7, 420, 0.7, 0.026, 0.002)
    s.puff(0.005, 1, 1050, 0.7, 0.013, 0.0015)
    // flour is blown out from under it; the folded edge settles and sticks
    s.air(0.008, 0.16, 0.2, 3400, 0.6, hit(0.008, 0.04))
    s.air(0.07, 0.24, 0.3, glide(420, 260, 0.3), 1, swell(0.3, 0.5))
    s.scatter(0.12, 0.36, () => 60, (t) => s.puff(t, 0.13, s.rand(700, 1900), 2, 0.003, 0.0006))
  }),
  scene('kitchen', 'noodle-slurp', 'Noodles slurped', 0.9, 'noodles, ramen, slurp, soup, eat, mouth', 1.7, (s) => {
    const suck = line([0, 0], [0.03, 0.55], [0.3, 0.8], [0.66, 1], [0.74, 0.9], [0.78, 0])
    const mouth = line([0, 900], [0.35, 1150], [0.6, 1700], [0.77, 2700])
    // air drawn in past wet lips, which the broth shuts and opens some thirty times a second
    const flaps = Array.from({ length: 40 }, () => s.rand(0.15, 1))
    const lips = (t: number) => {
      const beat = 27 * t + 14 * t * t
      const k = Math.floor(beat)
      return suck(t) * (0.25 + 0.75 * flaps[k % 40]! * Math.sin(Math.PI * (beat - k)) ** 1.5)
    }
    s.air(0, 0.9, 0.8, mouth, 3.2, lips)
    s.air(0, 0.42, 0.8, (t) => 2.4 * mouth(t), 2.2, lips)
    s.air(0, 0.2, 0.8, 480, 1.2, lips)
    s.scatter(0.03, 0.74, () => 60, (t) => {
      const f = mouth(t) * s.rand(0.5, 1.1)
      s.bubble(t, 0.3 * suck(t) * s.rand(0.3, 1), f, 5 / f)
    })
    // the end of the noodle goes in
    s.puff(0.782, 0.9, 1900, 1.3, 0.007, 0.001)
  }),
  // ── appliances ──────────────────────────────────────────────────────────
  scene('kitchen', 'microwave-running-loop', 'Microwave running', 6, 'microwave, oven, hum, heating, kitchen, loop', 1.4, (s) => {
    // the transformer at twice the mains and its multiples, and the fan beside it
    s.tone(0, 0.36, 6, () => 100, () => 1, [1, 0.55, 0.6, 0.4, 0.2, 0.28, 0.1, 0.12, 0.05, 0.08])
    s.tone(0, 0.07, 6, () => 281, () => 1, [1, 0.4])
    s.bed(0.3, 420, 0.6)
    s.bed(0.13, 1700, 0.5)
    // the plate rolls round on three small wheels
    s.bed(0.09, 760, 2, s.flutter(1.2, 0.7))
  }),
  scene('kitchen', 'fridge-door-opens', 'Fridge door opened', 0.8, 'fridge, refrigerator, door, open, bottles, kitchen', 2, (s) => {
    // the magnets let go along the seal, then air rushes in behind the door
    s.creak(0, 0.4, 0.09, (t) => 130 + 1500 * t, 0.5, [[310, 1, 0.007], [640, 0.8, 0.005], [1300, 0.4, 0.003]], swell(0.09, 1.3))
    s.air(0, 0.6, 0.12, glide(330, 850, 0.1), 1.2, swell(0.12, 1.3))
    s.thump(0.07, 1.1, 118, 84, 0.034, 0.004)
    s.puff(0.07, 0.85, 520, 0.8, 0.016, 0.003)
    s.air(0.08, 0.24, 0.45, glide(900, 420, 0.4), 0.7, hit(0.03, 0.11))
    const bottles = [body(1420, CUP, [22, 0.004]), body(1730, CUP, [22, 0.004])]
    for (const [t, g] of [[0.31, 1], [0.352, 0.4], [0.381, 0.25]] as const)
      for (const bottle of bottles) clink(s, t, 0.34 * g, bottle, 0.15)
  }),
]
