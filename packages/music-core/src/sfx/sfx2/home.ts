// SPDX-License-Identifier: Apache-2.0
/**
 * Kitchen and home sounds. Each recipe is built from what makes the real sound: struck modes
 * (metal, glass, wood, china), fractures and bursts of noise, stick and slip, the bubbles of a
 * liquid, and the hum and air of a motor (docs/spec/sound-effects.md, How they are made).
 */
import { mulberry32, type Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, svf, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'

type Curve = (t: number) => number
/** a resonance: frequency (Hz), amplitude, decay time constant (s) */
type Mode = [f: number, amp: number, tau: number]
/** a noise band: centre (Hz), Q, gain */
type Band = [f: number, q: number, gain: number]

const TAU = 2 * Math.PI

/** scaled to an RMS of 1, so that the gains of a recipe compare */
function level(x: Signal): Signal {
  let sum = 0
  for (const v of x) sum += v * v
  const k = 1 / (Math.sqrt(sum / x.length) || 1)
  for (let i = 0; i < x.length; i++) x[i] = x[i]! * k
  return x
}

/** 0 → 1 in `up` seconds, 1 → 0 in the last `down` of `length`, both rounded */
const arc =
  (length: number, up: number, down: number): Curve =>
  (t) => {
    const u = Math.max(0, Math.min(1, t / up, (length - t) / down))
    return u * u * (3 - 2 * u)
  }

/** the sound being made, and the few ways a thing in a home makes noise */
class Scene {
  readonly out: Signal
  /** exactly periodic layers of a loop: added after the crossfade, which would swell them */
  readonly steady: Signal
  /** drawn apart from the noise, so that the events are the same at every sample rate */
  private readonly events: Random

  constructor(
    readonly sr: number,
    private readonly rng: Random,
    readonly seconds: number,
    loop: boolean,
  ) {
    this.events = mulberry32(Math.floor(rng.next() * 2 ** 32))
    this.out = buffer(seconds + (loop ? LOOP_FADE : 0), sr)
    this.steady = loop ? buffer(seconds, sr) : this.out
  }

  pick(a: number, b: number): number {
    return a + (b - a) * this.events.next()
  }

  /** calls `at` at random moments, `rate(t)` a second on average */
  scatter(from: number, to: number, rate: Curve, at: (t: number) => void) {
    let t = from
    for (;;) {
      t -= Math.log(1 - this.events.next()) / Math.max(0.5, rate(t))
      if (t >= to) return
      at(t)
    }
  }

  add(x: Signal, at = 0, gain = 1) {
    mix(this.out, x, this.sr, at, gain)
  }

  /** noise through bands, RMS 1 */
  air(seconds: number, bands: Band[]): Signal {
    const source = noise(Math.max(8, Math.round(seconds * this.sr)), this.rng)
    return this.body(source, bands)
  }

  body(source: Signal, bands: Band[]): Signal {
    const x = new Float64Array(source.length)
    for (const [f, q, gain] of bands)
      if (f < this.sr * 0.45) mix(x, svf(source, this.sr, 'band', f, q), this.sr, 0, gain)
    return level(x)
  }

  /** noise in one band that moves with `f`, under an envelope */
  sweep(at: number, seconds: number, gain: number, f: Curve, q: number, envelope: Curve) {
    const x = noise(Math.round(seconds * this.sr), this.rng)
    this.add(shape(level(svf(x, this.sr, 'band', f, q)), this.sr, envelope), at, gain)
  }

  /** noise bands under an envelope */
  rub(at: number, seconds: number, gain: number, bands: Band[], envelope: Curve) {
    this.add(shape(this.air(seconds, bands), this.sr, envelope), at, gain)
  }

  /** a contact, a snap or a crack: a burst of noise that dies in `tau` */
  snap(at: number, gain: number, f: number, q: number, tau: number, attack = 0.0006) {
    this.add(shape(this.air(attack + 7 * tau, [[f, q, 1]]), this.sr, hit(attack, tau)), at, gain)
  }

  /** struck resonances; `soft` is how long the contact takes to excite them */
  ring(at: number, gain: number, modes: Mode[], soft = 0.0006, pitch = 1) {
    for (const mode of modes) {
      const x = partials(8 * mode[2], this.sr, pitch, [mode])
      this.add(
        shape(x, this.sr, (t) => (t < 20 * soft ? 1 - Math.exp(-t / soft) : 1)),
        at,
        gain,
      )
    }
  }

  /** an air bubble in water: Minnaert's pitch, van den Doel's damping, rising as it surfaces */
  bubble(at: number, gain: number, f: number, rise = 0.1) {
    const radius = 3 / f
    const damping = 0.13 / radius + 0.0072 * radius ** -1.5
    const n = Math.round((6 / damping) * this.sr)
    const pitch = (t: number) => f * (1 + rise * damping * t)
    this.add(tone(n, this.sr, pitch, hit(0.0015, 1 / damping)), at, gain)
  }

  /** stick and slip: uneven pulses, `rate(t)` a second, ringing in `bands`; RMS 1 */
  slip(seconds: number, rate: Curve, uneven: number, bands: Band[]): Signal {
    const x = buffer(seconds, this.sr)
    for (let t = 0.001; t < seconds;) {
      x[Math.min(x.length - 1, Math.round(t * this.sr))]! += this.pick(1 - uneven, 1)
      t += (1 + uneven * this.pick(-0.5, 0.5)) / rate(t)
    }
    return this.body(x, bands)
  }

  /** a motor's tone: whole turns in the sound, so a loop of it has no join */
  hum(gain: number, f: number, amps: number[], swing = 0, swings = 1) {
    const { seconds, sr } = this
    const turns = Math.round(f * seconds) / seconds
    const pitch = (t: number) => turns * (1 + swing * Math.cos((TAU * swings * t) / seconds))
    mix(this.steady, level(tone(this.steady.length, sr, pitch, () => 1, amps)), sr, 0, gain)
  }

  /** a small hard room: four damped combs and two all-passes, `t60` seconds long */
  room(wet: number, t60: number) {
    const { out, sr } = this
    const sum = new Float64Array(out.length)
    for (const d of [0.0233, 0.0277, 0.0319, 0.0371]) {
      const line = new Float64Array(Math.round(d * sr))
      const back = 10 ** ((-3 * d) / t60)
      const damp = Math.exp((-TAU * 5200) / sr)
      let low = 0
      for (let i = 0, j = 0; i < out.length; i++, j = (j + 1) % line.length) {
        const y = line[j]!
        low = y + damp * (low - y)
        line[j] = out[i]! + back * low
        sum[i] = sum[i]! + y / 4
      }
    }
    for (const d of [0.0051, 0.0017]) {
      const line = new Float64Array(Math.round(d * sr))
      for (let i = 0, j = 0; i < sum.length; i++, j = (j + 1) % line.length) {
        const y = line[j]! - 0.6 * sum[i]!
        line[j] = sum[i]! + 0.6 * y
        sum[i] = y
      }
    }
    mix(out, sum, sr, 0, wet)
  }

  /** rounds the highest peaks, which a short knock needs to be loud enough */
  soften(drive: number) {
    let peak = 0
    for (const v of this.out) peak = Math.max(peak, Math.abs(v))
    const k = drive / (peak || 1)
    for (let i = 0; i < this.out.length; i++) this.out[i] = Math.tanh(this.out[i]! * k)
  }

  fade(seconds: number) {
    shape(this.out, this.sr, (t) => {
      const u = Math.max(0, Math.min(1, (this.seconds - t) / seconds))
      return u * u * (3 - 2 * u)
    })
  }
}

function sound(
  id: string,
  category: Sfx1Category,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  make: (s: Scene) => void,
): Sfx1Module {
  const loop = id.endsWith('-loop')
  return {
    info: {
      id,
      category,
      label,
      file: `${file}.wav`,
      seconds,
      loop,
      tags: tags.split(', '),
      author: 'Claude Opus 5.6 medium',
    },
    recipe(sr, rng, length) {
      const s = new Scene(sr, rng, length, loop)
      make(s)
      return loop ? mix(seamless(s.out, sr, length), s.steady, sr) : s.out
    },
  }
}

/** modes of a free bar of steel (a fork, a knife): 1, 2.76, 5.40, 8.93 */
const bar = (f: number, tau: number): Mode[] => [
  [f, 1, tau],
  [2.756 * f, 0.7, tau * 0.6],
  [5.404 * f, 0.35, tau * 0.35],
  [8.933 * f, 0.12, tau * 0.2],
]

// one line per layer of a sound; the formatter would give every number triple its own
// prettier-ignore
const kitchen: Sfx1Module[] = [
  sound('frying-loop', 'kitchen', 'Frying', 'frying', 6, 'sizzle, pan, cooking, kitchen, oil', (s) => {
    s.rub(0, 6.25, 0.32, [[5200, 0.6, 1], [2300, 0.8, 0.35]], (t) => 1 + 0.12 * Math.sin(5.1 * t))
    // water flashing to steam under the food: very many small bursts, few large ones
    s.scatter(0, 6.2, () => 420, (t) => {
      const size = s.pick(0, 1) ** 4
      s.snap(t, 0.5 + 2.2 * size, s.pick(2600, 8200) * (1 - 0.45 * size), 1.3, 0.0004 + 0.0022 * size, 0.0002)
    })
    s.scatter(0, 6.2, () => 5, (t) => s.snap(t, 1.7, s.pick(900, 1700), 1.6, 0.006))
    s.soften(1.8)
  }),
  sound('boiling-loop', 'kitchen', 'Boiling water', 'boiling', 6, 'boil, pot, bubbling, cooking, kitchen', (s) => {
    s.rub(0, 6.25, 0.2, [[170, 0.9, 1], [420, 0.8, 0.5]], (t) => 1 + 0.2 * Math.sin(7.3 * t))
    s.rub(0, 6.25, 0.035, [[3400, 0.6, 1]], () => 1)
    s.scatter(0, 6.2, (t) => 75 + 30 * Math.sin(4.4 * t), (t) => {
      const f = 190 + 620 * s.pick(0, 1) ** 2
      s.bubble(t, s.pick(0.15, 1) * (260 / f) ** 0.5, f, s.pick(0.05, 0.25))
    })
  }),
  sound('kettle-whistle', 'kitchen', 'Kettle whistle', 'kettle', 3.4, 'kettle, tea, steam, whistle, kitchen', (s) => {
    const n = s.out.length
    const pressure = (t: number) => 1 - Math.exp(-t / 0.55)
    const pitch = (t: number) => 1650 + 640 * pressure(t) + 9 * Math.sin(TAU * 6.3 * t)
    const flutter = level(svf(s.air(3.4, [[14, 0.7, 1]]), s.sr, 'low', 30))
    const amp = (t: number) =>
      pressure(t) ** 2.2 * (1 + 0.1 * flutter[Math.min(n - 1, Math.floor(t * s.sr))]!)
    s.add(tone(n, s.sr, pitch, amp, [1, 0.16, 0.07]), 0, 1)
    // the second hole of the whistle, a third above
    s.add(tone(n, s.sr, (t) => 1.247 * pitch(t), amp, [1, 0.1]), 0, 0.42)
    s.rub(0, 3.4, 0.16, [[3100, 0.7, 1], [6200, 0.8, 0.6]], (t) => 0.35 + 0.65 * pressure(t))
    s.fade(0.35)
  }),
  sound('knife-chopping', 'kitchen', 'Chopping', 'chopping', 1.6, 'knife, cutting board, vegetables, cooking, kitchen', (s) => {
    for (let k = 0; k < 7; k++) {
      const at = 0.02 + k * 0.212 + s.pick(-0.012, 0.012)
      const force = s.pick(0.75, 1)
      // the blade through the vegetable, then on the board
      for (let j = 0; j < 7; j++) s.snap(at + s.pick(0, 0.024), 0.3 * force, s.pick(1800, 4200), 1.4, 0.002)
      const board: Mode[] = [[212, 0.9, 0.034], [438, 1, 0.026], [790, 0.7, 0.017], [1370, 0.4, 0.01]]
      s.ring(at + 0.03, 1.5 * force, board, 0.0008, s.pick(0.97, 1.03))
      s.snap(at + 0.03, 0.8 * force, 2300, 0.8, 0.0035)
      s.ring(at + 0.03, 0.07 * force, [[3150, 1, 0.05], [5420, 0.8, 0.035]])
    }
    s.room(0.35, 0.3)
    s.soften(1.6)
  }),
  sound('whisk', 'kitchen', 'Whisking', 'whisk', 2.4, 'whisk, bowl, eggs, baking, kitchen', (s) => {
    for (let k = 0; k < 11; k++) {
      const at = 0.02 + k * 0.205 + s.pick(-0.01, 0.01)
      const f = k % 2 ? 1 : 1.035
      s.sweep(at, 0.19, 0.2, (t) => 700 + 2600 * t, 0.9, arc(0.19, 0.06, 0.09))
      // the wires run along the steel wall one after another; the batter damps the bowl
      for (let j = 0; j < 9; j++) {
        const hitAt = at + 0.03 + j * 0.011 + s.pick(0, 0.006)
        const g = s.pick(0.25, 0.8) * Math.sin((Math.PI * (j + 1)) / 10)
        const bowl: Mode[] = [[930, 0.6, 0.05], [2140, 1, 0.036], [3720, 0.7, 0.024], [5650, 0.4, 0.014]]
        s.ring(hitAt, 0.7 * g, bowl, 0.0003, f * s.pick(0.99, 1.01))
        s.snap(hitAt, 0.5 * g, 4600, 1, 0.0015)
      }
    }
    s.fade(0.12)
  }),
  sound('pour-drink', 'kitchen', 'Pouring a drink', 'pour', 3.3, 'pour, drink, glass, water, filling', (s) => {
    // the air above the drink is a closed pipe that shortens as the glass fills
    const depth = (t: number) => 0.155 - 0.118 * Math.min(1, t / 2.9)
    const pipe = (t: number) => 343 / (4 * depth(t))
    const flow = arc(2.95, 0.12, 0.25)
    s.sweep(0, 2.95, 0.75, pipe, 7, flow)
    s.sweep(0, 2.95, 0.22, (t) => 3 * pipe(t), 6, flow)
    s.rub(0, 2.95, 0.13, [[1500, 0.5, 1], [5000, 0.7, 0.4]], flow)
    s.scatter(0.03, 2.85, () => 70, (t) => {
      const f = s.pick(0.8, 1.9) * pipe(t)
      s.bubble(t, s.pick(0.2, 1), f, 0.12)
    })
    s.bubble(2.98, 0.9, 1080, 0.25)
    s.bubble(3.13, 0.55, 1420, 0.25)
  }),
  sound('ice-glass', 'kitchen', 'Ice cubes', 'icecubes', 1.6, 'ice, glass, drink, cocktail, clink', (s) => {
    const glass: Mode[] = [[2050, 1, 0.1], [2093, 0.6, 0.12], [4480, 0.6, 0.055], [7350, 0.3, 0.03]]
    const at = [0.01, 0.1, 0.17, 0.36, 0.43, 0.66, 0.72, 0.98, 1.15]
    at.forEach((t, k) => {
      const g = s.pick(0.5, 1) * (1 - k * 0.07)
      s.ring(t, 0.5 * g, glass, 0.0004, s.pick(0.97, 1.03))
      // the cube itself: a dull, short knock
      s.ring(t, 0.8 * g, [[1240, 1, 0.012], [3300, 0.7, 0.007]], 0.0004, s.pick(0.85, 1.2))
      s.snap(t, 0.35 * g, 5200, 1, 0.0018)
    })
    s.scatter(0.1, 1.3, () => 7, (t) => s.bubble(t, 0.14, s.pick(500, 1100), 0.1))
    s.soften(1.3)
  }),
  sound('can-open', 'kitchen', 'Can opening', 'canopen', 1.7, 'soda, beer, can, fizz, drink', (s) => {
    const can: Mode[] = [[690, 0.7, 0.025], [1480, 1, 0.022], [2630, 0.8, 0.014], [4300, 0.5, 0.009]]
    s.ring(0.01, 0.7, can)
    s.snap(0.01, 0.8, 3600, 0.9, 0.003)
    // the seal breaks: the gas leaves in a falling hiss, then the tab tears the lid
    s.sweep(0.075, 0.5, 1.1, (t) => 3400 + 3200 * Math.exp(-t / 0.05), 0.7, hit(0.004, 0.075))
    for (let j = 0; j < 9; j++) s.snap(0.2 + j * 0.009, 0.9, s.pick(1800, 4200), 1.5, 0.003)
    s.ring(0.285, 1.5, can, 0.0005, 0.86)
    s.snap(0.285, 1, 2500, 0.8, 0.005)
    s.rub(0.29, 1.41, 0.13, [[6200, 0.7, 1]], hit(0.05, 0.5))
    s.scatter(0.3, 1.6, (t) => 260 * Math.exp(-t / 0.7), (t) => s.snap(t, 0.32, s.pick(3500, 8000), 2, 0.0012, 0.0003))
    s.soften(1.4)
    s.fade(0.3)
  }),
  sound('microwave-beep', 'kitchen', 'Microwave beep', 'microwav', 1.75, 'beep, microwave, ready, timer, kitchen', (s) => {
    // a piezo disc driven by a square wave: odd harmonics, no bass
    for (let k = 0; k < 3; k++) {
      const n = Math.round(0.3 * s.sr)
      s.add(tone(n, s.sr, () => 2048, arc(0.3, 0.004, 0.012), [1, 0.02, -0.33, 0.01, 0.16]), 0.01 + k * 0.62)
    }
    s.room(0.25, 0.35)
  }),
  sound('toaster-pop', 'kitchen', 'Toaster pop', 'toaster', 0.7, 'toast, bread, breakfast, spring, kitchen', (s) => {
    s.snap(0.008, 0.8, 2900, 1, 0.0025)
    s.ring(0.008, 0.5, [[1750, 1, 0.012], [3900, 0.6, 0.008]])
    // the carriage flies up on its spring and strikes the stop
    s.rub(0.015, 0.05, 0.35, [[1500, 0.8, 1]], arc(0.05, 0.03, 0.02))
    const cage: Mode[] = [[285, 1, 0.045], [612, 0.9, 0.05], [1130, 0.8, 0.06], [1985, 0.6, 0.045], [3310, 0.35, 0.03]]
    s.ring(0.062, 1.5, cage)
    s.snap(0.062, 1.1, 1900, 0.7, 0.006)
    const twang = (t: number) => 148 * (1 + 0.05 * Math.sin(TAU * 11 * t) * Math.exp(-t / 0.2))
    s.add(tone(Math.round(0.6 * s.sr), s.sr, twang, hit(0.002, 0.07), [0.5, 0.8, 1, 0.7, 0.8, 0.4, 0.5, 0.3]), 0.064, 0.15)
    for (const [t, g] of [[0.135, 0.5], [0.185, 0.27], [0.222, 0.14]] as const) {
      s.ring(t, g, cage, 0.0006, 1.04)
      s.snap(t, 0.5 * g, 2400, 0.9, 0.004)
    }
    s.soften(1.7)
  }),
  sound('plate-down', 'kitchen', 'Plate set down', 'plate', 0.7, 'plate, dish, table, dinner, kitchen', (s) => {
    const china: Mode[] = [[840, 0.8, 0.075], [1910, 1, 0.06], [3280, 0.7, 0.042], [4870, 0.4, 0.026], [6900, 0.2, 0.015]]
    for (const [t, g, p] of [[0.01, 1, 1], [0.082, 0.5, 1.012], [0.127, 0.3, 0.993], [0.153, 0.16, 1.01]] as const) {
      s.ring(t, g, china, 0.0005, p)
      s.ring(t, 1.3 * g, [[128, 1, 0.045], [236, 0.8, 0.03]], 0.002)
      s.snap(t, 0.4 * g, 3000, 0.7, 0.003)
    }
    s.room(0.35, 0.35)
    s.soften(1.6)
  }),
  sound('cutlery', 'kitchen', 'Cutlery', 'cutlery', 1.5, 'fork, knife, spoon, silverware, dinner', (s) => {
    const clink = (t: number) => {
      const g = s.pick(0.25, 1)
      // two pieces touch, and both ring
      s.ring(t, 0.6 * g, bar(s.pick(980, 1350), s.pick(0.05, 0.12)), 0.0003)
      s.ring(t, 0.5 * g, bar(s.pick(1500, 2150), s.pick(0.04, 0.1)), 0.0003)
      s.snap(t, 0.5 * g, 5600, 0.9, 0.0014, 0.0003)
    }
    clink(0.006)
    s.scatter(0.04, 1.25, (t) => 13 - 5 * t, clink)
    s.room(0.3, 0.35)
    s.soften(1.4)
  }),
  sound('blender', 'kitchen', 'Blender', 'blender', 3.3, 'mixer, smoothie, motor, kitchen, appliance', (s) => {
    const n = s.out.length
    const power = (t: number) => (t < 2.6 ? 1 - Math.exp(-t / 0.16) : Math.exp(-(t - 2.6) / 0.2))
    const load = (t: number) => 1 + 0.035 * Math.sin(TAU * 2.3 * t) + 0.02 * Math.sin(TAU * 5.9 * t)
    const spin = (t: number) => 20 + 205 * power(t) * load(t)
    const loud = (t: number) => power(t) ** 1.3 * (0.85 + 0.15 * load(t))
    s.add(level(tone(n, s.sr, spin, loud, [0.5, 0.6, 0.3, 1, 0.3, 0.3, 0.25, 0.6, 0.15, 0.2, 0.15, 0.4])), 0, 0.6)
    // the commutator's whine, 22 bars a turn
    s.add(level(tone(n, s.sr, (t) => 22 * spin(t), loud)), 0, 0.12)
    s.rub(0, 3.3, 0.75, [[850, 0.6, 1], [2700, 0.7, 0.8], [5200, 0.8, 0.3]], loud)
    s.scatter(0.2, 2.7, () => 26, (t) => s.snap(t, s.pick(0.3, 1.1), s.pick(400, 1500), 1.2, 0.009))
    s.fade(0.25)
  }),
  sound('coffee-machine', 'kitchen', 'Coffee machine', 'coffee', 3.5, 'espresso, coffee, pump, cafe, kitchen', (s) => {
    const n = s.out.length
    const run = arc(2.45, 0.05, 0.08)
    s.snap(0.006, 1.3, 1800, 0.8, 0.006)
    // the vibrating pump: a piston struck fifty times a second in a tin case
    const knock = s.slip(2.45, () => 50, 0.04, [[150, 1.2, 1], [430, 2, 0.9], [1050, 2.5, 0.7], [2300, 2, 0.4]])
    s.add(shape(knock, s.sr, run), 0.02, 0.8)
    s.add(tone(n, s.sr, () => 100, run, [1, 0.5, 0.3]), 0.02, 0.35)
    s.rub(0.02, 2.45, 0.16, [[1900, 0.6, 1]], run)
    // the coffee runs into the cup, then the pressure is let off
    s.scatter(0.8, 3.2, () => 34, (t) => s.bubble(t, s.pick(0.15, 0.5), s.pick(700, 1900), 0.15))
    s.sweep(2.5, 1, 0.75, (t) => 5200 - 1900 * t, 0.7, hit(0.012, 0.24))
    s.soften(3)
    s.fade(0.2)
  }),
  sound('egg-crack', 'kitchen', 'Egg crack', 'eggcrack', 1, 'egg, shell, baking, cooking, kitchen', (s) => {
    const shell = (at: number, count: number, spread: number, gain: number) => {
      for (let j = 0; j < count; j++)
        s.snap(at + spread * s.pick(0, 1) ** 1.6, gain * s.pick(0.3, 1), s.pick(2000, 6500), 1.8, s.pick(0.001, 0.004), 0.0003)
    }
    // on the rim of the bowl, then the halves pulled apart, then the egg falls in
    s.ring(0.008, 1.3, [[610, 1, 0.012], [1320, 0.9, 0.012], [2850, 0.5, 0.008]])
    shell(0.008, 12, 0.035, 1.4)
    shell(0.27, 26, 0.16, 1.1)
    s.rub(0.27, 0.2, 0.12, [[1300, 0.8, 1]], arc(0.2, 0.08, 0.1))
    s.snap(0.61, 0.9, 520, 0.9, 0.018, 0.003)
    s.bubble(0.615, 0.2, 265, 0.03)
    s.bubble(0.665, 0.1, 430, 0.03)
    s.soften(1.8)
  }),
  sound('crunchy-bite', 'kitchen', 'Crunchy bite', 'crunch', 1.15, 'crunch, chips, eating, apple, snack', (s) => {
    const bite = (at: number, seconds: number, gain: number, top: number) => {
      // brittle cells break in an avalanche: dense at first, sizes far apart
      s.scatter(at, at + seconds, (t) => 420 * Math.exp((-2.2 * (t - at)) / seconds), (t) => {
        const size = s.pick(0, 1) ** 3
        s.snap(t, gain * (0.25 + 1.6 * size), s.pick(0.3, 1) * top, 1.2, 0.0012 + 0.004 * size, 0.0003)
      })
      s.rub(at, seconds, 0.2 * gain, [[480, 0.9, 1], [1250, 0.9, 0.6]], arc(seconds, 0.01, seconds * 0.7))
    }
    bite(0.004, 0.22, 1, 5600)
    // chewed with the mouth closed
    bite(0.52, 0.15, 0.55, 2500)
    bite(0.88, 0.14, 0.4, 2100)
    s.soften(1.5)
  }),
  sound('peeling', 'kitchen', 'Peeling', 'peeling', 2.2, 'peeler, potato, carrot, vegetable, kitchen', (s) => {
    for (let k = 0; k < 4; k++) {
      const at = 0.01 + k * 0.54
      const length = s.pick(0.3, 0.36)
      const stroke = arc(length, 0.05, 0.06)
      const speed = (t: number) => 150 + 210 * Math.sin((Math.PI * t) / length)
      const cut = s.slip(length, speed, 0.7, [[1700, 1.6, 0.7], [3300, 1.5, 1], [5900, 1.6, 0.6]])
      s.add(shape(cut, s.sr, stroke), at, 0.6)
      s.sweep(at, length, 0.45, (t) => 2100 + 3600 * t, 1.1, stroke)
      s.ring(at + length - 0.03, 0.35, [[2480, 1, 0.022], [4150, 0.6, 0.016]])
      s.snap(at + length - 0.03, 0.4, 3000, 1, 0.003)
      s.snap(at + length + 0.1, 0.16, 700, 0.9, 0.012, 0.003)
    }
    s.soften(2)
  }),
  sound('oven-timer', 'kitchen', 'Oven timer', 'oventime', 3, 'timer, bell, ding, ready, kitchen', (s) => {
    for (let k = 0; k < 8; k++) {
      s.snap(0.01 + k * 0.1, k % 2 ? 0.5 : 0.7, 3400, 1.6, 0.0022)
      s.ring(0.01 + k * 0.1, 0.25, [[1180, 1, 0.008], [2600, 1, 0.006]])
    }
    // one stroke on a small cup bell; each mode is a close pair, which beats
    const bell: Mode[] = [
      [2210, 1, 0.62], [2211.5, 0.2, 0.6], [5080, 0.5, 0.3], [5084, 0.1, 0.28], [8650, 0.2, 0.13], [1105, 0.12, 0.3],
    ]
    s.snap(0.84, 0.5, 4500, 0.9, 0.0025)
    s.ring(0.84, 0.8, bell, 0.0004)
    s.fade(0.5)
  }),
]

// prettier-ignore
const household: Sfx1Module[] = [
  sound('key-lock', 'home', 'Key in a lock', 'keylock', 1.2, 'key, lock, unlock, door, open', (s) => {
    const brass: Mode[] = [[2350, 1, 0.014], [4120, 0.7, 0.01], [6480, 0.4, 0.007]]
    s.rub(0.005, 0.24, 0.12, [[4200, 0.9, 1]], arc(0.24, 0.03, 0.04))
    // the teeth lift five pins, then the shoulder stops the key
    for (let j = 0; j < 9; j++) {
      const t = 0.015 + j * 0.024 + s.pick(-0.004, 0.004)
      s.ring(t, s.pick(0.3, 0.6), brass, 0.0003, s.pick(0.94, 1.08))
      s.snap(t, 0.35, 5200, 1.2, 0.0015)
    }
    s.ring(0.262, 0.8, [[1420, 1, 0.012], [3050, 0.8, 0.01]])
    s.rub(0.55, 0.22, 0.13, [[1900, 1.2, 1], [3600, 1.2, 0.5]], arc(0.22, 0.05, 0.03))
    for (const t of [0.6, 0.67, 0.72]) s.ring(t, 0.3, brass, 0.0004, 0.75)
    // the bolt drops back into the door
    const bolt: Mode[] = [[176, 1, 0.045], [395, 1, 0.034], [870, 0.8, 0.022], [1640, 0.7, 0.018], [2900, 0.4, 0.012]]
    s.ring(0.78, 1.7, bolt)
    s.snap(0.78, 1.1, 1900, 0.7, 0.005)
    s.ring(0.812, 0.6, bolt, 0.0006, 1.12)
    s.room(0.4, 0.4)
    s.soften(1.8)
  }),
  sound('door-creak', 'home', 'Door creak', 'creak', 2.4, 'creaky, squeak, hinge, haunted, horror', (s) => {
    const speed = (t: number) => 34 + 95 * Math.sin((Math.PI * t) / 2.35) ** 1.5 + 34 * Math.sin(5.2 * t + 0.6)
    const panel: Band[] = [[430, 7, 0.7], [890, 9, 1], [1560, 10, 0.8], [2480, 9, 0.5], [3900, 6, 0.25]]
    const hinge = s.slip(2.35, (t) => Math.max(18, speed(t)), 0.16, panel)
    s.add(shape(hinge, s.sr, (t) => arc(2.35, 0.12, 0.3)(t) * (0.7 + 0.3 * Math.sin(8.7 * t))), 0.01, 0.8)
    s.rub(0, 2.4, 0.03, [[1200, 0.6, 1]], arc(2.4, 0.2, 0.4))
    s.room(0.6, 0.6)
    s.soften(2)
    s.fade(0.1)
  }),
  sound('door-open', 'home', 'Door open', 'dooropen', 1.3, 'door, handle, enter, latch, room', (s) => {
    const latch: Mode[] = [[640, 0.8, 0.018], [1530, 1, 0.015], [2870, 0.7, 0.01]]
    s.rub(0.005, 0.1, 0.16, [[1800, 1, 1]], arc(0.1, 0.03, 0.04))
    s.ring(0.085, 0.9, latch)
    s.snap(0.085, 0.7, 2600, 0.8, 0.004)
    // the leaf comes off its seal, and the air follows it
    s.ring(0.2, 1.1, [[94, 1, 0.05], [187, 0.9, 0.04], [340, 0.6, 0.026]], 0.003)
    s.snap(0.2, 0.55, 700, 0.8, 0.012, 0.002)
    s.sweep(0.2, 0.95, 0.08, (t) => 320 + 480 * Math.sin((Math.PI * t) / 0.95), 0.8, arc(0.95, 0.25, 0.6))
    const groan = s.slip(0.5, (t) => 88 + 60 * t, 0.2, [[620, 6, 1], [1310, 8, 0.7], [2250, 7, 0.3]])
    s.add(shape(groan, s.sr, arc(0.5, 0.15, 0.25)), 0.42, 0.2)
    s.ring(0.36, 0.45, latch, 0.0006, 1.1)
    s.room(0.4, 0.45)
    s.soften(1.5)
  }),
  sound('light-switch', 'home', 'Light switch', 'lightsw', 0.18, 'switch, lamp, click, on, off', (s) => {
    const plate: Mode[] = [[330, 0.9, 0.016], [1120, 1, 0.009], [2340, 0.9, 0.007], [4100, 0.5, 0.004]]
    s.ring(0.004, 0.35, plate, 0.0004, 1.2)
    s.snap(0.004, 0.3, 3200, 1, 0.0015)
    // the spring throws the rocker over
    s.ring(0.02, 1.2, plate)
    s.snap(0.02, 1, 2700, 0.7, 0.003)
    s.ring(0.029, 0.45, plate, 0.0004, 0.9)
    s.room(0.35, 0.12)
    s.soften(3)
  }),
  sound('drawer', 'home', 'Drawer closing', 'drawer', 1.2, 'drawer, desk, cabinet, slide, furniture', (s) => {
    const slide = arc(0.72, 0.1, 0.08)
    s.rub(0.005, 0.72, 0.42, [[210, 1.1, 1], [520, 1.2, 0.8], [1350, 1, 0.45]], slide)
    // the rollers on their rail
    const rollers = s.slip(0.72, (t) => 34 + 62 * Math.sin((Math.PI * t) / 0.75), 0.5, [[380, 2.5, 1], [980, 2.5, 0.8], [2300, 2, 0.35]])
    s.add(shape(rollers, s.sr, slide), 0.005, 0.4)
    const box: Mode[] = [[118, 1, 0.055], [247, 1, 0.042], [505, 0.7, 0.028], [1080, 0.4, 0.015]]
    s.ring(0.72, 2.2, box, 0.0012)
    s.snap(0.72, 1.1, 1300, 0.7, 0.008)
    // what lies in it slides on
    for (let j = 0; j < 7; j++) s.ring(0.735 + 0.16 * s.pick(0, 1) ** 1.5, s.pick(0.1, 0.35), bar(s.pick(1200, 2300), 0.018))
    s.room(0.35, 0.35)
    s.soften(1.6)
  }),
  sound('tap-loop', 'home', 'Running tap', 'tap', 6, 'faucet, water, sink, running water, kitchen', (s) => {
    const wave = (t: number) => 1 + 0.07 * Math.sin(3.7 * t) + 0.05 * Math.sin(11.3 * t + 1)
    // the jet drums on the steel sink and breaks into splash
    s.rub(0, 6.25, 0.5, [[285, 9, 3.5], [640, 8, 2], [4300, 1, 0.5]], wave)
    s.scatter(0, 6.2, () => 35, (t) => s.bubble(t, s.pick(0.15, 0.8), 480 + 1500 * s.pick(0, 1) ** 1.5, 0.08))
  }),
  sound('shower-loop', 'home', 'Shower', 'shower', 7, 'water, bathroom, bath, washing, spray', (s) => {
    s.rub(0, 7.25, 0.55, [[1500, 0.6, 0.3], [4300, 0.6, 1], [7600, 0.8, 0.6]], (t) => 1 + 0.04 * Math.sin(2.9 * t))
    s.rub(0, 7.25, 0.12, [[240, 1.2, 1]], () => 1)
    // single drops on the tiles, each a slap, some with a ringing hollow
    s.scatter(0, 7.2, () => 170, (t) => s.snap(t, s.pick(0.2, 1.3), s.pick(1500, 5200), 1.2, 0.0025, 0.0004))
    s.scatter(0, 7.2, () => 16, (t) => s.bubble(t, s.pick(0.3, 0.9), s.pick(420, 1000), 0.1))
    s.room(0.5, 0.7)
  }),
  sound('toilet-flush', 'home', 'Toilet flush', 'flush', 3.5, 'toilet, bathroom, wc, water, restroom', (s) => {
    s.ring(0.008, 1, [[410, 1, 0.022], [980, 0.9, 0.016], [2100, 0.5, 0.01]])
    s.snap(0.008, 0.7, 1700, 0.8, 0.005)
    // the cistern empties; then the siphon draws and gulps air
    const surge = (t: number) => arc(3.35, 0.35, 2)(t) * (1 + 0.12 * Math.sin(9.5 * t))
    s.sweep(0.1, 3.35, 0.75, (t) => 420 + 520 * Math.exp(-(((t - 0.8) / 0.7) ** 2)), 0.7, surge)
    s.rub(0.1, 3.35, 0.32, [[2300, 0.7, 1], [4700, 0.8, 0.5]], (t) => surge(t) * Math.exp(-t / 1.7))
    s.scatter(0.3, 2.9, () => 55, (t) => s.bubble(t, s.pick(0.2, 0.8), s.pick(260, 900), 0.12))
    for (let t = 1.7; t < 2.85; t += s.pick(0.09, 0.15)) s.bubble(t, 1.5 * (1 - (t - 1.7) / 2), s.pick(125, 200), 0.3)
    s.room(0.4, 0.6)
    s.fade(0.5)
  }),
  sound('washing-loop', 'home', 'Washing machine', 'washing', 6, 'laundry, washer, drum, clothes, appliance', (s) => {
    s.hum(0.34, 100, [1, 0.7, 0.35, 0.4, 0.15, 0.2, 0.1, 0.1], 0.004, 5)
    s.hum(0.07, 417, [1, 0.4, 0.3], 0.01, 5)
    // five turns of the drum: the clothes climb, fall and slap in the water
    const turn = 6 / 5
    const slosh = (t: number) => 0.3 + 0.7 * Math.max(0, Math.sin((TAU * t) / turn - 0.9)) ** 2
    s.rub(0, 6.25, 0.3, [[480, 0.8, 1], [1300, 0.8, 0.6], [3000, 0.8, 0.2]], slosh)
    for (let k = 0; k < 5; k++) {
      const at = 0.62 + k * turn + s.pick(-0.03, 0.03)
      s.ring(at, 1.5, [[72, 1, 0.06], [141, 0.8, 0.05], [263, 0.5, 0.035]], 0.006)
      s.snap(at, 0.6, 480, 0.8, 0.03, 0.006)
      for (let j = 0; j < 9; j++) s.bubble(at + s.pick(0.02, 0.4), s.pick(0.15, 0.5), s.pick(280, 800), 0.12)
    }
  }),
  sound('vacuum-loop', 'home', 'Vacuum cleaner', 'vacuum', 6, 'vacuuming, cleaning, motor, carpet, appliance', (s) => {
    s.rub(0, 6.25, 0.6, [[260, 0.8, 0.8], [760, 0.7, 1], [2100, 0.7, 0.6], [4800, 0.8, 0.3]], () => 1)
    s.hum(0.42, 318, [1, 0.75, 0.3, 0.35, 0.2, 0.15, 0.3, 0.1], 0.004, 2)
    // the fan's nine blades
    s.hum(0.16, 318 * 9, [1, 0.25], 0.004, 2)
    s.hum(0.12, 100, [1, 0.6, 0.3])
  }),
  sound('hair-dryer-loop', 'home', 'Hair dryer', 'hairdry', 6, 'blow dryer, hair, salon, bathroom, appliance', (s) => {
    s.rub(0, 6.25, 0.7, [[1250, 0.7, 0.6], [2700, 0.7, 1], [5400, 0.7, 0.35]], () => 1)
    s.hum(0.24, 205, [0.6, 1, 0.5, 0.4, 0.3, 0.2], 0.003, 3)
    s.hum(0.22, 205 * 7, [1, 0.35, 0.15], 0.003, 3)
  }),
  sound('alarm-clock', 'home', 'Alarm clock', 'alarmclk', 3, 'alarm, wake up, morning, ringing, bell', (s) => {
    const cup = (f: number): Mode[] => [
      [f, 1, 0.16], [f * 1.006, 0.6, 0.15], [f * 2.31, 0.8, 0.1], [f * 3.94, 0.45, 0.06], [f * 5.8, 0.2, 0.03],
    ]
    // the hammer swings between two bells of slightly different size
    for (let k = 0; k < 66; k++) {
      const at = 0.01 + k * 0.0385 + s.pick(-0.0015, 0.0015)
      const g = s.pick(0.8, 1) * Math.min(1, 0.6 + k * 0.1)
      s.ring(at, 0.5 * g, cup(k % 2 ? 1490 : 1630), 0.0003)
      s.snap(at, 0.35 * g, 3900, 0.8, 0.002)
      s.ring(at, 0.35 * g, [[420, 1, 0.012], [905, 0.8, 0.01]])
    }
    s.soften(1.2)
    s.fade(0.15)
  }),
  sound('cuckoo-clock', 'home', 'Cuckoo clock', 'cuckooclock', 2.9, 'cuckoo, clock, hour, bird, time', (s) => {
    const pipe = (at: number, seconds: number, f: number) => {
      const n = Math.round(seconds * s.sr)
      // a stopped wooden pipe on a small bellows: odd harmonics, a breath before the tone
      const pitch = (t: number) => f * (1 - 0.035 * Math.exp(-t / 0.018) - 0.012 * (t / seconds) ** 3)
      s.add(tone(n, s.sr, pitch, arc(seconds, 0.03, 0.07), [1, 0.06, 0.2, 0.02, 0.05]), at)
      s.rub(at, seconds, 0.09, [[f, 5, 1], [3 * f, 4, 1], [3600, 0.8, 0.4]], arc(seconds, 0.012, 0.06))
      s.rub(at, 0.05, 0.16, [[3 * f, 2, 1]], arc(0.05, 0.008, 0.035))
    }
    for (const at of [0.01, 1.42]) {
      s.snap(at, 0.5, 1600, 1, 0.004)
      s.ring(at, 0.35, [[520, 1, 0.02], [1240, 0.7, 0.014]])
      pipe(at + 0.06, 0.25, 698)
      pipe(at + 0.4, 0.4, 554)
      // the strike on the wire gong
      s.ring(at + 0.44, 0.14, [[392, 1, 0.4], [986, 0.8, 0.3], [1833, 0.5, 0.2], [2950, 0.25, 0.1]])
    }
    s.room(0.4, 0.5)
    s.fade(0.3)
  }),
  sound('clock-chime', 'home', 'Clock chime', 'clockchm', 3.5, 'grandfather clock, hour, strike, bell, time', (s) => {
    // a clamped rod: 1, 6.27, 17.5, 34.4; its lowest mode is hardly heard, each other one beats
    const rod: Mode[] = [
      [67, 0.25, 1], [420, 1, 1.1], [421.3, 0.7, 1], [1176, 0.75, 0.6], [1179, 0.5, 0.55], [2304, 0.4, 0.28], [3790, 0.2, 0.12], [210, 0.35, 0.9],
    ]
    for (const [t, g] of [[0.01, 0.9], [1.45, 1]] as const) {
      s.ring(t, g, rod, 0.0012)
      s.snap(t, 0.5, 1500, 0.8, 0.005)
      s.ring(t, 0.5, [[165, 1, 0.05], [310, 0.7, 0.035]], 0.002)
    }
    s.room(0.35, 0.8)
    s.fade(1)
  }),
  sound('broom', 'home', 'Broom', 'broom', 2.3, 'sweep, sweeping, cleaning, floor, brush', (s) => {
    for (let k = 0; k < 3; k++) {
      const at = 0.01 + k * 0.76
      const length = 0.56
      const stroke = (t: number) => arc(length, 0.16, 0.3)(t)
      s.sweep(at, length, 0.45, (t) => 1500 + 3300 * Math.sin((Math.PI * t) / length), 0.6, stroke)
      // the bristles let go one by one
      s.scatter(at, at + length, (t) => 60 + 620 * stroke(t - at), (t) =>
        s.snap(t, s.pick(0.15, 0.9), s.pick(1800, 6500), 1.3, 0.0014, 0.0003))
      s.snap(at + 0.02, 0.35, 420, 0.9, 0.014, 0.004)
    }
  }),
  sound('curtain', 'home', 'Curtain', 'curtain', 1.2, 'curtains, drapes, window, rail, fabric', (s) => {
    const pull = arc(0.95, 0.12, 0.3)
    s.sweep(0, 1.1, 0.12, (t) => 900 + 1500 * Math.sin((Math.PI * t) / 1.1), 0.6, arc(1.1, 0.15, 0.5))
    const rings = s.slip(0.95, (t) => 14 + 30 * pull(t), 0.7, [[2700, 3, 1], [4600, 3.5, 0.8], [7300, 3, 0.4]])
    s.add(shape(rings, s.sr, pull), 0.01, 0.35)
    // the rings meet at the end of the rail
    for (let j = 0; j < 9; j++) {
      const t = 0.72 + 0.032 * j + s.pick(0, 0.015)
      s.ring(t, s.pick(0.6, 1.3) * (1 - j * 0.07), [[2640, 1, 0.03], [4710, 0.8, 0.022], [7250, 0.4, 0.013]], 0.0003, s.pick(0.94, 1.07))
    }
    s.soften(3.5)
    s.fade(0.2)
  }),
  sound('bed-creak', 'home', 'Bed creak', 'bedcreak', 1.6, 'bed, mattress, springs, squeak, bedroom', (s) => {
    // the weight goes down, and the springs answer: short squeaks gliding up, then down
    s.ring(0.01, 1.2, [[84, 1, 0.07], [163, 0.7, 0.05]], 0.008)
    s.rub(0.01, 0.5, 0.17, [[600, 0.7, 1], [1700, 0.8, 0.3]], arc(0.5, 0.08, 0.35))
    const squeak = (at: number, seconds: number, from: number, to: number, gain: number) => {
      const glide = (t: number) => from + (to - from) * Math.sin((Math.PI * t) / (1.6 * seconds))
      const x = s.slip(seconds, glide, 0.05, [[1150, 5, 0.8], [2050, 7, 1], [3250, 7, 0.6]])
      s.add(shape(x, s.sr, arc(seconds, 0.03, 0.08)), at, gain)
    }
    squeak(0.05, 0.27, 290, 430, 0.5)
    squeak(0.3, 0.14, 350, 520, 0.24)
    squeak(0.72, 0.3, 400, 270, 0.42)
    squeak(1.05, 0.18, 460, 330, 0.2)
    s.ring(0.74, 0.6, [[97, 1, 0.06], [188, 0.7, 0.04]], 0.008)
    for (const t of [0.12, 0.41, 0.83, 1.28]) s.ring(t, 0.2, [[720, 1, 0.05], [1630, 0.7, 0.04]], 0.001, s.pick(0.9, 1.15))
    s.room(0.35, 0.3)
    s.fade(0.12)
  }),
  sound('hook-and-loop-tape', 'objects', 'Hook-and-loop tape', 'hookloop', 0.85, 'rip, strap, fastener, open, tear', (s) => {
    // hundreds of hooks let go one after another, faster and faster
    const pull = (t: number) => 0.45 + 0.55 * (t / 0.75) ** 1.5
    s.scatter(0.004, 0.76, (t) => 1500 * pull(t), (t) => {
      const size = s.pick(0, 1) ** 2
      s.snap(t, pull(t) * (0.3 + size), s.pick(1300, 7200), 1.1, 0.0008 + 0.0012 * size, 0.0002)
    })
    s.sweep(0, 0.77, 0.3, (t) => 1500 + 2300 * pull(t), 0.7, (t) => pull(t) * arc(0.77, 0.02, 0.02)(t))
    s.snap(0.762, 1.5, 1500, 0.7, 0.008)
  }),
  sound('scissors', 'objects', 'Scissors', 'scissors', 1.05, 'cut, snip, hair, paper, craft', (s) => {
    for (const [at, g] of [[0.005, 0.9], [0.52, 1]] as const) {
      // open: a light rub; shut: the edges slide past each other, then the grips meet
      s.sweep(at, 0.13, 0.13 * g, (t) => 5200 - 9000 * t, 1.6, arc(0.13, 0.04, 0.05))
      s.sweep(at + 0.17, 0.16, 0.6 * g, (t) => 3000 + 24000 * t, 2, (t) => (t / 0.16) ** 1.2 * arc(0.16, 0.02, 0.012)(t))
      s.scatter(at + 0.17, at + 0.325, () => 330, (t) => s.snap(t, 0.5 * g, s.pick(2500, 6000), 1.5, 0.0012))
      s.ring(at + 0.328, 0.9 * g, [[2870, 1, 0.03], [4950, 0.8, 0.028], [7900, 0.5, 0.018]], 0.0003)
      s.snap(at + 0.328, 1 * g, 2200, 0.8, 0.003)
    }
    s.soften(1.6)
  }),
  sound('tape-pull', 'objects', 'Packing tape', 'tapepull', 1.3, 'tape, parcel, box, moving, sticky tape', (s) => {
    // the glue lets go in jerks; the free band of tape sounds with them
    const speed = (t: number) => 210 + 330 * Math.sin((Math.PI * t) / 1.5) + 70 * Math.sin(23 * t)
    const jerks = s.slip(1.02, speed, 0.45, [[1050, 1.5, 0.7], [2350, 1.6, 1], [4100, 1.3, 0.9], [7000, 1.2, 0.5]])
    s.add(shape(jerks, s.sr, arc(1.02, 0.05, 0.03)), 0.005, 0.8)
    s.sweep(0.005, 1.02, 0.35, (t) => 2200 + 1500 * t, 0.7, arc(1.02, 0.08, 0.03))
    // torn off on the teeth
    for (let j = 0; j < 14; j++) s.snap(1.09 + j * 0.0045, 1.2, s.pick(2500, 6500), 1.2, 0.0025)
    s.snap(1.155, 1, 1300, 0.8, 0.009)
  }),
  sound('spray-can', 'objects', 'Spray can', 'spraycan', 2.4, 'spray, paint, aerosol, graffiti, hiss', (s) => {
    // the mixing ball in the shaken can
    const can: Mode[] = [[1260, 0.8, 0.03], [2480, 1, 0.026], [3950, 0.8, 0.018], [6100, 0.4, 0.01]]
    for (let k = 0; k < 7; k++) {
      const at = 0.01 + k * 0.118 + s.pick(-0.008, 0.008)
      s.ring(at, s.pick(0.8, 1.2), can, 0.0004, k % 2 ? 1 : 0.93)
      s.snap(at, 0.6, 3000, 0.8, 0.003)
      s.ring(at + s.pick(0.025, 0.04), 0.3, can, 0.0004, 1.05)
    }
    s.snap(1.1, 0.5, 2200, 1, 0.004)
    s.rub(1.1, 1.25, 0.62, [[3600, 0.7, 0.6], [6800, 0.6, 1]], (t) => arc(1.25, 0.012, 0.05)(t) * (0.85 + 0.3 * Math.exp(-t / 0.08)))
    s.fade(0.05)
  }),
  sound('match-strike', 'objects', 'Match strike', 'match', 1.7, 'match, fire, light, flame, ignite', (s) => {
    const rough = s.slip(0.17, (t) => 700 + 2500 * t, 0.8, [[2300, 1.2, 0.8], [4600, 1, 1]])
    s.add(shape(rough, s.sr, arc(0.17, 0.02, 0.03)), 0.004, 0.75)
    // the head flares: a rush of gas that sinks to a small flame
    s.sweep(0.15, 1.5, 1, (t) => 900 + 3600 * Math.exp(-t / 0.16), 0.55, (t) => Math.min(1, t / 0.045) * (Math.exp(-t / 0.17) + 0.09))
    s.rub(0.15, 1.5, 0.5, [[230, 0.7, 1]], (t) => Math.min(1, t / 0.06) * (Math.exp(-t / 0.22) + 0.1))
    s.scatter(0.16, 1.5, (t) => 12 + 190 * Math.exp(-(t - 0.16) / 0.14), (t) => s.snap(t, s.pick(0.2, 0.8) * (0.3 + Math.exp(-t / 0.4)), s.pick(1800, 6000), 1.3, 0.002))
    s.fade(0.45)
  }),
  sound('glass-break', 'objects', 'Glass break', 'glassbrk', 1.9, 'shatter, smash, window, crash, broken', (s) => {
    s.ring(0.006, 1.6, [[190, 1, 0.03], [420, 0.9, 0.028], [960, 0.7, 0.02]])
    s.snap(0.006, 2.2, 2600, 0.5, 0.012)
    s.rub(0.006, 0.6, 1, [[3800, 0.6, 1], [7000, 0.7, 0.8]], hit(0.002, 0.07))
    // the pieces fall and break again: ever fewer, ever smaller
    s.scatter(0.02, 1.75, (t) => 6 + 190 * Math.exp(-t / 0.27), (t) => {
      const f = s.pick(1900, 5200) * (1 + 0.25 * t)
      const tau = s.pick(0.012, 0.07)
      const g = s.pick(0.15, 0.7) * (0.35 + Math.exp(-t / 0.4))
      s.ring(t, g, [[f, 1, tau], [f * 1.58, 0.7, tau * 0.8], [f * 2.41, 0.45, tau * 0.5]], 0.0002)
      s.snap(t, 0.5 * g, 6000, 0.9, 0.0015, 0.0002)
    })
    s.room(0.35, 0.5)
    s.soften(1.7)
    s.fade(0.2)
  }),
]

export const home: Sfx1Module[] = [...kitchen, ...household]
