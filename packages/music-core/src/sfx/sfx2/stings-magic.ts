// SPDX-License-Identifier: Apache-2.0
/** Stings: eerie, magic and fantasy sounds. */
import { hit, shape, svf, swell } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Module } from '../sfx1/types'
import { TAU, glide, harmonics, held, midi, sound, type Mode } from './stings-kit'

export const magic: Sfx1Module[] = [
  // a sung "oo" with no breath to stop for: two formants, much air and a long stone room
  sound(
    'ghost-moan',
    'Ghost moan',
    'ghost',
    'cartoon',
    3.4,
    'ghost, spooky, halloween, haunted, moan',
    (k) => {
      const sway = k.wander(0.6, 2)
      const arch = swell(3, 0.75)
      const line = (t: number) =>
        215 * 2 ** (0.75 * arch(t) + 0.03 * sway(t) + 0.025 * Math.sin(TAU * 4.6 * t))
      const on = held(2.9, 0.5, 1.1)
      const x = k.tone(k.s, line, on, harmonics(18, 1.1))
      k.add(
        x,
        k.tone(k.s, (t) => line(Math.max(0, t - 0.16)) * 0.753, on, harmonics(18, 1.1)),
        0,
        0.5,
      )
      const throat = (t: number) => 330 + 190 * arch(t)
      const out = svf(x, k.sr, 'band', throat, 4)
      k.add(
        out,
        svf(x, k.sr, 'band', (t) => 2.35 * throat(t), 7),
        0,
        0.4,
      )
      k.add(
        out,
        k.hiss(k.s, 'band', (t) => 2.35 * throat(t), 5, on),
        0,
        0.5,
      )
      return k.room(out, 0.7, 3, 2500)
    },
  ),
  // board against nail: it sticks and slips, first slowly, then nearly at a pitch
  sound(
    'creaking-floor',
    'Creaking floor',
    'creakflr',
    'objects',
    2,
    'creak, floor, wood, haunted, step',
    (k) => {
      const out = k.buf()
      for (const [at, s, lo, hi] of [
        [0, 1.05, 22, 95],
        [1.22, 0.55, 70, 30],
      ] as const) {
        const load = k.wander(4, 9)
        const pace = glide(lo, hi, s)
        const x = k.slips(s, (t) => pace(t) * (1 + 0.18 * load(t)), 0.12)
        const wood = k.resonate(x, [
          [290, 9, 0.7],
          [540, 14, 1],
          [930, 18, 0.9],
          [1480, 16, 0.6],
          [2350, 10, 0.3],
        ])
        k.add(out, shape(wood, k.sr, held(s, 0.12, 0.12)), at)
      }
      return k.room(out, 0.2, 0.8, 2800)
    },
  ),
  // openings and side passages are pipes: narrow resonances that swell as the draught shifts
  sound(
    'cave-wind-loop',
    'Cave wind loop',
    'cavewind',
    'ambience',
    9,
    'cave, wind, dark, spooky, dungeon',
    (k) => {
      const long = k.s + LOOP_FADE
      const out = k.hiss(long, 'low', 170, 0.7, () => 0.9)
      for (const [f, q, g] of [
        [196, 11, 1],
        [327, 15, 0.9],
        [540, 17, 0.55],
        [905, 14, 0.22],
      ] as const) {
        const gust = k.wander(0.1, 0.45)
        const bend = k.wander(0.1, 0.3)
        const pipe = k.hiss(
          long,
          'band',
          (t) => f * (1 + 0.09 * bend(t)),
          q,
          (t) => Math.max(0, 0.5 + 0.45 * gust(t)) ** 1.5,
        )
        k.add(out, pipe, 0, 2 * g)
      }
      const loop = seamless(out, k.sr, k.s)
      for (const [at, f] of [
        [1.7, 1240],
        [4.9, 980],
        [7.4, 1410],
      ] as const)
        k.around(loop, k.bubble(f, 0.5), at, 0.35)
      return k.room(loop, 0.45, 2.6, 2600, true)
    },
  ),
  // steel comb teeth, some bent out of tune, on a cylinder that runs down and jams on one pin
  sound(
    'broken-music-box',
    'Broken music box',
    'musicbox',
    'objects',
    3.5,
    'music box, creepy, broken, childhood, toy',
    (k) => {
      const out = k.buf()
      const bent = [0, 0, -0.45, 0, 0.3, 0, -0.6, 0, 0.08, -0.12]
      let at = 0
      for (const [i, note] of [88, 83, 86, 81, 84, 79, 83, 76, 76, 76].entries()) {
        const tooth = k.modes(1.5, midi(note + bent[i]!), [
          [1, 1, 0.42],
          [1.004, 0.4, 0.4],
          [2.9, 0.06, 0.12],
          [6.27, 0.12, 0.05],
        ])
        k.add(out, tooth, at, i > 7 ? 0.55 : 0.85)
        k.add(
          out,
          k.modes(0.04, 3300, [
            [1, 1, 0.003],
            [1.6, 0.6, 0.002],
          ]),
          at + 0.004,
          0.25,
        )
        // the governor's gear ticks between the notes
        const gap = i < 7 ? 0.2 * 1.09 ** i : 0.42 + 0.1 * (i - 7)
        for (let j = 1; j < 4; j++)
          k.add(out, k.hiss(0.02, 'band', 2700, 2, hit(0.0004, 0.002)), at + (gap * j) / 4, 0.09)
        at += gap
      }
      return k.room(out, 0.14, 0.7, 5000)
    },
  ),
  sound(
    'spell-cast',
    'Spell cast',
    'spell',
    'cartoon',
    2.5,
    'spell, magic, wizard, cast, game',
    (k) => {
      const out = k.buf()
      const gather = (t: number) => (0.05 + Math.min(1, t / 0.75) ** 2) * held(0.8, 0.03, 0.04)(t)
      k.add(out, k.hiss(0.8, 'band', glide(350, 4200, 0.8), 3, gather), 0, 1.1)
      const climb = glide(180, 760, 0.8)
      k.add(
        out,
        k.tone(
          0.8,
          (t) => climb(t) * (1 + 0.05 * Math.sin(TAU * (9 + 14 * t) * t)),
          gather,
          [1, 0.5, 0.35, 0.2],
        ),
        0,
        0.35,
      )
      const boom = k.tone(
        0.8,
        (t) => 65 + 180 * Math.exp(-t / 0.05),
        hit(0.002, 0.16),
        [1, 0.4, 0.2],
      )
      k.add(boom, k.hiss(0.8, 'band', glide(3200, 500, 0.4), 0.7, hit(0.002, 0.13)), 0, 1.2)
      k.add(out, boom, 0.8, 0.8)
      for (let i = 0; i < 22; i++) {
        const u = i / 21
        const f = 1100 * 2 ** (2.2 * (1 - u) + k.between(-0.15, 0.15))
        k.add(out, k.bell(0.9, f, 0.5), 0.82 + 0.9 * u, 0.32 * (1 - 0.6 * u))
      }
      return k.room(out, 0.35, 1.6, 5500)
    },
  ),
  // a quick arc of tiny bells and one that stays, shimmering
  sound(
    'magic-wand',
    'Magic wand',
    'wand',
    'cartoon',
    1.7,
    'wand, fairy, magic, transform, sparkle',
    (k) => {
      const out = k.buf()
      for (let i = 0; i < 16; i++) {
        const u = i / 15
        const note = 79 + 2 * Math.round(12 * Math.sin(Math.PI * 0.62 * u))
        k.add(out, k.bell(0.5, midi(note), 0.28), 0.42 * u, 0.3 + 0.2 * u)
      }
      k.add(out, k.hiss(0.5, 'band', glide(1800, 7500, 0.45), 2.5, swell(0.5, 1.4)), 0, 0.3)
      for (const [note, g] of [
        [98, 0.7],
        [105, 0.4],
      ] as const) {
        const x = k.modes(1.2, midi(note), [
          [1, 1, 0.4],
          [1.003, 0.8, 0.4],
          [2.756, 0.15, 0.1],
        ])
        k.add(
          out,
          shape(x, k.sr, (t) => 1 + 0.45 * Math.sin(TAU * 11 * t)),
          0.46,
          g,
        )
      }
      return k.room(out, 0.25, 1.1, 7000)
    },
  ),
  // thick liquid: large slow bubbles that swell and give way, over the murmur of the boil
  sound(
    'potion-bubbling-loop',
    'Potion bubbling loop',
    'potion',
    'objects',
    6,
    'potion, cauldron, bubbling, witch, brew',
    (k) => {
      const long = k.s + LOOP_FADE
      const simmer = k.wander(0.3, 1.5)
      const murmur = k.hiss(long, 'low', 420, 0.8, (t) => 0.26 * (1 + 0.4 * simmer(t)))
      const out = seamless(
        k.add(
          murmur,
          k.hiss(long, 'band', 1900, 0.8, () => 0.012),
        ),
        k.sr,
        k.s,
      )
      for (let i = 0; i < 62; i++) {
        const f = 130 * 2 ** (2.3 * k.rng.next() ** 1.3)
        // none starts close to the join, where it would sound like a step
        const at = 0.06 + (k.s - 0.16) * ((i + k.rng.next()) / 62)
        k.around(out, k.bubble(f, k.between(0.4, 1)), at, k.between(0.3, 1) * (200 / f) ** 0.3)
      }
      // one large bubble rings across the join
      k.around(out, k.bubble(95, 0.8), k.s - 0.07, 0.9)
      for (let i = 0; i < 110; i++)
        k.around(
          out,
          k.bubble(k.between(600, 1700), 0.4),
          0.06 + (k.s - 0.08) * k.rng.next(),
          0.12 * k.between(0.3, 1),
        )
      return k.room(out, 0.2, 0.7, 2500, true)
    },
  ),
  // a turning drone: stacked fifths whose filters go round once every two and four seconds
  sound(
    'portal-loop',
    'Portal loop',
    'portal',
    'ambience',
    8,
    'portal, gateway, magic, energy, teleport',
    (k) => {
      const long = k.s + LOOP_FADE
      const round = (seconds: number, phase: number) => (t: number) =>
        0.5 + 0.5 * Math.sin((TAU * t) / seconds + phase)
      const out = k.buf(long)
      // every pitch makes a whole number of cycles in 8 s
      for (const [f, seconds, phase] of [
        [55, 4, 0],
        [55.25, 2, 1],
        [82.5, 4, 2.4],
        [110.25, 8, 4],
        [165.5, 2, 5],
      ] as const) {
        const saw = k.tone(long, f, () => 1, harmonics(40, 0.8))
        const turn = round(seconds, phase)
        k.add(
          out,
          svf(saw, k.sr, 'band', (t) => 260 * 9 ** turn(t), 3.5),
          0,
          0.5,
        )
      }
      k.add(
        out,
        k.tone(long, 55, () => 0.5, [1, 0.5]),
      )
      const swirl = round(2, 0.7)
      k.add(
        out,
        k.hiss(
          long,
          'band',
          (t) => 700 * 6 ** swirl(t),
          4,
          (t) => 0.25 + 0.5 * swirl(t),
        ),
        0,
        0.7,
      )
      return k.room(seamless(out, k.sr, k.s), 0.35, 1.8, 4500, true)
    },
  ),
  // many tiny bells falling and thinning out, each too short to name its note
  sound(
    'fairy-dust',
    'Fairy dust',
    'fairydst',
    'cartoon',
    2.8,
    'fairy, dust, glitter, twinkle, pixie',
    (k) => {
      const out = k.buf()
      const scale = [0, 2, 4, 7, 9]
      for (let i = 0; i < 64; i++) {
        const u = (i / 63) ** 1.25
        const step = Math.min(14, Math.max(1, Math.round(16 * (1 - u) + k.between(-3, 3))))
        const note = 86 + 12 * Math.floor(step / 5) + scale[step % 5]!
        k.add(
          out,
          k.bell(0.6, midi(note), 0.32),
          2 * u + 0.02 * k.rng.next(),
          k.between(0.15, 0.7) * (1 - 0.6 * u),
        )
      }
      return k.room(
        k.add(out, k.hiss(2.2, 'high', 7500, 0.7, swell(2.2, 0.5)), 0, 0.035),
        0.3,
        1.4,
        8000,
      )
    },
  ),
  // a growl in a very large throat, then burning gas: low roar, flutter and crackle
  sound(
    'dragon-breath',
    'Dragon breath',
    'dragon',
    'cartoon',
    3.4,
    'dragon, fire, flame, roar, fantasy',
    (k) => {
      const out = k.buf()
      const rough = k.wander(8, 22)
      const strain = swell(1.1, 0.8)
      const growl = k.slips(1.1, (t) => 44 + 22 * strain(t) + 7 * rough(t), 0.22)
      const throat = k.resonate(growl, [
        [170, 3, 1],
        [390, 4, 1],
        [820, 5, 0.55],
        [1900, 4, 0.2],
      ])
      k.add(out, shape(throat, k.sr, held(1.1, 0.25, 0.4)), 0, 7)
      const flutter = k.wander(7, 17)
      const flame = (t: number) => held(2.7, 0.35, 1.1)(t) * (0.8 + 0.3 * flutter(t))
      const roar = k.hiss(2.7, 'low', (t) => 260 + 900 * flame(t), 0.7, flame)
      k.add(
        roar,
        k.hiss(2.7, 'band', (t) => 900 + 1300 * flame(t), 0.6, flame),
        0,
        0.4,
      )
      k.add(roar, k.hiss(2.7, 'low', 120, 0.9, flame), 0, 1.5)
      k.add(out, roar, 0.6, 1.2)
      const crackle = k.grains(2.7, (t) => 60 * flame(t) + 12, 0.0016)
      k.add(out, svf(crackle, k.sr, 'band', 2800, 0.8), 0.7, 1)
      return k.room(k.drive(out, 1.5), 0.25, 1.4, 3000)
    },
  ),
  // the blade's own modes, first rubbed by the scabbard's mouth, then free to ring
  sound(
    'sword-drawn',
    'Sword drawn',
    'sworddrw',
    'objects',
    1.5,
    'sword, unsheathe, blade, knight, battle',
    (k) => {
      const out = k.buf()
      const pull = 0.42
      const rub = k.grains(pull, (t) => 2500 + 9000 * (t / pull), 0.0004)
      const blade: [number, number, number][] = [
        [1870, 30, 0.6],
        [2790, 40, 0.8],
        [4120, 45, 1],
        [5680, 50, 1],
        [7450, 45, 0.8],
        [9900, 40, 0.5],
      ]
      const scrape = k.resonate(rub, blade)
      k.add(scrape, svf(rub, k.sr, 'band', glide(2600, 6500, pull), 1), 0, 0.5)
      const press = held(pull, 0.02, 0.015)
      k.add(
        out,
        shape(scrape, k.sr, (t) => (0.12 + 0.88 * (t / pull) ** 2) * press(t)),
        0,
        1.2,
      )
      const ring = blade.flatMap(([f, , g]): Mode[] => {
        const tau = 0.5 * (1870 / f) ** 0.6
        return [
          [f / 1870, 0.3 * g, tau],
          [(f + 2 + f / 2600) / 1870, 0.2 * g, tau],
        ]
      })
      k.add(
        out,
        shape(k.modes(1.1, 1870, ring), k.sr, (t) => Math.min(1, t / 0.004)),
        0.4,
        0.7,
      )
      return k.room(out, 0.18, 0.9, 7000)
    },
  ),
  // two blades meet, chatter and slide apart
  sound(
    'sword-clash',
    'Sword clash',
    'swordcla',
    'objects',
    1.6,
    'sword, clash, fight, metal, duel',
    (k) => {
      const out = k.buf()
      for (const [at, g] of [
        [0, 1],
        [0.021, 0.5],
        [0.05, 0.35],
      ] as const) {
        k.add(out, k.metal(1.4, 780, 11_500, 20, 0.42), at, g)
        k.add(out, k.metal(1.2, 1050, 9000, 14, 0.3), at, g * 0.7)
        k.add(out, k.hiss(0.05, 'high', 2200, 0.7, hit(0.0003, 0.005)), at, g * 0.9)
      }
      const slide = k.resonate(
        k.grains(0.3, () => 5000, 0.0004),
        [
          [3400, 30, 0.7],
          [5200, 35, 1],
          [8100, 35, 0.8],
        ],
      )
      k.add(out, shape(slide, k.sr, held(0.3, 0.08, 0.15)), 0.07, 0.5)
      return k.room(k.drive(out, 1.5), 0.2, 0.9, 6000)
    },
  ),
  // the string slaps straight, the limbs thump, the arrow's feathers hiss away
  sound(
    'bow-release',
    'Bow release',
    'bow',
    'objects',
    0.8,
    'bow, arrow, archer, shoot, medieval',
    (k) => {
      const string = k.tone(
        0.6,
        (t) => 118 * (1 + 0.5 * Math.exp(-t / 0.018)),
        hit(0.001, 0.075),
        harmonics(12, 0.7),
      )
      const out = k.add(k.buf(), string, 0, 0.6)
      k.add(
        out,
        k.modes(0.3, 230, [
          [1, 1, 0.03],
          [2.4, 0.6, 0.018],
          [4.4, 0.4, 0.01],
        ]),
        0.002,
        0.8,
      )
      k.add(out, k.hiss(0.03, 'band', 2300, 0.8, hit(0.0004, 0.004)), 0, 0.9)
      k.add(out, k.hiss(0.6, 'band', glide(3600, 1300, 0.45), 1.8, swell(0.6, 0.55)), 0.02, 0.55)
      return k.room(out, 0.08, 0.4)
    },
  ),
  // coins knocking together inside leather, dropped into a palm
  sound(
    'coin-purse',
    'Coin purse',
    'purse',
    'objects',
    1,
    'coins, purse, money, gold, loot',
    (k) => {
      const out = k.buf()
      const drop = (at: number, count: number, length: number, g: number) => {
        for (let i = 0; i < count; i++) {
          const x = k.modes(0.15, k.between(2300, 4300), [
            [1, 1, 0.022],
            [1.72, 0.7, 0.016],
            [2.6, 0.4, 0.01],
          ])
          k.add(out, x, at + length * k.rng.next() ** 1.5, g * k.between(0.2, 1))
        }
        k.add(out, k.hiss(0.15, 'low', 520, 0.8, hit(0.004, 0.03)), at, g * 1.4)
        k.add(out, k.tone(0.15, glide(170, 110, 0.08), hit(0.003, 0.03)), at, g)
      }
      drop(0.01, 20, 0.2, 0.7)
      drop(0.36, 34, 0.32, 1)
      const hold = held(0.9, 0.05, 0.3)
      k.add(out, k.hiss(k.s, 'band', 1400, 0.7, hold), 0, 0.1)
      return k.room(svf(out, k.sr, 'low', 7000), 0.06, 0.3)
    },
  ),
  // stiff parchment: a lower, slower crackle than paper, a rustle for each turn of the roll
  sound(
    'scroll-opened',
    'Scroll opened',
    'scroll',
    'objects',
    1.8,
    'scroll, parchment, map, letter, quest',
    (k) => {
      const turn = (t: number) => (0.5 + 0.5 * Math.sin(TAU * (3.1 * t - 0.2) + 0.5 * t * t)) ** 2
      const on = held(1.55, 0.05, 0.12)
      const x = k.grains(k.s, (t) => on(t) * (90 + 1500 * turn(t)), 0.0022)
      const out = k.resonate(x, [
        [640, 1.6, 0.9],
        [1450, 1.6, 1],
        [2900, 1.4, 0.55],
      ])
      k.add(
        out,
        k.hiss(
          k.s,
          'band',
          (t) => 800 + 900 * turn(t),
          0.9,
          (t) => on(t) * (0.15 + 0.85 * turn(t)),
        ),
        0,
        0.3,
      )
      k.add(out, k.drum(190, 0.018, 1), 1.52, 0.8)
      k.add(
        out,
        svf(
          k.grains(0.2, (t) => 1500 * Math.exp(-t / 0.05), 0.0015),
          k.sr,
          'band',
          2100,
          0.9,
        ),
        1.52,
        1.2,
      )
      return k.room(out, 0.08, 0.4)
    },
  ),
]
