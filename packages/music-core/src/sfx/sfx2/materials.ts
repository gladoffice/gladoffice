// SPDX-License-Identifier: Apache-2.0
/**
 * Materials and what is done to them: struck, dropped, scraped, rolled, broken, walked on
 * (docs/spec/sound-effects.md, How they are made). A body is a set of modes: the ratios come
 * from its shape (bar, tube, rim, plate, lump), the decays from its material's loss factor,
 * and the time of contact decides how many of them a blow reaches. Scrapes and rolls drive
 * the same modes with roughness or with stick and slip; loose stuff is a cloud of grains.
 */
import { mulberry32, type Random } from '../../synth/prng'
import { buffer, hit, lowpass, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import type { Sfx1Category, Sfx1Module } from '../sfx1/types'

type Curve = (t: number) => number
/** Hz, amplitude, decay time constant (s) */
type Mode = readonly [f: number, amp: number, tau: number]
/** a noise band: centre (Hz), Q, gain */
type Band = readonly [f: number, q: number, gain: number]
/** decay rate (1/s) = support + π f × loss factor */
type Material = readonly [support: number, loss: number]

const WOOD: Material = [14, 0.016]
const STEEL: Material = [2, 0.0007]
const TIN: Material = [14, 0.003]
const GLASS: Material = [7, 0.0022]
const CHINA: Material = [16, 0.0034]
const STONE: Material = [38, 0.008]
const ICE: Material = [28, 0.007]
const PLASTIC: Material = [28, 0.045]
const CARD: Material = [40, 0.07]

/** a free bar in bending */
const BAR = [1, 2.756, 5.404, 8.933, 13.34]
/** a tube: a bar whose upper modes are lowered by shear, and its first ring modes */
const TUBE = [1, 2.61, 4.72, 6.1, 7.25, 9.9, 12.4, 15.8]
/** the rim of a glass or a bottle: (n² − 1)-like */
const RIM = [1, 2.32, 4.25, 6.63, 9.38, 12.2]
/** a solid lump: close, uneven modes */
const LUMP = [1, 1.37, 1.72, 2.18, 2.61, 3.3, 4.1, 5.2]
/** a plate held at its edges, sides 1 : 0.7 */
const PLATE = [1, 1.99, 2.63, 3.63, 3.66, 5.34, 5.65, 6.32, 7.99, 8.03, 9.4, 11.3]

const body = (
  f: number,
  ratios: readonly number[],
  [support, loss]: Material,
  tilt = 0.5,
): Mode[] => ratios.map((r) => [f * r, r ** -tilt, 1 / (support + Math.PI * f * r * loss)])

/** the same modes held or touching something: every decay × `k` */
const damped = (modes: readonly Mode[], k: number): Mode[] =>
  modes.map(([f, amp, tau]) => [f, amp, tau * k])

/** straight lines through `[time, value]` points */
const line =
  (...points: (readonly [number, number])[]): Curve =>
  (t) => {
    let [t0, v0] = points[0]!
    for (const [t1, v1] of points) {
      if (t < t1) return t1 > t0 ? v0 + ((v1 - v0) * Math.max(0, t - t0)) / (t1 - t0) : v1
      t0 = t1
      v0 = v1
    }
    return v0
  }

/** one push: 0 → 1 → 0 over `long` seconds, flatter as `power` gets smaller */
const push =
  (long: number, power: number): Curve =>
  (t) =>
    Math.sin(Math.PI * Math.min(1, Math.max(0, t / long))) ** power

/** scaled to an RMS of 1, so that the gains of a sound's layers compare */
function level(x: Signal): Signal {
  let sum = 0
  for (const v of x) sum += v * v
  const gain = 1 / (Math.sqrt(sum / x.length) || 1)
  return x.map((v) => v * gain)
}

class Bench {
  readonly out: Signal
  /** drawn apart from the noise, so that the events are the same at every sample rate */
  private readonly events: Random

  constructor(
    readonly sr: number,
    private readonly rng: Random,
    readonly seconds: number,
  ) {
    this.events = mulberry32(Math.floor(rng.next() * 2 ** 32))
    this.out = buffer(seconds, sr)
  }

  pick(a: number, b: number): number {
    return a + (b - a) * this.events.next()
  }

  /** calls `at` at random moments, `rate(t)` a second on average */
  scatter(from: number, to: number, rate: Curve, at: (t: number) => void) {
    let t = from
    for (;;) {
      t -= Math.log(1 - this.events.next()) / Math.max(1, rate(t))
      if (t >= to) return
      at(t)
    }
  }

  /** a thing let fall: contacts whose spacing and speed shrink by the restitution `e` */
  bounce(first: number, gap: number, e: number, at: (t: number, speed: number) => void) {
    let t = first
    let speed = 1
    let wait = gap
    while (wait > 0.012 && t < this.seconds - 0.05) {
      at(t, speed)
      t += wait
      speed *= e
      wait *= e * this.pick(0.9, 1.08)
    }
  }

  /** a blow: every mode under the spectrum of a half-sine contact, at a random place on the body */
  strike(at: number, gain: number, modes: readonly Mode[], contact = 0.0004, pitch = 1) {
    const { out, sr } = this
    for (const [f0, amp, tau] of modes) {
      const f = f0 * pitch
      const place = this.pick(0.35, 1)
      if (f > sr * 0.45) continue
      const u = 2 * f * contact
      const reach =
        Math.abs(u - 1) < 0.02 ? 0.785 : Math.abs(Math.cos((Math.PI * u) / 2) / (1 - u * u))
      const w = (2 * Math.PI * f) / sr
      const r = Math.exp(-1 / (tau * sr))
      const k = 2 * r * Math.cos(w)
      const from = Math.round(at * sr)
      const to = Math.min(out.length, from + Math.round(7 * tau * sr))
      const soft = Math.exp(-1 / (0.4 * contact * sr))
      let y1 = 0
      let y = gain * amp * reach * place * Math.sin(w)
      let dull = 1
      for (let i = from; i < to; i++) {
        out[i] = out[i]! + y * (1 - dull)
        // without the cut it would crawl through denormal numbers
        dull = dull > 1e-6 ? dull * soft : 0
        const next = k * y - r * r * y1
        y1 = y
        y = next
      }
    }
  }

  /** noise through bands, RMS 1 before its envelope */
  air(at: number, gain: number, seconds: number, bands: readonly Band[], envelope: Curve) {
    const source = noise(Math.max(16, Math.round(seconds * this.sr)), this.rng)
    const x = new Float64Array(source.length)
    for (const [f, q, g] of bands) mix(x, svf(source, this.sr, 'band', f, q), this.sr, 0, g)
    mix(this.out, shape(level(x), this.sr, envelope), this.sr, at, gain)
  }

  /** a burst of noise: the crushed surface under a blow */
  puff(at: number, gain: number, f: number, q: number, tau: number, attack = 0.0006) {
    this.air(at, gain, attack + 7 * tau, [[f, q, 1]], hit(attack, tau))
  }

  /** one grain: a tiny ringing contact */
  grain(at: number, gain: number, f: number, tau: number) {
    const { out, sr } = this
    const phase = this.pick(0, 6.28)
    if (f > sr * 0.45) return
    const w = (2 * Math.PI * f) / sr
    const from = Math.round(at * sr)
    const n = Math.min(out.length - from, Math.round(6 * tau * sr))
    const rise = Math.max(1, 0.00012 * sr)
    const k = Math.exp(-1 / (tau * sr))
    let a = gain
    for (let i = 0; i < n; i++) {
      out[from + i] = out[from + i]! + a * Math.sin(phase + w * i) * Math.min(1, i / rise)
      a *= k
    }
  }

  /** a cloud of grains between two pitches; most are weak and a few strong (u^`rare`) */
  grains(
    from: number,
    to: number,
    gain: Curve,
    rate: Curve,
    [low, high]: readonly [number, number],
    tau: number,
    rare = 3,
  ) {
    this.scatter(from, to, rate, (t) => {
      const f = low * (high / low) ** this.pick(0, 1)
      this.grain(t, gain(t) * this.pick(0, 1) ** rare, f, tau * this.pick(0.5, 1.5))
    })
  }

  /** `force` through a body's modes, RMS 1 × `gain` */
  drive(at: number, gain: number, force: Signal, modes: readonly Mode[]) {
    const { sr } = this
    const sum = new Float64Array(force.length)
    for (const [f, amp, tau] of modes) {
      if (f > sr * 0.45) continue
      const w = (2 * Math.PI * f) / sr
      const r = Math.exp(-1 / (tau * sr))
      const k = 2 * r * Math.cos(w)
      const a = amp * Math.sin(w)
      let y1 = 0
      let y2 = 0
      for (let i = 0; i < force.length; i++) {
        const y = a * force[i]! + k * y1 - r * r * y2
        sum[i] = sum[i]! + y
        y2 = y1
        y1 = y
      }
    }
    mix(this.out, level(sum), sr, at, gain)
  }

  /** a rough surface passing under a load */
  rough(seconds: number, load: Curve, cutoff = 9000): Signal {
    const n = Math.round(seconds * this.sr)
    return shape(lowpass(noise(n, this.rng), this.sr, cutoff), this.sr, load)
  }

  /** stick and slip: a release `rate(t)` times a second, uneven in time and size */
  slip(seconds: number, rate: Curve, uneven: number, load: Curve): Signal {
    const x = buffer(seconds, this.sr)
    let t = 0.002
    while (t < seconds - 0.001) {
      const i = Math.floor(t * this.sr)
      const part = t * this.sr - i
      const a = load(t) * this.pick(1 - uneven, 1)
      x[i] = x[i]! + a * (1 - part)
      x[i + 1] = x[i + 1]! + a * part
      t += (1 + uneven * this.pick(-0.6, 0.6)) / rate(t)
    }
    return x
  }

  /** the room: walls at six distances that feed each other, silent `t60` seconds later */
  room(wet: number, t60: number, bright = 5000) {
    const { out, sr } = this
    const dry = lowpass(out, sr, bright)
    const walls = [0.0053, 0.0089, 0.0137, 0.0191, 0.0263, 0.0347].map((d) => ({
      line: new Float64Array(Math.round(d * sr)),
      keep: 10 ** ((-3 * d) / t60),
      at: 0,
    }))
    // so that the echoes together have the energy of the sound × wet²
    const k = wet * Math.sqrt((1 - walls[3]!.keep ** 2) / walls.length)
    const heard = new Float64Array(walls.length)
    for (let i = 0; i < dry.length; i++) {
      let sum = 0
      walls.forEach((wall, j) => {
        heard[j] = wall.line[wall.at]! * wall.keep
        sum += heard[j]!
      })
      walls.forEach((wall, j) => {
        // a Householder reflection: it mixes the walls and loses nothing
        wall.line[wall.at] = dry[i]! + heard[j]! - sum / 3
        wall.at = (wall.at + 1) % wall.line.length
      })
      out[i] = out[i]! + k * (heard[0]! - heard[1]! + heard[2]! - heard[3]! + heard[4]! - heard[5]!)
    }
  }

  /** what soft matter swallows: two poles down from `cutoff` */
  muffle(cutoff: number) {
    this.out.set(lowpass(lowpass(this.out, this.sr, cutoff), this.sr, cutoff))
  }

  /** rounds the highest peaks: a short blow is all peak and would come out too quiet */
  soften(drive: number) {
    let peak = 0
    for (const v of this.out) peak = Math.max(peak, Math.abs(v))
    const k = drive / (peak || 1)
    for (let i = 0; i < this.out.length; i++) this.out[i] = Math.tanh(this.out[i]! * k)
  }
}

function sound(
  id: string,
  category: Sfx1Category,
  label: string,
  file: string,
  seconds: number,
  tags: string,
  make: (b: Bench) => void,
): Sfx1Module {
  return {
    info: {
      id,
      category,
      label,
      file: `${file}.wav`,
      seconds,
      loop: false,
      tags: tags.split(', '),
      author: 'Claude Opus 5.6 medium',
    },
    recipe(sr, rng, length) {
      const b = new Bench(sr, rng, length)
      make(b)
      return b.out
    },
  }
}

/** a walk: `step` for each foot, its weight and side a little different every time */
function walk(b: Bench, pace: number, step: (t: number, weight: number, side: number) => void) {
  for (let k = 0; 0.02 + k * pace < b.seconds - 0.3; k++)
    step(0.02 + k * pace + b.pick(-0.012, 0.012), b.pick(0.82, 1), k % 2 ? 1.07 : 0.96)
}

/** a wooden floor over joists */
const FLOOR: Mode[] = [
  [92, 1, 0.045],
  [148, 0.9, 0.036],
  [236, 0.7, 0.026],
  [410, 0.4, 0.016],
]
/** a link of chain, touching its neighbours */
const LINK = damped(body(2350, [1, 1.43, 2.12, 2.71, 3.4], STEEL, -0.4), 0.14)

// one line per layer of a sound; the formatter would give every number pair its own
// prettier-ignore
export const materials: Sfx1Module[] = [
  // ── wood ──
  sound('wood-hit', 'objects', 'Blow on wood', 'woodhit', 0.5, 'wood, plank, hit, knock, block', (b) => {
    b.strike(0.004, 1, body(262, BAR, WOOD, 0.3), 0.0005)
    b.strike(0.004, 0.7, body(415, PLATE, WOOD, 0.7), 0.0005)
    b.puff(0.004, 0.35, 1900, 0.7, 0.004)
    b.room(0.28, 0.3)
    b.soften(2.2)
  }),
  sound('plank-drop', 'objects', 'Plank drop', 'plank', 1.05, 'wood, plank, drop, fall, board', (b) => {
    const plank = body(118, BAR, WOOD, 0.1)
    b.bounce(0.01, 0.24, 0.62, (t, v) => {
      b.strike(t, v, plank, 0.0006, b.pick(0.97, 1.03))
      b.strike(t, 0.6 * v, FLOOR, 0.002)
      b.puff(t, 0.4 * v, 1300, 0.6, 0.005)
      // the far end slaps down a moment later
      b.strike(t + 0.045 + 0.05 * v, 0.6 * v, plank, 0.0005)
    })
    b.room(0.35, 0.45)
    b.soften(2)
  }),
  sound('wood-tap', 'objects', 'Taps on wood', 'tapwood', 1, 'wood, tap, table, desk, fingers', (b) => {
    const table = body(540, PLATE, WOOD, 0.3)
    for (const [t, v] of [[0.005, 0.8], [0.19, 0.75], [0.375, 0.8], [0.56, 1]] as const) {
      b.strike(t, v, table, 0.0003, b.pick(0.98, 1.02))
      b.strike(t, 0.4 * v, [[172, 1, 0.022]], 0.0008)
      b.puff(t, 0.25 * v, 3600, 0.8, 0.0018)
    }
    b.room(0.2, 0.25)
    b.soften(2.4)
  }),
  sound('chair-scrape', 'objects', 'Chair scrape', 'chair', 1.4, 'chair, wood, scrape, drag, floor', (b) => {
    const load = line([0, 0], [0.06, 0.9], [0.4, 0.6], [0.55, 1], [1.1, 0.8], [1.22, 0])
    const judder = line([0, 95], [0.35, 150], [0.55, 112], [1.2, 178])
    const legs: Mode[] = [[186, 1, 0.022], [318, 0.9, 0.018], [585, 0.8, 0.012], [960, 0.6, 0.008], [1720, 0.4, 0.005]]
    b.drive(0, 1, b.slip(1.4, judder, 0.35, load), legs)
    b.drive(0, 0.35, b.rough(1.4, load), [...legs, [2900, 1.2, 0.002]])
    b.strike(1.235, 3, FLOOR, 0.0015)
    b.room(0.4, 0.4)
  }),
  sound('wood-roll', 'objects', 'Wooden ball rolling', 'woodroll', 2.8, 'ball, roll, rolling, wood, floor', (b) => {
    const speed = line([0, 1], [2.35, 0.42])
    const load: Curve = (t) =>
      t > 2.36 ? 0 : Math.min(1, t / 0.08) * speed(t) * (1 + 0.45 * Math.cos(2 * Math.PI * (6.4 * t - 0.8 * t * t)))
    b.drive(0, 1, b.rough(2.8, load, 1400), body(205, PLATE, WOOD, 0.9))
    const ball = body(350, BAR, WOOD, 0.4)
    b.scatter(0.02, 2.34, (t) => 34 * speed(t), (t) => b.strike(t, 1.6 * speed(t) * b.pick(0.1, 1) ** 2, ball, 0.0009))
    // the wall, and back a little
    b.strike(2.38, 5, ball, 0.0006)
    b.strike(2.38, 3, FLOOR, 0.002)
    b.strike(2.56, 1.5, ball, 0.0008)
    b.room(0.35, 0.4)
  }),
  sound('stick-snap', 'nature', 'Stick snap', 'stick', 0.62, 'wood, stick, twig, break, snap', (b) => {
    const half = body(610, BAR, WOOD, 0.1)
    for (const [t, v] of [[0.005, 0.14], [0.052, 0.1], [0.083, 0.22], [0.112, 0.3], [0.131, 1]] as const) {
      b.puff(t, 0.8 * v, 2600, 0.5, 0.0035, 0.0002)
      b.strike(t, 1.2 * v, half, 0.00012, b.pick(0.9, 1.2))
    }
    b.strike(0.139, 0.7, half, 0.00015, 1.43)
    // fibres that let go last
    b.grains(0.135, 0.3, (t) => 0.5 * Math.exp((0.135 - t) / 0.05), () => 220, [1500, 7000], 0.0012)
    b.room(0.22, 0.35)
    b.soften(2.6)
  }),
  sound('floorboard', 'home', 'Floorboard creak', 'floorbrd', 1.7, 'floor, creak, creaky, old house, wood', (b) => {
    b.strike(0.006, 1.6, FLOOR, 0.006)
    const load = line([0, 0], [0.12, 0.2], [0.35, 0.9], [0.62, 0.5], [0.8, 1], [1.2, 0.5], [1.45, 0])
    const rate = line([0, 26], [0.35, 44], [0.62, 31], [0.85, 78], [1.2, 52], [1.5, 24])
    b.drive(0, 1, b.slip(1.7, rate, 0.3, load), [[290, 0.7, 0.012], [640, 1, 0.009], [1180, 0.8, 0.006], [2150, 0.45, 0.004]])
    b.room(0.35, 0.4)
    b.soften(1.6)
  }),
  // ── metal ──
  sound('metal-pipe', 'objects', 'Metal pipe falling', 'pipe', 2.5, 'metal, pipe, drop, clang, fall', (b) => {
    const pipe = body(236, TUBE, STEEL, -0.45)
    b.bounce(0.004, 0.34, 0.68, (t, v) => {
      b.strike(t, v, pipe, 0.00016)
      b.puff(t, 0.25 * v, 3200, 0.6, 0.004)
      b.strike(t + 0.06 + 0.07 * v, 0.6 * v, pipe, 0.0002, 1.004)
    })
    b.room(0.5, 0.9)
    b.soften(1.6)
  }),
  sound('metal-scrape', 'objects', 'Metal scrape', 'mtscrape', 1.5, 'metal, scrape, scratch, drag, steel', (b) => {
    const load = line([0, 0], [0.07, 0.8], [0.3, 0.6], [0.7, 1], [1.2, 0.7], [1.38, 0])
    const squeal = line([0, 1240], [0.5, 1390], [0.9, 1290], [1.4, 1560])
    b.drive(0, 1, b.rough(1.5, load, 14000), body(410, PLATE, TIN, -0.4))
    b.drive(0, 0.7, b.slip(1.5, squeal, 0.08, load), [[1380, 1, 0.002], [2790, 0.9, 0.002], [4180, 0.6, 0.0015], [5600, 0.5, 0.001]])
    b.air(0, 0.35, 1.5, [[5200, 0.6, 1]], load)
    b.room(0.35, 0.5, 8000)
  }),
  sound('anvil', 'objects', 'Anvil', 'anvil', 2.4, 'metal, anvil, blacksmith, forge, hammer', (b) => {
    const anvil: Mode[] = [[742, 0.35, 0.2], [1486, 0.8, 0.34], [2310, 1, 0.42], [3275, 0.75, 0.33], [4390, 0.55, 0.24], [5820, 0.4, 0.16], [7600, 0.25, 0.1]]
    // the blow, the hammer let bounce on the face, and the next blow
    for (const [t, v] of [[0.004, 1], [0.56, 0.4], [0.7, 0.26], [0.81, 0.15], [1.12, 1]] as const) {
      b.strike(t, v, anvil, 0.00012)
      b.strike(t, 0.5 * v, [[188, 1, 0.03], [395, 0.8, 0.02]], 0.0005)
      b.puff(t, 0.3 * v, 4200, 0.6, 0.0022)
    }
    b.room(0.3, 0.6, 8000)
    b.soften(1.6)
  }),
  sound('tin-can', 'objects', 'Tin can', 'tincan', 1.8, 'can, tin, metal, kick, clatter', (b) => {
    const can = body(830, RIM, TIN, 0)
    b.strike(0.004, 1.3, can, 0.0005)
    b.strike(0.004, 1, [[310, 1, 0.02]], 0.001)
    b.scatter(0.1, 1.5, (t) => 15 + 9 * t, (t) => {
      const v = Math.exp(-t / 0.75) * b.pick(0.25, 1)
      b.strike(t, v, can, 0.00015, b.pick(0.985, 1.015))
      b.puff(t, 0.12 * v, 4200, 0.7, 0.002)
    })
    b.room(0.2, 0.4)
    b.soften(1.6)
  }),
  sound('lid-spin', 'kitchen', 'Pan lid spinning', 'lidspin', 3.2, 'metal, lid, pan, wobble, spinning', (b) => {
    // a disc settling knocks ever faster and softer, then stops dead (Euler's disc)
    const end = 2.85
    const lid = damped(body(455, [1, 1.73, 2.32, 3.9, 4.25, 6.1, 6.63, 9.4], STEEL, 0.1), 0.35)
    b.strike(0.004, 1.5, lid, 0.0002)
    let t = 0.16
    while (t < end) {
      const left = (end - t) / end
      b.strike(t, (0.2 + 0.6 * left) * b.pick(0.7, 1), lid, 0.0003, 1.012 - 0.012 * left)
      t += 0.13 * left ** 0.75 + 0.011
    }
    b.puff(end, 0.5, 1500, 0.6, 0.008)
    b.room(0.25, 0.5)
    b.soften(1.5)
  }),
  // ── glass ──
  sound('glass-tap', 'objects', 'Taps on glass', 'glasstap', 0.95, 'glass, tap, spoon, toast, tink', (b) => {
    const glass = body(1640, RIM, GLASS, 0.1)
    for (const [t, v] of [[0.004, 0.8], [0.2, 0.75], [0.4, 1]] as const) {
      b.strike(t, v, glass, 0.00013)
      // the spoon's own tick
      b.strike(t, 0.35 * v, [[4720, 1, 0.012]], 0.0001)
    }
    b.room(0.15, 0.35, 9000)
    b.soften(1.5)
  }),
  sound('glass-squeak', 'objects', 'Squeaky glass', 'squeaky', 1.5, 'glass, squeak, window, wipe, clean', (b) => {
    for (const [at, long, low, high] of [[0.01, 0.36, 760, 1090], [0.5, 0.3, 900, 1280], [0.95, 0.42, 720, 1190]] as const) {
      const load = push(long, 0.6)
      const pitch: Curve = (t) => (low + (high - low) * Math.sin((1.95 * t) / long)) * (1 + 0.012 * Math.sin(180 * t))
      b.drive(at, 1, b.slip(long, pitch, 0.05, load), [[980, 1, 0.0012], [2150, 0.8, 0.001], [3900, 0.4, 0.0008]])
      b.air(at, 0.08, long, [[3400, 0.7, 1]], load)
    }
    b.room(0.25, 0.4)
  }),
  sound('glass-crack', 'objects', 'Glass crack', 'glasscrk', 1.4, 'glass, crack, window, screen, windscreen', (b) => {
    const pane = damped(body(690, PLATE, GLASS, -0.3), 0.4)
    b.strike(0.004, 1, pane, 0.0001)
    b.puff(0.004, 0.7, 5200, 0.5, 0.003, 0.0002)
    // the crack runs on in jumps, each a run of tiny fractures
    for (const [t, v] of [[0.24, 0.4], [0.41, 0.3], [0.72, 0.75], [0.98, 0.3]] as const) {
      b.strike(t, v / 3, pane, 0.0001, b.pick(0.94, 1.1))
      b.grains(t, t + 0.25, (s) => 3 * v * Math.exp((t - s) / 0.08), line([t, 600], [t + 0.25, 100]), [2800, 11000], 0.0014, 2)
    }
    b.room(0.2, 0.35, 9000)
    b.soften(2.2)
  }),
  sound('glass-shards', 'objects', 'Broken glass pieces', 'shards', 2, 'glass, shards, broken, pieces, tinkle', (b) => {
    const sweep = line([0, 0.5], [0.2, 1], [0.6, 0.35], [0.95, 1], [1.4, 0.4], [1.75, 0.02])
    b.scatter(0.004, 1.75, (t) => 95 * sweep(t), (t) => {
      const f = 2300 * 3.4 ** b.pick(0, 1)
      b.strike(t, sweep(t) * b.pick(0.15, 1) ** 2, body(f, [1, 1.62, 2.4], GLASS, 0.3), 0.00008)
    })
    b.grains(0, 1.8, (t) => 0.12 * sweep(t), () => 500, [3500, 12000], 0.0008)
    b.room(0.15, 0.35, 9000)
    b.soften(1.4)
  }),
  sound('bottle-roll', 'objects', 'Rolling bottle', 'botlroll', 3, 'bottle, glass, roll, rolling, floor', (b) => {
    const glass = damped(body(1130, RIM, GLASS, 0.5), 0.5)
    const speed = line([0, 1], [2.4, 0.35], [2.65, 0])
    const turns: Curve = (t) => 5.2 * t - 0.65 * t * t
    const load: Curve = (t) => Math.min(1, t / 0.06) * speed(t) * (0.6 + 0.4 * Math.cos(2 * Math.PI * turns(t)))
    b.drive(0, 1, b.rough(3, load, 2600), [...glass, [420, 1.6, 0.01], [205, 1.6, 0.016]])
    // the two seams of the mould knock once a turn each
    for (let t = 0.03; t < 2.55; t += 0.5 / (5.2 - 1.3 * t)) b.strike(t, 2.6 * speed(t) * b.pick(0.5, 1), glass, 0.0003)
    b.strike(2.66, 3.2, glass, 0.0002)
    b.strike(2.8, 1.2, glass, 0.0003)
    b.room(0.3, 0.45)
  }),
  // ── stone ──
  sound('stone-drop', 'objects', 'Stone drop', 'stone', 0.8, 'stone, rock, drop, fall, heavy', (b) => {
    const stone = body(560, LUMP, STONE, 0.4)
    b.bounce(0.004, 0.23, 0.42, (t, v) => {
      b.strike(t, v, stone, 0.0005, b.pick(0.9, 1.12))
      b.strike(t, 1.1 * v, [[84, 1, 0.05], [139, 0.7, 0.035]], 0.003)
      b.puff(t, 0.55 * v, 1500, 0.5, 0.009)
    })
    b.grains(0.01, 0.55, (t) => 0.35 * Math.exp(-t / 0.15), () => 260, [1800, 7000], 0.0012)
    b.room(0.3, 0.6)
    b.soften(2.2)
  }),
  sound('stone-slab', 'objects', 'Stone slab sliding', 'slab', 3.2, 'stone, slab, scrape, tomb, door', (b) => {
    const load = line([0, 0], [0.12, 0.9], [0.7, 0.65], [1.3, 1], [2.1, 0.75], [2.55, 0.9], [2.7, 0])
    const jerk: Curve = (t) => load(t) * (0.65 + 0.35 * Math.sin(23 * t + 3 * Math.sin(5 * t)))
    const slab: Mode[] = [[78, 1.5, 0.05], [131, 1.3, 0.04], [215, 1, 0.025], [390, 0.8, 0.014], [720, 0.7, 0.008], [1350, 0.6, 0.004]]
    b.drive(0, 1, b.rough(3.2, jerk), slab)
    b.drive(0, 0.45, b.slip(3.2, () => 47, 0.7, load), slab)
    b.air(0, 0.4, 3.2, [[1700, 0.5, 1], [3600, 0.7, 0.5]], jerk)
    b.grains(0.05, 2.7, (t) => 1.8 * load(t), () => 200, [900, 5200], 0.0015)
    b.strike(2.72, 7, slab, 0.002)
    b.puff(2.72, 1.5, 900, 0.5, 0.02)
    b.room(0.6, 1.2, 3000)
    b.soften(1.3)
  }),
  sound('pebbles', 'nature', 'Pebbles', 'pebbles', 1.6, 'stones, pebbles, click, beach, handful', (b) => {
    const hand = line([0, 1], [0.35, 0.35], [0.7, 1], [1.1, 0.4], [1.45, 0.03])
    b.scatter(0.004, 1.42, (t) => 48 * hand(t), (t) => {
      const f = 1250 * 2.3 ** b.pick(0, 1)
      b.strike(t, hand(t) * b.pick(0.2, 1) ** 1.6, body(f, LUMP, STONE, 0.5), 0.00018)
    })
    b.grains(0, 1.45, (t) => 0.1 * hand(t), () => 300, [2000, 7000], 0.0012)
    b.room(0.12, 0.3)
    b.soften(1.8)
  }),
  // ── plastic, cardboard, paper ──
  sound('plastic-cup', 'objects', 'Plastic cup drop', 'plastcup', 1.05, 'plastic, cup, drop, bounce, empty', (b) => {
    const cup = body(590, [1, 1.52, 2.32, 3.1, 4.25, 5.9], PLASTIC, 0.2)
    b.bounce(0.004, 0.22, 0.72, (t, v) => {
      b.strike(t, v, cup, 0.0003, b.pick(0.88, 1.16))
      b.puff(t, 0.3 * v, 2700, 0.8, 0.003)
    })
    b.room(0.22, 0.35)
    b.soften(2.2)
  }),
  sound('plastic-bag', 'objects', 'Plastic bag', 'plastbag', 2, 'plastic, bag, rustle, crinkle, shopping', (b) => {
    const hand = line([0, 0.2], [0.15, 1], [0.4, 0.4], [0.62, 0.9], [0.95, 0.3], [1.25, 1], [1.6, 0.4], [1.9, 0.03])
    b.grains(0, 1.9, hand, (t) => 650 * hand(t), [2300, 11000], 0.0009, 4)
    b.air(0, 0.05, 2, [[5200, 0.6, 1], [1300, 0.7, 0.3]], hand)
    b.room(0.12, 0.25, 9000)
    b.soften(1.8)
  }),
  sound('bottle-crush', 'objects', 'Plastic bottle crush', 'crush', 1.5, 'plastic, bottle, crush, squeeze, recycle', (b) => {
    const press = line([0, 0.3], [0.1, 1], [0.5, 0.6], [0.8, 0.95], [1.1, 0.35], [1.4, 0.03])
    // the wall buckles in pops; the air inside gets smaller and its pitch higher
    b.scatter(0.004, 1.38, (t) => 42 * press(t), (t) => {
      const wall = body(420 + 330 * t, [1, 1.9, 2.7, 4.3, 6.4], PLASTIC, -0.1)
      b.strike(t, press(t) * b.pick(0.15, 1) ** 1.5, wall, 0.00015, b.pick(0.8, 1.3))
    })
    b.grains(0, 1.4, (t) => 0.4 * press(t), () => 420, [1900, 9000], 0.001)
    b.room(0.15, 0.3)
    b.soften(1.8)
  }),
  sound('box-drop', 'objects', 'Cardboard box drop', 'boxdrop', 0.48, 'cardboard, box, drop, parcel, package', (b) => {
    const box = body(128, [1, 1.62, 2.2, 3.1, 4.4, 6.3], CARD, 0.5)
    for (const [t, v] of [[0.006, 1], [0.105, 0.42], [0.175, 0.16]] as const) {
      b.strike(t, v, box, 0.0022)
      b.puff(t, 0.42 * v, 620, 0.5, 0.017, 0.002)
      b.puff(t + 0.004, 0.13 * v, 2600, 0.6, 0.02, 0.003)
    }
    b.muffle(1300)
    b.room(0.25, 0.35, 2500)
    b.soften(2.4)
  }),
  sound('cardboard-rip', 'objects', 'Cardboard rip', 'cardrip', 1.1, 'cardboard, rip, tear, box, open', (b) => {
    const pull = line([0, 0.15], [0.12, 0.8], [0.45, 0.6], [0.85, 1], [0.98, 0.05], [1.1, 0])
    b.drive(0, 1, b.slip(1.1, line([0, 90], [0.5, 170], [1, 300]), 0.75, pull), [[340, 0.7, 0.005], [820, 1, 0.003], [1650, 0.9, 0.0016], [3100, 0.7, 0.0009]])
    b.air(0, 0.35, 1.1, [[1200, 0.6, 1], [2900, 0.6, 0.7]], pull)
    b.room(0.18, 0.3)
    b.soften(1.5)
  }),
  sound('paper-tear', 'objects', 'Paper tear', 'paptear', 1.1, 'paper, tear, rip, sheet, letter', (b) => {
    const pull = line([0, 0.1], [0.1, 0.5], [0.5, 0.65], [0.9, 1], [1, 0.08], [1.1, 0])
    b.grains(0, 1, pull, line([0, 1300], [1, 3400]), [2200, 10500], 0.0006, 2)
    b.air(0, 0.22, 1.1, [[3600, 0.6, 1], [7200, 0.8, 0.8]], pull)
    b.air(0, 0.07, 1.1, [[700, 0.7, 1]], pull)
    b.room(0.12, 0.25, 9000)
  }),
  sound('paper-stack', 'objects', 'Paper stack', 'papstack', 1.4, 'paper, stack, tidy, office, documents', (b) => {
    for (const [t, v] of [[0.006, 0.8], [0.32, 0.9], [0.66, 1]] as const) {
      b.strike(t, 0.8 * v, body(190, PLATE, CARD, 0.7), 0.0015)
      b.puff(t, 0.5 * v, 1700, 0.5, 0.009, 0.001)
      // the sheets slip into line
      b.grains(t + 0.01, t + 0.17, (s) => 0.5 * v * Math.exp((t - s) / 0.05), () => 1300, [1900, 8000], 0.0009)
    }
    b.air(0.86, 0.09, 0.4, [[3800, 0.6, 1]], push(0.4, 2))
    b.room(0.2, 0.3)
    b.soften(2)
  }),
  // ── cloth, leather, rubber ──
  sound('cloth-rip', 'objects', 'Cloth rip', 'clothrip', 1, 'cloth, fabric, rip, tear, clothes', (b) => {
    // thread after thread, a little faster as the tear runs; an even pace would be a zip
    const pull = line([0, 0.2], [0.08, 0.8], [0.4, 0.7], [0.78, 1], [0.86, 0.05], [1, 0])
    b.drive(0, 1, b.slip(1, line([0, 200], [0.8, 400]), 0.7, pull), [[1150, 0.8, 0.0014], [2300, 1, 0.0009], [4300, 0.8, 0.0005]])
    b.air(0, 0.7, 1, [[2300, 0.6, 1], [5200, 0.7, 0.6]], pull)
    b.room(0.12, 0.25)
  }),
  sound('cloth-rustle', 'objects', 'Clothes rustle', 'clothes', 1.8, 'cloth, clothes, rustle, fabric, jacket', (b) => {
    for (const [at, long, f, v] of [[0, 0.42, 1500, 0.8], [0.34, 0.34, 2300, 1], [0.78, 0.5, 1700, 0.75], [1.18, 0.5, 2500, 0.9]] as const) {
      const arm = push(long, 1.6)
      b.air(at, 0.3 * v, long, [[f, 0.6, 1], [0.35 * f, 0.7, 0.55], [2.6 * f, 0.8, 0.3]], arm)
      b.grains(at, at + long, (t) => 0.55 * v * arm(t - at), () => 420, [1100, 5200], 0.0016)
    }
    b.room(0.1, 0.2)
  }),
  sound('cloth-snap', 'objects', 'Sheet snap', 'clothsnp', 1.3, 'cloth, sheet, shake, flap, laundry', (b) => {
    for (const [t, v] of [[0, 0.8], [0.58, 1]] as const) {
      // the sheet gathers air, and its edge cracks at the end of the stroke
      b.air(t, 0.5 * v, 0.27, [[310, 0.6, 1], [900, 0.6, 0.5]], (s) => (s < 0.2 ? (s / 0.2) ** 2 : Math.exp((0.2 - s) / 0.02)))
      b.puff(t + 0.205, 1.3 * v, 1250, 0.45, 0.009)
      b.puff(t + 0.205, 1.1 * v, 190, 0.7, 0.028, 0.003)
      b.puff(t + 0.232, 0.5 * v, 1700, 0.5, 0.013, 0.001)
    }
    b.room(0.2, 0.35)
    b.soften(1.8)
  }),
  sound('leather-creak', 'objects', 'Leather creak', 'leather', 1.8, 'leather, creak, saddle, jacket, boots', (b) => {
    // short dry groans: slow stick and slip in a soft, strongly damped sheet
    const skin: Mode[] = [[430, 0.9, 0.004], [870, 1, 0.003], [1650, 0.7, 0.0018], [2700, 0.3, 0.001]]
    for (const [at, long, from, to] of [[0, 0.42, 62, 118], [0.52, 0.3, 135, 84], [0.94, 0.7, 48, 142]] as const) {
      const load = push(long, 0.8)
      b.drive(at, 1, b.slip(long, line([0, from], [long, to]), 0.4, load), skin)
      b.air(at, 0.06, long, [[1300, 0.6, 1]], load)
    }
    b.room(0.12, 0.25)
    b.soften(1.4)
  }),
  sound('rubber-band', 'objects', 'Rubber band', 'rubbrbnd', 1, 'rubber, elastic, twang, snap, stretch', (b) => {
    b.drive(0, 0.16, b.slip(0.24, line([0, 210], [0.24, 480]), 0.3, line([0, 0.2], [0.2, 1], [0.24, 0])), [[1150, 1, 0.002], [2400, 0.5, 0.001]])
    // the pitch falls as the swing gets smaller and the tension drops; the band buzzes on its holder
    const n = Math.round(0.72 * b.sr)
    const twang = tone(n, b.sr, (t) => 176 + 38 * Math.exp(-t / 0.07), hit(0.001, 0.13), [1, 0.8, 0.62, 0.5, 0.36, 0.3, 0.2, 0.16, 0.1, 0.08])
    mix(b.out, shape(twang, b.sr, (t) => 1 + 0.3 * Math.sin(107 * t)), b.sr, 0.26, 0.5)
    b.puff(0.26, 0.6, 2600, 0.5, 0.003, 0.0003)
    b.room(0.12, 0.25)
    b.soften(1.6)
  }),
  sound('shoe-squeak', 'objects', 'Shoe squeak', 'shoesqk', 1, 'shoe, sneaker, squeak, gym, basketball', (b) => {
    for (const [at, long, from, to] of [[0.01, 0.13, 1750, 2380], [0.3, 0.09, 2250, 1900], [0.52, 0.2, 1580, 2560]] as const) {
      const pitch = line([0, from], [0.7 * long, to], [long, 0.94 * to])
      b.drive(at, 1, b.slip(long, pitch, 0.06, push(long, 0.5)), [[2100, 1, 0.001], [4300, 0.7, 0.0007], [6500, 0.4, 0.0005]])
      b.strike(at, 1.6, [[118, 1, 0.02]], 0.004)
    }
    b.room(0.45, 0.9)
  }),
  sound('ball-bounce', 'sport', 'Bouncing ball', 'ball', 2.6, 'ball, rubber, bounce, bouncing, toy', (b) => {
    b.bounce(0.006, 0.47, 0.79, (t, v) => {
      // the harder it lands the shorter the contact and the brighter the slap; the shell rings
      b.strike(t, 1.3 * v, [[134, 1, 0.03], [262, 0.6, 0.022]], 0.004 - 0.0018 * v)
      b.strike(t, 0.7 * v, [[905, 1, 0.026], [1490, 0.5, 0.015]], 0.0007)
      b.puff(t, 0.5 * v * v, 1150, 0.6, 0.005)
    })
    b.room(0.35, 0.6)
    b.soften(3.2)
  }),
  // ── ceramics, sand, mud, ice ──
  sound('vase-smash', 'objects', 'Vase smash', 'vase', 1.5, 'ceramic, vase, pottery, smash, break', (b) => {
    b.puff(0.004, 1, 1700, 0.4, 0.014)
    b.strike(0.004, 1.2, body(640, RIM, CHINA, 0.2), 0.0002)
    b.strike(0.004, 0.8, [[105, 1, 0.04]], 0.003)
    b.scatter(0.02, 1.4, (t) => 130 * Math.exp(-t / 0.28) + 4, (t) => {
      // sherds are bigger and duller than glass, and rock to rest on their curve
      const v = Math.exp(-t / 0.42) * b.pick(0.15, 1) ** 1.5
      const sherd = body(1050 * 3.2 ** b.pick(0, 1), [1, 1.58, 2.31, 3.4], CHINA, 0.3)
      b.strike(t, v, sherd, 0.00015)
      if (v > 0.35) b.bounce(t + 0.05, 0.06, 0.7, (s, w) => b.strike(s, 0.3 * v * w, sherd, 0.0002))
    })
    b.room(0.25, 0.45, 7000)
    b.soften(2)
  }),
  sound('sand-pour', 'nature', 'Sand pouring', 'sandpour', 2.6, 'sand, pour, grains, hourglass, beach', (b) => {
    const stream = line([0, 0], [0.25, 0.8], [1.2, 1], [2, 0.8], [2.45, 0.05], [2.6, 0])
    const flow: Curve = (t) => stream(t) * (0.88 + 0.12 * Math.sin(31 * t + 4 * Math.sin(7 * t)))
    b.air(0, 0.3, 2.6, [[4300, 0.5, 1], [7600, 0.6, 0.8], [1700, 0.6, 0.35]], flow)
    b.grains(0, 2.5, flow, (t) => 2600 * flow(t), [3000, 12000], 0.0004)
  }),
  sound('mud-splat', 'nature', 'Mud splat', 'mudsplat', 0.8, 'mud, splat, wet, slime, throw', (b) => {
    b.puff(0.004, 1.1, 520, 0.5, 0.022, 0.001)
    b.puff(0.004, 0.45, 1900, 0.5, 0.01)
    b.strike(0.004, 1, [[96, 1, 0.03]], 0.004)
    // lumps fall back, each closing on a little air
    b.scatter(0.05, 0.62, (t) => 60 * Math.exp(-t / 0.2), (t) => {
      const v = 0.5 * Math.exp(-t / 0.22) * b.pick(0.3, 1)
      b.puff(t, v, 700 * 2.4 ** b.pick(0, 1), 1.4, 0.006, 0.001)
      b.grain(t, v, b.pick(380, 1100), 0.006)
    })
    b.room(0.15, 0.3)
    b.soften(2)
  }),
  sound('mud-squelch', 'nature', 'Squelch', 'squelch', 1.2, 'mud, squelch, wet, slime, boot', (b) => {
    // air sucked in under a boot: small cavities opening one after another, their pitch rising
    const suck = line([0, 0.3], [0.2, 0.9], [0.5, 0.6], [0.82, 1], [0.86, 0])
    b.scatter(0.004, 0.84, () => 85, (t) => {
      const f = (260 + 520 * t) * 2.2 ** b.pick(-0.5, 0.9)
      const tau = b.pick(0.006, 0.014)
      const cavity = tone(Math.round(6 * tau * b.sr), b.sr, (s) => f * (1 + 9 * s), hit(0.002, tau))
      mix(b.out, cavity, b.sr, t, 0.6 * suck(t) * b.pick(0.2, 1))
    })
    b.air(0, 0.3, 1.2, [[620, 0.8, 1], [1500, 0.8, 0.7]], (t) => suck(t) * (0.55 + 0.45 * Math.sin(70 * t + 5 * Math.sin(11 * t))))
    // and the pop when it comes free
    mix(b.out, tone(Math.round(0.12 * b.sr), b.sr, (t) => 310 + 2600 * t, hit(0.002, 0.018)), b.sr, 0.85, 2)
    b.puff(0.85, 0.7, 1100, 0.6, 0.01, 0.001)
    b.room(0.12, 0.25)
    b.soften(1.6)
  }),
  sound('icicle-break', 'nature', 'Icicle break', 'icicle', 1.15, 'ice, icicle, break, shatter, frozen', (b) => {
    // it snaps off, then bursts on the ground
    b.puff(0.004, 0.7, 3800, 0.5, 0.004, 0.0003)
    b.strike(0.004, 0.9, body(980, BAR, ICE, 0), 0.0001)
    b.strike(0.29, 1, body(1280, LUMP, ICE, 0.1), 0.00012)
    b.puff(0.29, 0.8, 4300, 0.4, 0.007, 0.0004)
    b.scatter(0.3, 1.05, (t) => 170 * Math.exp((0.3 - t) / 0.16), (t) => {
      const piece = body(1700 * 2.8 ** b.pick(0, 1), [1, 1.5, 2.2], ICE, 0.2)
      b.strike(t, Math.exp((0.3 - t) / 0.2) * b.pick(0.1, 0.8), piece, 0.0001)
    })
    b.room(0.25, 0.5, 8000)
    b.soften(2.2)
  }),
  // ── footsteps ──
  sound('steps-wood', 'people', 'Footsteps on wood', 'stepwood', 3, 'footsteps, walk, wood, floor, shoes', (b) => {
    const board = body(470, PLATE, WOOD, 0.5)
    walk(b, 0.53, (t, v, side) => {
      b.strike(t, v, FLOOR, 0.0012, side)
      b.strike(t, 0.45 * v, board, 0.0005, side)
      b.puff(t, 0.22 * v, 1500, 0.6, 0.005)
      b.strike(t + 0.13, 0.42 * v, FLOOR, 0.0022, 1.2 * side)
      b.puff(t + 0.13, 0.12 * v, 1900, 0.6, 0.012, 0.004)
    })
    b.room(0.35, 0.45)
    b.soften(1.8)
  }),
  sound('steps-tile', 'people', 'Footsteps on tiles', 'steptile', 3, 'footsteps, walk, tiles, hall, shoes', (b) => {
    const tile: Mode[] = [[690, 0.5, 0.01], [1540, 1, 0.008], [2480, 0.9, 0.006], [3900, 0.6, 0.004]]
    walk(b, 0.51, (t, v, side) => {
      b.strike(t, v, tile, 0.0002, side)
      b.strike(t, 0.5 * v, [[165, 1, 0.018]], 0.002)
      b.puff(t, 0.3 * v, 3000, 0.6, 0.0025)
      b.strike(t + 0.115, 0.35 * v, tile, 0.0004, 1.1 * side)
      b.puff(t + 0.115, 0.13 * v, 2700, 0.6, 0.014, 0.004)
    })
    // a hard, bare hall
    b.room(0.6, 1.1, 6500)
    b.soften(2.6)
  }),
  sound('steps-carpet', 'people', 'Footsteps on carpet', 'stepcarp', 2.7, 'footsteps, walk, carpet, soft, quiet', (b) => {
    walk(b, 0.56, (t, v, side) => {
      b.strike(t, 0.8 * v, [[88, 1, 0.026], [150, 0.8, 0.02]], 0.004, side)
      b.puff(t, 0.42 * v, 330 * side, 0.6, 0.02, 0.006)
      b.puff(t + 0.14, 0.24 * v, 430 * side, 0.6, 0.026, 0.012)
      // the pile brushed by the sole
      b.air(t + 0.03, 0.05 * v, 0.24, [[2300, 0.6, 1]], push(0.24, 2))
    })
    b.muffle(700)
    b.room(0.08, 0.2, 2500)
    b.soften(2)
  }),
  sound('steps-metal', 'people', 'Footsteps on metal', 'stepmetl', 3, 'footsteps, walk, metal, stairs, grating', (b) => {
    const deck = damped(body(152, PLATE, STEEL, -0.1), 0.3)
    const panel = body(910, PLATE, TIN, 0.1)
    walk(b, 0.55, (t, v, side) => {
      b.strike(t, v, deck, 0.0006, side)
      b.puff(t, 0.2 * v, 2000, 0.6, 0.004)
      b.strike(t + 0.12, 0.45 * v, deck, 0.001, side)
      // a loose panel chatters on its frame
      b.bounce(t + 0.03, 0.035, 0.75, (s, w) => b.strike(s, 0.16 * v * w, panel, 0.0002))
    })
    b.room(0.35, 0.8)
    b.soften(1.6)
  }),
  sound('steps-sand', 'people', 'Footsteps on sand', 'stepsand', 3, 'footsteps, walk, sand, beach, desert', (b) => {
    const press = line([0, 0], [0.05, 1], [0.13, 0.45], [0.2, 0.75], [0.34, 0])
    walk(b, 0.62, (t, v, side) => {
      b.air(t, 0.34 * v, 0.36, [[1450 * side, 0.6, 1], [3300, 0.6, 0.7], [420, 0.7, 0.4]], press)
      b.grains(t, t + 0.34, (s) => 1.1 * v * press(s - t), () => 1500, [1500, 7500], 0.0008)
      b.strike(t + 0.02, 0.5 * v, [[92, 1, 0.024]], 0.008)
    })
    b.room(0.06, 0.2)
    b.soften(1.3)
  }),
  sound('steps-wet', 'people', 'Footsteps on wet ground', 'stepwet', 2.7, 'footsteps, walk, wet, puddle, rain', (b) => {
    walk(b, 0.54, (t, v, side) => {
      b.puff(t, 0.8 * v, 1100 * side, 0.5, 0.012, 0.001)
      b.strike(t, 0.7 * v, [[128, 1, 0.022]], 0.002)
      b.air(t + 0.006, 0.4 * v, 0.24, [[3100, 0.5, 1], [6200, 0.7, 0.6]], hit(0.012, 0.045))
      // drops thrown up and falling back
      b.scatter(t + 0.03, t + 0.33, (s) => 150 * Math.exp((t - s) / 0.12), (s) => b.grain(s, 0.45 * v * b.pick(0.2, 1), 1300 * 3 ** b.pick(0, 1), 0.004))
      b.puff(t + 0.13, 0.35 * v, 1700, 0.6, 0.02, 0.004)
    })
    b.room(0.18, 0.4)
    b.soften(1.7)
  }),
  sound('steps-boots', 'people', 'Heavy boots', 'boots', 3.4, 'footsteps, boots, soldier, march, heavy', (b) => {
    walk(b, 0.66, (t, v, side) => {
      b.strike(t, 1.5 * v, [[72, 1, 0.05], [121, 0.9, 0.036], [205, 0.6, 0.02]], 0.003, side)
      b.puff(t, 0.6 * v, 850, 0.5, 0.011)
      b.strike(t + 0.15, 0.7 * v, [[104, 1, 0.034], [183, 0.7, 0.02]], 0.003, side)
      b.puff(t + 0.15, 0.36 * v, 1150, 0.5, 0.016, 0.002)
      // grit under the profile, then the leather bends
      b.grains(t + 0.01, t + 0.3, (s) => 0.5 * v * Math.exp((t - s) / 0.13), () => 380, [1400, 5600], 0.0013)
      b.drive(t + 0.24, 0.05, b.slip(0.14, () => 105 * side, 0.4, push(0.14, 1)), [[640, 1, 0.004], [1300, 0.6, 0.002]])
    })
    b.room(0.35, 0.6, 3500)
    b.soften(1.8)
  }),
  sound('steps-barefoot', 'people', 'Bare feet', 'barefoot', 2.8, 'footsteps, barefoot, bare feet, floor, bathroom', (b) => {
    walk(b, 0.47, (t, v, side) => {
      // a soft heel, the slap of the ball of the foot, skin peeling off the floor
      b.strike(t, 0.8 * v, [[102, 1, 0.025], [178, 0.6, 0.017]], 0.005, side)
      b.puff(t + 0.085, 0.62 * v, 760 * side, 0.7, 0.008, 0.0012)
      b.puff(t + 0.085, 0.16 * v, 2400, 0.7, 0.004, 0.0008)
      b.grains(t + 0.25, t + 0.33, () => 0.16 * v, () => 300, [900, 3200], 0.0014, 2)
    })
    b.muffle(2600)
    b.room(0.25, 0.4)
    b.soften(2.8)
  }),
  // ── chains, rope, springs, hinges ──
  sound('chain-rattle', 'objects', 'Chain rattle', 'chain', 1.9, 'chain, metal, rattle, links, prison', (b) => {
    const shake = line([0, 0.8], [0.12, 1], [0.4, 0.3], [0.62, 1], [0.95, 0.3], [1.2, 0.8], [1.7, 0.03])
    b.scatter(0.004, 1.68, (t) => 85 * shake(t), (t) => b.strike(t, shake(t) * b.pick(0.15, 1) ** 1.6, LINK, 0.00012, 1.9 ** b.pick(-0.6, 0.6)))
    b.room(0.25, 0.5, 8000)
    b.soften(1.7)
  }),
  sound('chain-drop', 'objects', 'Chain drop', 'chaindrp', 1.5, 'chain, metal, drop, heavy, anchor', (b) => {
    // link after link lands on the heap, faster and faster, then the last end
    b.scatter(0.004, 0.82, (t) => 45 + 130 * t, (t) => {
      const v = (0.45 + 0.6 * t) * b.pick(0.3, 1)
      b.strike(t, v, LINK, 0.0002, 0.52 * 1.4 ** b.pick(-0.6, 0.6))
      b.puff(t, 0.3 * v, 900, 0.6, 0.006)
    })
    b.strike(0.84, 1.6, LINK, 0.0003, 0.4)
    b.strike(0.84, 1.8, [[88, 1, 0.04], [170, 0.7, 0.03]], 0.003)
    b.puff(0.84, 0.8, 1200, 0.5, 0.012)
    b.scatter(0.87, 1.25, () => 34, (t) => b.strike(t, 0.5 * Math.exp((0.87 - t) / 0.13), LINK, 0.0002, b.pick(0.5, 0.75)))
    b.room(0.35, 0.6)
    b.soften(1.8)
  }),
  sound('rope-creak', 'objects', 'Rope creak', 'rope', 2.6, 'rope, creak, ship, swing, tension', (b) => {
    const fibres: Mode[] = [[240, 0.8, 0.008], [510, 1, 0.006], [1050, 0.8, 0.003], [1900, 0.35, 0.0015]]
    for (const [at, long, from, to] of [[0, 1.05, 19, 46], [1.3, 1.15, 40, 15]] as const) {
      const load = push(long, 0.7)
      b.drive(at, 1, b.slip(long, line([0, from], [long, to]), 0.5, load), fibres)
      b.grains(at, at + long, (t) => 0.9 * load(t - at), () => 130, [1200, 4200], 0.0016)
    }
    b.room(0.2, 0.35)
    b.soften(1.5)
  }),
  sound('spring-twang', 'home', 'Door stop spring', 'spring', 1.6, 'spring, twang, door stop, coil, boing', (b) => {
    // a coil flicked sideways: a buzzing row of partials whose colour swings with the slow sway
    const pitch: Curve = (t) => 74 - 9 * Math.exp(-t / 0.2)
    for (const [k, gain] of [[1, 0.2], [2, 0.5], [3, 0.8], [4, 1], [5, 0.9], [6, 1], [8, 0.95], [10, 0.85], [13, 0.7], [17, 0.5], [22, 0.3]] as const) {
      const sway: Curve = (t) => Math.min(1, t / 0.002) * Math.exp(-t * (2.4 + 0.42 * k)) * (1 + 0.6 * Math.sin(78.5 * t + 0.8 * k))
      mix(b.out, tone(b.out.length, b.sr, (t) => k * pitch(t) * (1 + 0.0006 * k * k), sway), b.sr, 0.004, gain)
    }
    b.puff(0.004, 1, 2400, 0.6, 0.003)
    b.strike(0.004, 1, body(420, BAR, WOOD, 0.4), 0.0006)
    b.room(0.15, 0.3)
    b.soften(1.4)
  }),
  sound('gate-creak', 'home', 'Rusty gate', 'gate', 3, 'gate, hinge, rusty, squeak, metal', (b) => {
    const frame: Mode[] = [[520, 0.8, 0.012], [1130, 1, 0.01], [1790, 0.8, 0.008], [2920, 0.6, 0.006], [4400, 0.3, 0.004]]
    const squeak = (at: number, long: number, gain: number, pitch: Curve) => {
      const swing = push(long, 0.6)
      b.drive(at, gain, b.slip(long, pitch, 0.1, (t) => swing(t) * (0.75 + 0.25 * Math.sin(43 * t))), frame)
    }
    squeak(0, 1.15, 1, line([0, 310], [0.3, 540], [0.7, 470], [1.15, 690]))
    squeak(1.3, 0.85, 0.8, line([0, 640], [0.4, 720], [0.85, 380]))
    // and it falls into the latch
    b.strike(2.3, 5, damped(body(265, TUBE, STEEL, 0.1), 0.5), 0.0004)
    b.strike(2.39, 2, damped(body(820, BAR, STEEL, 0.1), 0.2), 0.0002)
    b.room(0.3, 0.6)
    b.soften(1.5)
  }),
]
