// SPDX-License-Identifier: Apache-2.0
/** Playful sounds: cartoon moments. */
import { hit, swell } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { glide, hold } from './people-sport-kit'
import { BAR, BOARD, ROD, SHELL, TAU, body, harmonics, line, midi, sound } from './playful-kit'

// prettier-ignore
export const cartoonMoments: Sfx1Module[] = [
  // a steel tongue between the teeth: the pitch stays low, the mouth sings the "oi-oi-oing"
  sound('cartoon', 'boing-long', 'Long boing', 'longboin', 2.3, 'boing, spring, bounce, wobble, jaw harp', (b) => {
    const wave = (t: number) => Math.sin(TAU * (6.2 * t + 0.9 * t * t))
    const f = (t: number) => 98 * (1 + 0.5 * Math.exp(-t / 0.05)) * (1 + 0.07 * Math.exp(-t / 0.8) * wave(t))
    b.sing(0, 1, 2.25, f, (t) => hit(0.003, 0.62)(t) * hold(2.25, 0.001, 0.3)(t), harmonics(34, 0.35))
    b.mouth((t) => 1050 * 2 ** (0.95 * wave(t) * Math.exp(-t / 1.6)), 5, 0.35)
    b.puff(0, 1.2, 900, 1, 0.006)
    return b.end(0.4, 0.12, 1.8)
  }),
  // a ruler over the edge of a desk, pulled in while it swings: shorter, faster, higher
  sound('cartoon', 'ruler-twang', 'Ruler twang', 'ruler', 1.6, 'ruler, twang, desk, school, vibrate', (b) => {
    const f = (t: number) => 48 * (1 + 3.6 * Math.min(1, t / 1.25) ** 1.7)
    const amp = (t: number) => Math.exp(-t / 0.62) * hold(1.45, 0.001, 0.25)(t)
    b.sing(0, 0.55, 1.5, f, amp, harmonics(16, 0.7))
    // every swing slaps the edge of the desk
    b.drive(0, 1.1, b.slips(1.5, f, 0.015, amp), [[190, 0.6, 0.012], [430, 1, 0.009], [980, 0.9, 0.005], [2150, 0.6, 0.003]])
    b.puff(0, 0.9, 2600, 0.8, 0.003)
    return b.end(0.35, 0.12, 1.8)
  }),
  // the sole squeaks away, the legs fly up, then the whole person sits down
  sound('cartoon', 'banana-slip', 'Banana slip', 'banana', 1.5, 'banana, slip, slide, fall, clumsy', (b) => {
    const skid = line([0, 720], [0.1, 1050], [0.2, 1750])
    b.drive(0.005, 0.8, b.slips(0.2, skid, 0.03, hold(0.2, 0.01, 0.03)), [[1500, 1, 0.0012], [2900, 0.7, 0.0008]])
    b.air(0.005, 0.7, 0.2, 1500, 1, hold(0.2, 0.01, 0.05))
    const up = glide(430, 1750, 0.42)
    b.sing(0.2, 0.42, 0.46, up, hold(0.46, 0.02, 0.1), [1, 0.12, 0.05])
    b.air(0.2, 0.6, 0.6, glide(500, 1500, 0.5), 1.4, swell(0.6))
    for (const [at, v] of [[0.9, 1], [1.05, 0.45]] as const) {
      b.thump(at, 1.5 * v, 130, 68, 0.05)
      b.strike(at, 0.8 * v, BOARD, 0.002)
      b.puff(at, 1.5 * v, 620, 0.6, 0.03, 0.002)
    }
    return b.end(0.45, 0.15, 1.8)
  }),
  // cream hits, slides, and the tin plate drops off
  sound('cartoon', 'pie-splat', 'Pie in the face', 'piesplat', 1.7, 'pie, cream, splat, slapstick, clown', (b) => {
    b.puff(0.004, 2.4, 700, 0.5, 0.028, 0.002)
    b.puff(0.004, 1.1, 2400, 0.6, 0.014)
    b.thump(0.004, 1, 170, 85, 0.035)
    for (let i = 0; i < 26; i++) {
      const u = b.between(0, 1) ** 1.6
      b.puff(0.05 + 0.7 * u, 0.7 * (1 - 0.7 * u), b.between(450, 1700), 2.5, b.between(0.006, 0.02), 0.004)
    }
    const tin = body(610, SHELL, 0.075, 0.5, 0.2)
    b.drop(0.86, 0.17, 0.68, 7, (t, v) => {
      b.strike(t, 0.4 * v, tin, 0.0002, b.between(0.97, 1.03))
      b.puff(t, 0.4 * v, 3000, 0.7, 0.003)
    })
    return b.end(0.4, 0.14, 1.9)
  }),
  sound('objects', 'bubble-wrap', 'Bubble wrap pops', 'bubwrap', 2.1, 'bubble wrap, pop, plastic, packing, satisfying', (b) => {
    b.drive(0, 0.05, b.grit(2, () => 130), [[3400, 1, 0.0008], [6100, 1, 0.0005]])
    for (const at of [0.02, 0.33, 0.52, 0.86, 1.02, 1.33, 1.42, 1.5, 1.6, 1.67, 1.79]) {
      const v = b.between(0.65, 1)
      const cavity = b.between(850, 1500)
      // the film creaks for an instant before it gives way
      b.puff(at - 0.012, 0.25 * v, 4200, 1, 0.003, 0.004)
      b.strike(at, v, [[cavity, 1, 0.0045], [cavity * 2.3, 0.5, 0.002]], 0.0002)
      b.puff(at, 1.6 * v, 2800, 0.6, 0.0035, 0.0002)
    }
    return b.end(0.25, 0.12, 2.6)
  }),
  // five turns of small bells and birds, louder where they pass in front
  sound('cartoon', 'dizzy-stars-loop', 'Seeing stars', 'seestars', 5, 'dizzy, stars, knocked out, birds, daze', (b) => {
    const notes = [84, 91, 88, 95, 86, 93, 90, 96]
    for (let i = 0; i < 40; i++) {
      const near = 0.55 - 0.45 * Math.cos((TAU * i) / 8)
      b.strike(i / 8, 0.12 + 0.4 * near, body(midi(notes[(i * 3) % 8]!), BAR, 0.16, 0.8, 1), 0.0004)
    }
    for (let i = 0; i < 10; i++) {
      const f = b.between(2700, 3500)
      for (const late of [0, 0.075])
        b.sing(i / 2 + 0.19 + late, i % 2 ? 0.3 : 0.14, 0.055, glide(f * 0.8, f * 1.25, 0.055), swell(0.055), [1, 0.1])
    }
    return b.end(0.7, 0.2, 1.2)
  }),
  // rubber creaks tighter and tighter, then slaps back
  sound('cartoon', 'elastic-snap', 'Elastic snap', 'elastic', 1.75, 'elastic, stretch, snap, rubber, sling', (b) => {
    const pull = line([0, 70], [0.5, 150], [0.75, 190], [1.15, 460])
    const strain = (t: number) => hold(1.18, 0.05, 0.02)(t) * (0.35 + 0.55 * t) * (0.75 + 0.25 * Math.sin(TAU * 7 * t))
    b.drive(0, 0.75, b.slips(1.18, pull, 0.1, strain), [[520, 1, 0.004], [1150, 0.9, 0.0025], [2300, 0.6, 0.0014]])
    b.sing(0, 0.13, 1.18, (t) => 2 * pull(t), strain, harmonics(6, 0.6))
    b.air(1.18, 1, 0.05, glide(1500, 5000, 0.05), 1, swell(0.05, 1.5))
    b.puff(1.22, 2.6, 1700, 0.5, 0.012)
    b.thump(1.22, 1, 260, 140, 0.02)
    b.sing(1.225, 0.55, 0.45, (t) => 150 * (1 + 0.5 * Math.exp(-t / 0.05)) * (1 + 0.06 * Math.sin(TAU * 26 * t)), hit(0.002, 0.09), harmonics(12, 0.6))
    return b.end(0.35, 0.14, 1.9)
  }),
  // the throat closes on a big mouthful, which drops out of hearing and lands
  sound('cartoon', 'cartoon-gulp', 'Cartoon gulp', 'cargulp', 0.95, 'gulp, swallow, nervous, throat, scared', (b) => {
    const f = line([0, 175], [0.12, 240], [0.3, 95], [0.42, 80], [0.6, 260], [0.64, 300])
    const amp = line([0, 0], [0.05, 0.9], [0.3, 0.8], [0.4, 0.25], [0.52, 1], [0.6, 0.9], [0.66, 0])
    b.sing(0, 1, 0.68, f, amp, harmonics(16, 0.8))
    b.mouth(line([0, 380], [0.12, 720], [0.32, 260], [0.42, 240], [0.62, 900]), 3.5, 0.7)
    b.puff(0.4, 0.5, 900, 1.2, 0.012, 0.004)
    b.puff(0.655, 0.9, 1100, 1.5, 0.006)
    return b.end(0.35, 0.12, 1.5)
  }),
  // a run-up backwards, the shot, and dust that drifts down where someone stood
  sound('cartoon', 'zoom-off', 'Zoom off in dust', 'zoomoff', 1.9, 'zoom, run away, dust, escape, fast', (b) => {
    b.sing(0, 0.4, 0.36, glide(170, 520, 0.36), hold(0.36, 0.03, 0.03), harmonics(8, 0.9))
    b.puff(0.38, 2, 900, 0.5, 0.016)
    b.sing(0.38, 0.5, 0.5, (t) => 380 + 2100 * Math.exp(-t / 0.13), (t) => hit(0.004, 0.13)(t) * hold(0.5, 0.001, 0.1)(t), [1, 0.25, 0.12])
    b.air(0.37, 2, 0.75, (t) => 650 + 3200 * Math.exp(-t / 0.2), 0.9, (t) => hit(0.01, 0.17)(t) * hold(0.75, 0.001, 0.2)(t))
    b.drive(0.55, 0.5, b.grit(1.3, (t) => 420 * Math.exp(-t / 0.4) + 12, hold(1.3, 0.15, 0.3)), [[2600, 1, 0.0015], [4700, 0.8, 0.001]])
    b.air(0.5, 0.35, 1.35, 520, 0.7, hold(1.35, 0.2, 0.9))
    return b.end(0.4, 0.12, 1.8)
  }),
  // breath behind a thin wet skin, a flat pop, then the gum is gathered up again
  sound('cartoon', 'gum-bubble', 'Bubble gum pop', 'gumpop', 1.85, 'bubble gum, pop, chew, blow, candy', (b) => {
    const blow = hold(0.95, 0.15, 0.03)
    b.air(0, 0.42, 0.95, glide(1250, 620, 0.95), 3, blow)
    b.drive(0, 0.6, b.slips(0.95, line([0, 60], [0.95, 210]), 0.25, blow), [[700, 1, 0.004], [1650, 0.6, 0.002]])
    b.strike(0.965, 1.3, [[430, 1, 0.009], [1020, 0.7, 0.004]], 0.0003)
    b.puff(0.965, 2.8, 1500, 0.5, 0.007, 0.0003)
    // the skin slaps on the lips
    b.puff(0.99, 0.9, 700, 0.8, 0.016, 0.003)
    for (const [at, f] of [[1.27, 620], [1.55, 560]] as const) {
      b.puff(at, 0.7, f, 1.6, 0.03, 0.02)
      b.puff(at + 0.075, 0.9, f * 2.6, 1.8, 0.007, 0.001)
      b.strike(at + 0.08, 0.35, [[f * 1.3, 1, 0.007]], 0.0005)
    }
    return b.end(0.25, 0.1, 2)
  }),
  // a rubber neck flaps under a sitting guest; it sputters out
  sound('cartoon', 'whoopee-cushion', 'Whoopee cushion', 'whoopee', 1.5, 'whoopee cushion, fart, prank, rude, joke', (b) => {
    const rate = line([0, 105], [0.12, 150], [0.4, 118], [0.75, 142], [1.05, 78], [1.4, 34])
    const press = line([0, 0], [0.03, 1], [0.5, 0.8], [0.8, 0.95], [1.1, 0.5], [1.38, 0.25], [1.42, 0])
    b.drive(0, 1, b.slips(1.42, rate, 0.06, press), [[235, 1, 0.006], [510, 1, 0.004], [1080, 0.7, 0.0022], [2300, 0.35, 0.001]])
    b.air(0, 0.16, 1.42, 1500, 0.8, press)
    b.puff(0, 0.8, 300, 0.7, 0.02, 0.004)
    return b.end(0.3, 0.1, 1.5)
  }),
  // a toy bow, a short flight, and a rubber cup that sticks while the shaft still trembles
  sound('cartoon', 'toy-arrow', 'Suction cup arrow', 'toyarrow', 1.3, 'arrow, suction cup, toy, stick, target', (b) => {
    b.sing(0, 0.6, 0.25, (t) => 210 + 60 * Math.exp(-t / 0.02), hit(0.001, 0.045), harmonics(8, 0.8))
    b.puff(0, 0.7, 1300, 0.8, 0.006)
    b.air(0.03, 0.55, 0.26, glide(1200, 2600, 0.26), 1.5, swell(0.26, 1.3))
    b.thump(0.31, 1.2, 240, 115, 0.022)
    b.puff(0.31, 2, 850, 0.7, 0.012)
    b.strike(0.318, 0.7, [[640, 1, 0.012]], 0.0005)
    const shake = (t: number) => 41 + 6 * t
    b.drive(0.32, 0.6, b.slips(0.85, shake, 0.01, (t) => Math.exp(-t / 0.24)), body(265, ROD, 0.014, 0.4, 0.3))
    b.sing(0.32, 0.5, 0.85, (t) => 4 * shake(t), hit(0.01, 0.22), harmonics(8, 0.7))
    return b.end(0.35, 0.14, 1.9)
  }),
]
