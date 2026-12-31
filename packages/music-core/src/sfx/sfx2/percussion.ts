// SPDX-License-Identifier: Apache-2.0
/**
 * Percussion (docs/spec/sound-effects.md): single hits and short figures, drum fills and drum
 * loops, with the gongs, tuned percussion and bells of percussion-tuned.ts.
 */
import { buffer, hit, lowpass, mix, noise, shape, svf } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import {
  around,
  blend,
  hiss,
  near,
  pattern,
  place,
  press,
  ring,
  roll,
  room,
  skin,
  sound,
  takes,
  unit,
  type Hit,
} from './percussion-kit'
import {
  WOOD_BLOCK,
  bassDrum,
  block,
  bongo,
  brushTap,
  cajonBass,
  cajonSlap,
  clap,
  conga,
  cowbell,
  crash,
  djembe,
  fieldDrum,
  hat,
  kick,
  ride,
  snare,
  tabla,
  taiko,
  timpani,
  tom,
} from './percussion-strokes'
import { tuned } from './percussion-tuned'

export const percussion: Sfx1Module[] = [
  // the drum kit
  sound('kick-drum', 'Kick drum', 'kickdrum', 0.6, 'drum, bass, beat, thump', (c, s) =>
    room(c, place(c, s, [[0, kick(c), 1]]), 0.3, 0.09),
  ),
  sound('snare-drum', 'Snare drum', 'snare', 0.6, 'drum, beat, crack, hit', (c, s) =>
    room(c, place(c, s, [[0, press(snare(c), 2.4), 1]]), 0.5, 0.16),
  ),
  sound(
    'studio-clap',
    'Studio clap',
    'stuclap',
    0.6,
    'hand clap, beat, drum machine, dance',
    (c, s) => room(c, place(c, s, [[0, press(clap(c), 2.4), 1]]), 0.45, 0.2),
  ),
  sound('hi-hat-closed', 'Closed hi-hat', 'hatclose', 0.25, 'cymbal, drum, tick, beat', (c, s) =>
    press(hat(c, 0.035, s), 2.4),
  ),
  sound('hi-hat-open', 'Open hi-hat', 'hatopen', 0.95, 'cymbal, drum, sizzle, beat', (c, s) =>
    hat(c, 0.26, s),
  ),
  sound(
    'crash-cymbal',
    'Crash cymbal',
    'crashcym',
    3,
    'cymbal, drum, accent, splash, finale',
    (c, s) => crash(c, s),
  ),
  sound('ride-bell', 'Ride bell', 'ridebell', 2.4, 'cymbal, ping, drum, jazz', (c, s) =>
    ride(c, s, 0.75),
  ),
  sound('tom-high', 'High tom', 'tomhigh', 0.7, 'drum, tom-tom, beat, hit', (c, s) =>
    room(c, tom(c, 176, s), 0.45, 0.13),
  ),
  sound('tom-low', 'Floor tom', 'tomlow', 1.1, 'drum, tom-tom, deep, hit', (c, s) =>
    room(c, tom(c, 78, s), 0.6, 0.13),
  ),
  sound('brush-sweep', 'Brush sweep', 'brushswp', 1.5, 'drum, jazz, snare, swish, soft', (c, s) => {
    // wires drawn in a circle over a rough head: the hiss follows the hand's speed
    const wires = hiss(
      c,
      s,
      [1500, 0.8, 0.12, 0.01, 9, 3300, 0.8, 0.22, 0.01, 9, 6800, 0.8, 0.16, 0.01, 9],
    )
    const grain = lowpass(noise(wires.length, c.rng), c.sr, 90)
    const sweep = 1.02
    for (let i = 0; i < wires.length; i++) {
      const t = Math.min(sweep, i / c.sr)
      const speed =
        Math.sin((Math.PI * t) / sweep) ** 0.8 * (0.62 + 0.38 * Math.sin(12.3 * t - 0.9))
      wires[i] = t < sweep ? wires[i]! * speed * (1 + 3 * grain[i]!) : 0
    }
    return room(c, blend(c, [wires, 1], [brushTap(c), 0.9, sweep + 0.01]), 0.5, 0.12)
  }),

  // the orchestra's drums and drums of the world
  sound('timpani-hit', 'Timpani hit', 'timphit', 3, 'kettledrum, orchestra, drama, drum', (c, s) =>
    room(c, timpani(c, 98, s), 1.8, 0.22),
  ),
  sound(
    'timpani-roll',
    'Timpani roll',
    'timproll',
    3.5,
    'kettledrum, orchestra, tension, crescendo',
    (c, s) => {
      const strokes = takes(3, () => timpani(c, 110, 1.6))
      const grow = (t: number) => 0.12 + 0.5 * (t / 2.6) ** 2
      const hits = roll(c, 0, 2.55, (t) => 12 + t, strokes, grow)
      return room(c, place(c, s, [...hits, [2.62, strokes[0]!, 1.6]]), 1.8, 0.22)
    },
  ),
  sound(
    'concert-bass-drum',
    'Concert bass drum',
    'concbass',
    3,
    'orchestra, deep, boom, drum',
    (c, s) => room(c, bassDrum(c, s), 2.2, 0.28),
  ),
  sound('taiko', 'Taiko', 'taiko', 1.75, 'japanese, drum, epic, war, deep', (c, s) =>
    room(c, taiko(c, 84, s), 1.6, 0.3),
  ),
  sound('djembe', 'Djembe slap', 'djembe', 0.55, 'african, hand drum, slap, west africa', (c, s) =>
    room(c, place(c, s, [[0, djembe(c), 1]]), 0.4, 0.14),
  ),
  sound('tabla', 'Tabla', 'tabla', 1.6, 'indian, hand drum, raga, bols', (c, s) => {
    const hits: Hit[] = [
      [0, tabla(c, 'dha'), 1],
      [0.24, tabla(c, 'na'), 0.6],
      [0.36, tabla(c, 'na'), 0.75],
      [0.6, tabla(c, 'dha'), 1],
    ]
    return room(c, place(c, s, hits), 0.6, 0.1)
  }),
  sound('bongos', 'Bongos', 'bongos', 0.9, 'latin, hand drum, cuban, beat', (c, s) => {
    const hits: Hit[] = [
      [0, bongo(c, 'high'), 1],
      [0.14, bongo(c, 'high'), 0.55],
      [0.28, bongo(c, 'high'), 0.8],
      [0.42, bongo(c, 'low'), 1],
    ]
    return room(c, place(c, s, hits), 0.4, 0.12)
  }),
  sound('conga', 'Conga', 'conga', 1.1, 'latin, hand drum, salsa, cuban', (c, s) => {
    const hits: Hit[] = [
      [0, conga(c, 208), 1],
      [0.17, conga(c, 208), 0.85],
      [0.42, conga(c, 156, 0.14), 1],
    ]
    return room(c, place(c, s, hits), 0.5, 0.12)
  }),
  sound('cajon', 'Cajon', 'cajon', 1, 'box drum, flamenco, acoustic, beat', (c, s) => {
    const hits: Hit[] = [
      [0, cajonBass(c), 1],
      [0.24, cajonBass(c), 0.7],
      [0.48, cajonSlap(c), 0.9],
    ]
    return room(c, place(c, s, hits), 0.4, 0.12)
  }),

  // wood, seeds and shells
  sound('claves', 'Claves', 'claves', 0.4, 'latin, wood, sticks, click, rhythm', (c, s) =>
    room(
      c,
      place(c, s, [[0, block(c, [2480, 1, 0.02, 2515, 0.4, 0.018, 6700, 0.12, 0.006], 0.05), 1]]),
      0.4,
      0.1,
    ),
  ),
  sound('guiro', 'Guiro', 'guiro', 1.1, 'latin, scrape, gourd, rasp', (c, s) => {
    // the stick falls from notch to notch; each fall knocks the hollow gourd
    const knocks = buffer(s, c.sr)
    const scrape = (from: number, length: number, slow: number, fast: number, gain: number) => {
      let t = 0
      while (t < length) {
        const u = t / length
        const grain = shape(noise(Math.round(0.0012 * c.sr), c.rng), c.sr, hit(0.0001, 0.0004))
        mix(knocks, grain, c.sr, from + t, gain * (0.45 + 0.55 * u) * near(c, 0.3))
        t += near(c, 0.12) / (slow + (fast - slow) * u)
      }
    }
    scrape(0, 0.42, 62, 135, 1)
    scrape(0.6, 0.09, 120, 150, 0.9)
    scrape(0.8, 0.09, 120, 150, 1)
    const gourd = blend(
      c,
      [svf(knocks, c.sr, 'band', 1650, 5), 0.8],
      [svf(knocks, c.sr, 'band', 2900, 4), 1],
      [svf(knocks, c.sr, 'band', 5200, 1.5), 0.6],
    )
    return room(c, press(gourd, 2.4), 0.35, 0.1)
  }),
  sound('shaker', 'Shaker', 'shaker', 1.05, 'maraca, seeds, rattle, latin, rhythm', (c, s) => {
    const seeds = hiss(
      c,
      s,
      [3300, 1, 0.1, 0.001, 9, 5600, 1.2, 0.26, 0.001, 9, 9200, 0.9, 0.2, 0.001, 9],
    )
    const stroke = 0.21
    // the seeds slide, then land together on the far wall
    const land = 0.075
    return shape(seeds, c.sr, (t) => {
      const k = Math.min(3, Math.floor(t / stroke))
      const u = t - k * stroke
      const level = u < land ? 0.32 * (u / land) ** 1.6 : Math.exp((land - u) / 0.021)
      return level * [1, 0.6, 0.85, 0.65][k]!
    })
  }),
  sound('castanets', 'Castanets', 'castanet', 1.2, 'spanish, flamenco, wood, click', (c, s) => {
    const shells = [1180, 0.8, 0.014, 2260, 1, 0.013, 3390, 0.5, 0.009, 5200, 0.2, 0.006]
    const high = takes(3, () => block(c, shells, 0.12, 4200, 1.08 * near(c, 0.02)))
    const low = block(c, shells, 0.12, 4200, 0.9)
    const run = [0, 0.066, 0.13, 0.192, 0.4, 0.466, 0.53, 0.592]
    const hits = run.map((at, i): Hit => [at, high[i % 3]!, 0.5 + 0.06 * (i % 4)])
    hits.push([0.26, low, 1], [0.8, low, 1], [0.8, high[0]!, 0.6])
    return room(c, press(place(c, s, hits), 2.8), 0.5, 0.14)
  }),
  sound('wood-block', 'Wood block', 'woodblck', 0.4, 'wood, knock, tock, rhythm', (c, s) =>
    room(c, place(c, s, [[0, press(block(c, WOOD_BLOCK, 0.06), 2.4), 1]]), 0.4, 0.09),
  ),
  sound(
    'temple-block',
    'Temple blocks',
    'tmpblock',
    1.1,
    'wood, horse, clip-clop, hollow',
    (c, s) => {
      // a slit hollow ball: one round air resonance with little above it
      const ball = (hz: number) =>
        block(c, [1, 1, 0.034, 2.31, 0.14, 0.012, 3.9, 0.07, 0.007], 0.04, 1800, hz)
      const hits: Hit[] = [
        [0, ball(622), 0.8],
        [0.16, ball(494), 0.8],
        [0.32, ball(415), 0.9],
        [0.56, ball(311), 1],
      ]
      return room(c, place(c, s, hits), 0.5, 0.12)
    },
  ),

  ...tuned,

  // fills
  sound(
    'fill-rock',
    'Rock drum fill',
    'fillrock',
    3.4,
    'drums, band, energy, break, intro',
    (c, s) => {
      const x = pattern(c, s, 60 / 132 / 4, [
        [takes(3, () => snare(c)), 0.85, '9.79 7989'],
        [takes(2, () => tom(c, 165)), 0.8, '.... .... 9789'],
        [takes(2, () => tom(c, 118)), 0.9, '.... .... .... 98'],
        [takes(2, () => tom(c, 80)), 1, '.... .... .... ..98'],
        [takes(2, () => kick(c)), 1, '9... 9... 9... 9.9. 9'],
        [[crash(c, 1.8)], 0.62, '.... .... .... .... 9'],
      ])
      return room(c, x, 0.7, 0.14)
    },
  ),
  sound(
    'fill-funk',
    'Funky drum fill',
    'fillfunk',
    2.6,
    'drums, groove, break, dance, cool',
    (c, s) => {
      const lines: Parameters<typeof pattern>[3] = [
        [takes(3, () => snare(c)), 0.85, '..3. 9.33 .3.9 .93.'],
        [takes(2, () => kick(c)), 1, '9..7 ..8. .9.. 7... 9'],
        [takes(3, () => hat(c, 0.03, 0.2)), 0.32, '7575 .575 7.7. 7.75 9'],
        [[hat(c, 0.1, 0.4)], 0.4, '.... .... .... .... 9'],
        [[clap(c)], 0.5, '.... .... .... .... 9'],
      ]
      return room(c, pattern(c, s, 60 / 104 / 4, lines, 0.12), 0.35, 0.1)
    },
  ),
  sound(
    'fill-jazz',
    'Jazz drum fill',
    'filljazz',
    3.3,
    'drums, swing, brushes, ride, club',
    (c, s) => {
      // triplets: ride, brushed snare, a feathered kick
      const x = pattern(c, s, 60 / 138 / 3, [
        [takes(2, () => ride(c, 1.2, 0.16)), 0.42, '8.. 7.6 8.. ... ... ... 9'],
        [takes(3, () => brushTap(c)), 0.75, '... ..4 .5. 866 8.8 .86'],
        [takes(2, () => tom(c, 150, 0.5)), 0.6, '... ... ... ... .7. 7..'],
        [[kick(c, 66)], 0.6, '4.. 4.. 4.. 4.. 4.. 4.. 8'],
        [[ride(c, 1.8, 0.8)], 0.35, '... ... ... ... ... ... 9'],
      ])
      return room(c, x, 0.6, 0.16)
    },
  ),
  sound(
    'fill-epic',
    'Epic drum fill',
    'fillepic',
    3.5,
    'drums, taiko, trailer, battle, cinematic',
    (c, s) => {
      const x = pattern(c, s, 0.105, [
        [takes(3, () => taiko(c, 98, 0.9)), 0.8, '9..7 ..9. 7.79 7979 99'],
        [takes(2, () => taiko(c, 72, 1.1)), 1, '9... ..9. ..9. 9.9. ..9'],
        [[bassDrum(c, 1.6)], 1, '.... .... .... .... ..9'],
        [[crash(c, 1.6, 1.25)], 0.4, '.... .... .... .... ..9'],
      ])
      return room(c, x, 1.7, 0.26)
    },
  ),
  sound(
    'fill-latin',
    'Latin drum fill',
    'fillatin',
    2.7,
    'drums, salsa, conga, party, carnival',
    (c, s) => {
      const x = pattern(c, s, 60 / 108 / 4, [
        [takes(2, () => bongo(c, 'high')), 1, '9.77 9..7 ....'],
        [takes(2, () => conga(c, 208)), 0.6, '.... .98. 9.99'],
        [takes(2, () => conga(c, 156, 0.13)), 0.65, '.... .... .8.. 9.9. 9'],
        [takes(2, () => cowbell(c)), 0.4, '9... 9.7. 9... 9.9. 9'],
        [takes(2, () => tom(c, 230, 0.35)), 0.7, '.... .... .... 9999'],
        [[crash(c, 0.9, 0.7)], 0.45, '.... .... .... .... 9'],
      ])
      return room(c, x, 0.5, 0.12)
    },
  ),

  // loops: two bars at 90 beats a minute (four would pass the ten seconds a loop may last), else four
  sound(
    'slow-beat-loop',
    'Slow beat, 90 bpm',
    'beatslow',
    16 / 3,
    'drums, hip hop, lo-fi, groove, loop',
    (c, s) => {
      const lines: Parameters<typeof pattern>[3] = [
        [takes(2, () => kick(c)), 1, '9..6 ..9. ..7. .... 9..6 ..9. .97. ....'],
        [takes(2, () => snare(c)), 0.75, '.... 9..3 .3.. 9... .... 9..3 .3.. 9.67'],
        [takes(4, () => hat(c, 0.034, 0.22)), 0.3, '8.6. 8.65 8.6. 8.6. 8.6. 8.65 8.6. 8..5'],
        [[hat(c, 0.13, 0.5)], 0.3, '.... .... .... .... .... .... .... ..7.'],
      ]
      return around(c, room(c, pattern(c, s + 1, 60 / 90 / 4, lines, 0.2), 0.4, 0.11), s)
    },
  ),
  sound(
    'dance-beat-loop',
    'Dance beat, 120 bpm',
    'beatdanc',
    8,
    'drums, house, disco, party, loop',
    (c, s) => {
      const bars = (bar: string, last = bar) => bar.repeat(3) + last
      const x = pattern(c, s + 1, 0.125, [
        [takes(2, () => kick(c, 54, 0.4)), 1, bars('9...9...9...9...')],
        [takes(3, () => clap(c)), 0.55, bars('....9.......9...', '....9.......9.59')],
        [takes(4, () => hat(c, 0.028, 0.2)), 0.24, bars('75.575.575.575.5')],
        [takes(3, () => hat(c, 0.09, 0.4)), 0.34, bars('..8...8...8...8.')],
        [[crash(c, 1, 0.8)], 0.22, '9'],
      ])
      return around(c, room(c, x, 0.4, 0.09), s)
    },
  ),
  sound(
    'fast-beat-loop',
    'Fast beat, 140 bpm',
    'beatfast',
    48 / 7,
    'drums, rock, sport, action, loop',
    (c, s) => {
      const bar = '7.6.7.6.7.6.7.6.'
      const x = pattern(c, s + 1, 60 / 140 / 4, [
        [
          takes(2, () => kick(c, 62)),
          1,
          '9.....9.9.....7. 9.9...9...9..... 9.....9.9.....7. 9.9...9.9.......',
        ],
        [
          takes(3, () => snare(c)),
          0.85,
          '....9.......9... ....9..3....9..3 ....9.......9... ....9..3....9999',
        ],
        [takes(4, () => hat(c, 0.05, 0.3)), 0.36, `${bar.repeat(3)}7.6.7.6.7.6.....`],
        [
          [tom(c, 120, 0.5)],
          0.7,
          '................ ................ ................ .............7.8',
        ],
        [[crash(c, 1.6)], 0.4, '9'],
      ])
      return around(c, room(c, x, 0.5, 0.12), s)
    },
  ),
  sound(
    'marching-snare-loop',
    'Marching snare',
    'marchsnr',
    8,
    'military, parade, army, drumline, loop',
    (c, s) => {
      const strokes = takes(4, () => fieldDrum(c))
      const phrase = '9.77 9.7. 9777 9.7.'
      const x = pattern(c, s + 1, 0.125, [
        [strokes, 0.8, `${phrase} ${phrase} 9.77 9.77 9... 9... 9.7. 9.7. 9...`],
        [[bassDrum(c, 0.9)], 0.4, '9...'.repeat(16)],
      ])
      // pressed doubles lead back to the first beat
      for (const [at, stroke, gain] of roll(
        c,
        7.02,
        7.985,
        () => 30,
        strokes,
        (t) => 0.14 + 0.36 * (t - 7.02),
      ))
        mix(x, stroke, c.sr, at, gain)
      return around(c, room(c, x, 0.6, 0.14), s)
    },
  ),

  // figures with a purpose
  sound(
    'heartbeat-drum',
    'Heartbeat drum',
    'heartdrm',
    3.1,
    'tension, suspense, pulse, thriller, deep',
    (c, s) => {
      const beat = (hz: number) =>
        unit(
          blend(
            c,
            [skin(c, 0.9, hz, 0.35, 0.03, 0.12, [1, 0.45, 0.35, 0.3, 0.2, 0.1]), 1],
            [hiss(c, 0.4, [300, 0.7, 0.4, 0.004, 0.03]), 1],
          ),
        )
      const [lub, dub] = [beat(62), beat(74)]
      const hits = [0, 0.95, 1.9].flatMap((at, i): Hit[] => [
        [at, lub, 0.8 + 0.1 * i],
        [at + 0.27, dub, 0.55 + 0.1 * i],
      ])
      return room(c, place(c, s, hits), 1.8, 0.3, 0.6)
    },
  ),
  sound(
    'countdown-hits',
    'Countdown hits',
    'countdwn',
    3.5,
    'three two one, start, race, launch, drum',
    (c, s) => {
      const low = unit(blend(c, [taiko(c, 88, 0.9), 1], [block(c, WOOD_BLOCK), 0.25]))
      const hits: Hit[] = [
        [0, low, 0.65],
        [0.7, low, 0.7],
        [1.4, low, 0.75],
        [2.1, taiko(c, 118, 1.2), 0.9],
        [2.1, bassDrum(c, 1.3), 0.8],
        [2.1, crash(c, 1.4), 0.5],
      ]
      return room(c, place(c, s, hits), 1.2, 0.2)
    },
  ),
  sound(
    'magic-roll',
    'Magic trick roll',
    'magicrol',
    3.5,
    'circus, reveal, snare, cymbal, trick',
    (c, s) => {
      // a snare roll that grows, a held breath, then the reveal
      const strokes = takes(5, () => snare(c))
      const hits = roll(
        c,
        0,
        2,
        () => 23,
        strokes,
        (t) => 0.07 + 0.38 * (t / 2) ** 2,
      )
      const reveal = 2.24
      const triangle = ring(c, 1.2, [4180, 0.5, 0.5, 6890, 0.3, 0.3, 9100, 0.2, 0.2], {
        split: 0.001,
      })
      hits.push(
        [reveal, crash(c, s - reveal), 0.75],
        [reveal, kick(c), 0.8],
        [reveal, strokes[0]!, 0.5],
        [reveal, triangle, 0.25],
      )
      return room(c, place(c, s, hits), 0.8, 0.14)
    },
  ),
]
