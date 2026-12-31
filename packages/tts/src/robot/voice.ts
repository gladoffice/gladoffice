// SPDX-License-Identifier: Apache-2.0
/**
 * The robot voice (docs/spec/tts.md, 12): timed sounds and a line of pitch targets to samples.
 * Formant synthesis after Klatt's published descriptions (1980, 1987), the glottal pulse after
 * Fant, Liljencrants and Lin (1985), the pitch after Xu's target approximation, written from
 * scratch: a pulse through resonators in a row, and noise beside them.
 */
import { SAMPLE_RATE as RATE } from '../timing'
import type { Consonant, Formants, Noise, Vowel } from './sounds'

export interface Sound {
  /** seconds from the start */
  from: number
  to: number
  /** one of the two */
  consonant?: Consonant
  vowel?: Vowel
  /** loudness, a stressed vowel's is 1 */
  loud: number
  /** the glottal pulse's shape: 0.8 pressed, 2.5 breathy */
  ease: number
  /** a stop's burst, its level, then the seconds of breath, or of hiss and breath */
  burst?: number
  breath?: number
  hiss?: Noise
  /** how much of a vowel before a nasal goes through the nose */
  nasal?: number
}
/** From `at` on the pitch nears a line that is at `pitch` (semitones over 100 Hz) at the target's end. */
export interface Target {
  at: number
  pitch: number
  /** semitones a second */
  slope: number
  /** how fast it is neared */
  rate: number
  /** its end, when that is not the next one's start */
  until?: number
}

/** samples between two settings of the resonators */
const STEP = 24
const OVER = 4
/** the RMS of a stressed vowel, about */
const LEVEL = 0.1
const UPPER = [3400, 4350, 5400, 6500, 7600, 8700, 9800, 10900]
const UPPER_WIDTH = [170, 220, 320, 450, 600, 750, 900, 1000]

/** a bit generator of its own (mulberry32), so the same text gives the same sound */
function random(seed: number) {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)))
const frameAt = (t: number) => Math.round((t * RATE) / STEP)

const pulses = new Map<number, (x: number) => number>()
/** the flow's change over one period (x from 0 to 1) by Fant's shape number Rd */
function pulse(shape: number): (x: number) => number {
  const rd = Math.round(shape * 50) / 50
  const known = pulses.get(rd)
  if (known) return known
  const ra = (4.8 * rd - 1) / 100
  const rk = (22.4 + 11.8 * rd) / 100
  const peak = (2 * ((0.11 * rd) / (0.5 + 1.2 * rk) - ra)) / rk
  const close = Math.min(0.94, peak * (1 + rk))
  const rest = 1 - close
  const back = Math.min(ra, rest * 0.6)
  let fall = 1 / back
  for (let i = 0; i < 60; i++) fall = (1 - Math.exp(-fall * rest)) / back
  const tail = Math.exp(-fall * rest)
  const w = Math.PI / peak
  const [s, c] = [Math.sin(w * close), Math.cos(w * close)]
  // the growth of the open part that lets the whole period sum to nothing
  const area = (a: number) =>
    -(a * s - w * c + w * Math.exp(-a * close)) / (s * (a * a + w * w)) -
    ((1 - tail) / fall - rest * tail) / (fall * back)
  let [low, high] = [-30, 80]
  const sign = Math.sign(area(low))
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2
    if (Math.sign(area(middle)) === sign) low = middle
    else high = middle
  }
  const made = (x: number) =>
    x < close
      ? (-Math.exp(low * (x - close)) * Math.sin(w * x)) / s
      : -(Math.exp(-fall * (x - close)) - tail) / (fall * back)
  pulses.set(rd, made)
  return made
}

/** `length` samples of noise of the shape, RMS 1 */
function noiseOf({ bands }: Noise, length: number, next: () => number): Float64Array {
  // a burst is measured over a longer stretch, so chance makes none louder than its neighbours
  const all = Math.max(length, 2048) + 400
  const out = new Float64Array(all)
  const white = Float64Array.from({ length: all }, () => 2 * next() - 1)
  for (const [hz, width, gain] of bands) {
    const w = (2 * Math.PI * hz) / RATE
    const alpha = Math.sin(w) * Math.sinh(Math.min(2, (width * Math.PI) / RATE / Math.sin(w)))
    let [x1, x2, y1, y2] = [0, 0, 0, 0]
    for (let i = 0; i < all; i++) {
      const x = white[i]!
      const y = (alpha * (x - x2) + 2 * Math.cos(w) * y1 - (1 - alpha) * y2) / (1 + alpha)
      ;[x2, x1, y2, y1] = [x1, x, y1, y]
      out[i]! += gain * y
    }
  }
  const rms = Math.sqrt(out.reduce((sum, y) => sum + y * y, 0) / all)
  return out.subarray(400, 400 + length).map((y) => y / rms)
}

function vowelAt(vowel: Vowel, x: number): Formants {
  const after = Math.max(
    1,
    vowel.findIndex(([at]) => at >= x),
  )
  const [a, b] = [vowel[after - 1]!, vowel[after]!]
  const u = ease((x - a[0]) / (b[0] - a[0]))
  return [1, 2, 3].map((k) => a[k]! + u * (b[k]! - a[k]!)) as Formants
}
const edge = (s: Sound, x: number) => (s.vowel ? vowelAt(s.vowel, x) : s.consonant!.f)
const open = (s: Sound) => !!s.vowel || s.consonant!.kind === 'glide'

/** the resonances where two sounds meet: a closed one pulls its neighbour to its locus */
function meeting(a: Sound, b: Sound): Formants {
  const [from, to] = [edge(a, 1), edge(b, 0)]
  const pull = ({ locus, keep }: Consonant, f: Formants) =>
    f.map((x, k) => locus[k]! + keep[k]! * (x - locus[k]!)) as Formants
  if (b.consonant && open(a) && !(open(b) && !a.vowel)) return pull(b.consonant, from)
  if (a.consonant && open(b) && !(open(a) && !b.vowel)) return pull(a.consonant, to)
  return from.map((x, k) => (x + to[k]!) / 2) as Formants
}

function resonances(sounds: Sound[], frames: number): Float64Array[] {
  const out = [0, 1, 2].map(() => new Float64Array(frames))
  const pause = (s?: Sound) => !s || s.consonant?.kind === 'pause'
  sounds.forEach((s, i) => {
    const [before, after] = [sounds[i - 1], sounds[i + 1]]
    const [first, last] = [edge(s, 0), edge(s, 1)]
    const left = before ? meeting(before, s) : first
    const right = after ? meeting(s, after) : last
    const length = s.to - s.from
    const reach = (other?: Sound) =>
      pause(other) ? 0 : 1.6 * ((s.vowel && other!.consonant?.move) || 0.045)
    const near = (t: number, over: number) => (over ? Math.max(0, 1 - t / over) ** 2 : 0)
    for (let j = frameAt(s.from); j <= Math.min(frames - 1, frameAt(s.to)); j++) {
      const t = (j * STEP) / RATE - s.from
      const x = Math.max(0, Math.min(1, t / length))
      const f = edge(s, x)
      for (let k = 0; k < 3; k++) {
        const [l, r] = [left[k]!, right[k]!]
        // the first resonance is the jaw's, which is quicker
        const quick = k ? 1 : 0.65
        if (open(s))
          out[k]![j] =
            f[k]! +
            near(t, reach(before) * quick) * (l - first[k]!) +
            near(length - t, reach(after) * quick) * (r - last[k]!)
        else if (s.consonant!.kind === 'nasal') {
          const shut = Math.min(1, Math.min(t, length - t) / 0.012)
          out[k]![j] = shut * f[k]! + (1 - shut) * (x < 0.5 ? l : r)
        } else out[k]![j] = l + ease(x) * (r - l)
      }
    }
  })
  return out
}

/** each target is neared by a third-order system, so one carries over into the next */
function pitchLine(targets: Target[], frames: number): Float64Array {
  const dt = STEP / RATE
  let [p, v, a, i] = [targets[0]!.pitch, 0, 0, 0]
  return Float64Array.from({ length: frames }, (_, j) => {
    const t = j * dt
    while (targets[i + 1] && targets[i + 1]!.at <= t) i++
    const { at, pitch, slope, rate: r, until } = targets[i]!
    const end = until ?? targets[i + 1]?.at ?? at
    const off = p - (pitch - slope * Math.max(0, end - t))
    a += dt * (-r * r * r * off - 3 * r * r * (v - slope) - 3 * r * a)
    v += dt * a
    return (p += dt * v)
  })
}

/** what the sounds ask of the throat, frame by frame, and the noise made in the mouth */
function plan(sounds: Sound[], frames: number, next: () => number) {
  const track = () => new Float64Array(frames)
  const lines = { voice: track(), breath: track(), ease: track(), nasal: track(), wide: track() }
  const noise = new Float64Array(frames * STEP)
  /** noise that a voiced sound's own pulse chops */
  const buzz = new Float64Array(frames * STEP)
  /** adds `value` between two times, with soft edges centred on them */
  const paint = (
    to: Float64Array,
    t0: number,
    t1: number,
    value: number,
    up = 0.012,
    down = up,
  ) => {
    for (
      let i = Math.max(0, frameAt(t0 - up));
      i <= Math.min(frames - 1, frameAt(t1 + down));
      i++
    ) {
      const t = (i * STEP) / RATE
      to[i]! += value * Math.min(ease((t - t0) / up + 0.5), 1 - ease((t - t1) / down + 0.5))
    }
  }
  const hiss = (
    shape: Noise,
    t0: number,
    t1: number,
    level: number,
    up: number,
    down: number,
    into = noise,
  ) => {
    const from = Math.max(0, Math.round((t0 - up / 2) * RATE))
    const length = Math.max(1, Math.round((t1 - t0 + (up + down) / 2) * RATE))
    noiseOf(shape, length, next).forEach((y, i) => {
      const shut = Math.min(ease(i / RATE / up), ease((length - i) / RATE / down))
      if (from + i < into.length) into[from + i]! += LEVEL * level * shape.level * shut * y
    })
  }
  sounds.forEach((s, i) => {
    const { from, to, consonant: c, loud } = s
    const [before, after] = [sounds[i - 1], sounds[i + 1]]
    const begins = !before || before.consonant?.kind === 'pause'
    const ends = !after || after.consonant?.kind === 'pause'
    paint(lines.ease, from, to, s.ease, 0.04)
    if (open(s) || c?.kind === 'nasal') {
      // the voice waits for the breath of the stop before it
      const late = before?.breath ?? 0
      const up = begins ? 0.03 : late > 0.02 ? 0.018 : 0.01
      const end = ends ? Math.max(from + late, to - 0.03) : to
      paint(lines.voice, from + late, end, loud * (c?.voice ?? 1), up, ends ? 0.09 : 0.015)
      if (ends) paint(lines.breath, to - 0.07, to + 0.02, 0.05 * loud, 0.05, 0.08)
    }
    if (s.nasal) paint(lines.nasal, from + (to - from) * 0.45, to, s.nasal, 0.08, 0.02)
    if (c?.kind === 'nasal') paint(lines.nasal, from, to, 1, 0.04)
    if (c?.kind === 'breath') {
      paint(lines.breath, from, to, 0.17 * loud, 0.03)
      paint(lines.wide, from, to, 1, 0.03)
      if (c.noise) hiss(c.noise, from, to, loud, 0.04, 0.03)
    }
    if (c?.kind === 'hiss') {
      paint(lines.voice, from, to, c.voice * loud, 0.016)
      const [up, down] = [begins ? 0.05 : 0.028, ends ? 0.08 : 0.024]
      hiss(c.noise!, from, to, 1, up, down, c.voice ? buzz : noise)
    }
    if (c?.kind === 'stop') {
      if (c.voice) paint(lines.voice, from, to - 0.004, c.voice * (begins ? 0.5 : 1), 0.02, 0.006)
      const breath = s.breath ?? 0
      if (s.burst) {
        const f2 = after ? meeting(s, after)[1] : c.f[1]
        // before a front vowel k is made at the palate: its burst lies between F2 and F3 and up
        const hz = Math.max(1000, f2 * 1.03 + Math.max(0, f2 - 1700) * 1.1)
        const [first, ...others] = c.noise!.bands
        const bands: Noise['bands'] = c.back ? [[hz, first![1], 1], ...others] : c.noise!.bands
        const opened = { ...c.noise!, bands }
        hiss(opened, to, to + 0.004 + 0.008 * s.burst, s.burst, 0.002, 0.012)
        // the breath first rushes through the place that opens, which tells k from t before "ee";
        // the lips have no room in front of them to sound in
        if (breath > 0.03 && !s.hiss && c.locus[1] > 1000)
          hiss(opened, to + 0.01, to + breath * 0.6, 0.5 * s.burst, 0.006, 0.02)
      }
      if (s.hiss) hiss(s.hiss, to + 0.002, to + Math.min(breath, 0.085), 1, 0.006, 0.026)
      if (breath > 0.022) {
        const start = to + (s.hiss ? Math.min(breath - 0.01, 0.055) : breath * 0.4)
        if (to + breath - start > 0.012) paint(lines.breath, start, to + breath, 0.17, 0.012, 0.02)
        paint(lines.wide, to, to + breath, 1, 0.01, 0.02)
      }
    }
  })
  return { ...lines, noise, buzz }
}

/** the glottal pulses at RATE, each a little unlike the last, and how open the throat is */
function source(
  voice: Float64Array,
  shape: Float64Array,
  pitch: Float64Array,
  n: number,
  next: () => number,
) {
  const gauss = () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next())
  const fine = new Float64Array(n * OVER)
  const gap = new Float32Array(n)
  for (let t = 0; t < n / RATE;) {
    const j = Math.min(voice.length - 1, frameAt(t))
    const drift = [12.7, 7.1, 4.7].reduce((sum, hz) => sum + Math.sin(2 * Math.PI * hz * t), 0)
    const period = 0.01 / (2 ** ((pitch[j]! + 0.04 * drift) / 12) * (1 + 0.005 * gauss()))
    const loud = voice[j]! * (1 + 0.03 * gauss())
    if (loud > 0.002) {
      const wave = pulse(Math.max(0.6, Math.min(2.6, shape[j]!)))
      const each = (to: Float64Array | Float32Array, rate: number, at: (x: number) => number) => {
        const end = Math.min(to.length, (t + period) * rate)
        for (let i = Math.ceil(t * rate); i < end; i++) to[i] = at((i / rate - t) / period)
      }
      each(fine, RATE * OVER, (x) => loud * wave(x))
      each(gap, RATE, (x) => (x > 0.2 && x < 0.85 ? 1 : 0.25))
    }
    t += period
  }
  const taps = 48
  const low = Float64Array.from({ length: 2 * taps + 1 }, (_, i) => {
    const x = i - taps
    const c = 0.9 / OVER
    const sinc = x ? Math.sin(Math.PI * c * x) / (Math.PI * x) : c
    return sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / (taps + 1)))
  })
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++)
    for (let k = -taps; k <= taps; k++) out[i]! += (fine[i * OVER + k] ?? 0) * low[k + taps]!
  return { pulses: out, gap }
}

/** The sounds spoken: mono samples at 24 kHz, as long as the sounds. */
export function render(sounds: Sound[], targets: Target[]): Float32Array {
  const frames = Math.ceil((sounds.at(-1)!.to * RATE) / STEP) + 1
  const n = (frames - 1) * STEP
  const next = random(7)
  const { voice, breath, ease: shape, nasal, wide, noise, buzz } = plan(sounds, frames, next)
  const f = resonances(sounds, frames)
  const { pulses: wave, gap } = source(voice, shape, pitchLine(targets, frames), n, next)
  const out = new Float32Array(n)

  // the nose's zero and pole, then the resonators in a row: [gain, b, c, last, the one before]
  const count = 3 + UPPER.length
  const row = Array.from({ length: count + 2 }, () => new Float64Array(5))
  const set = (k: number, hz: number, width: number) => {
    const r = Math.exp((-Math.PI * width) / RATE)
    const b = 2 * r * Math.cos((2 * Math.PI * Math.min(hz, RATE * 0.48)) / RATE)
    row[k]!.set([1 - b + r * r, b, -r * r])
  }
  const [zero, pole] = [row[count]!, row[count + 1]!]
  set(count + 1, 270, 100)
  UPPER.forEach((hz, k) => set(3 + k, hz, UPPER_WIDTH[k]!))
  const bright = 1 - Math.exp((-2 * Math.PI * 1100) / RATE)
  let [low, last, high] = [0, 0, 0]
  for (let j = 0; j < frames - 1; j++) {
    const nose = Math.min(1, nasal[j]!)
    const gape = Math.min(1, wide[j]!)
    const [f1, f2, f3] = [f[0]![j]!, f[1]![j]!, f[2]![j]!]
    set(0, f1, 55 + 0.03 * f1 + 170 * gape + 60 * nose)
    set(1, f2, 65 + 0.02 * f2 + 40 * gape + 110 * nose)
    set(2, f3, 90 + 0.025 * f3 + 50 * gape + 110 * nose)
    set(count, 270 + 190 * nose, 100)
    for (let i = j * STEP; i < (j + 1) * STEP; i++) {
      const u = i / STEP - j
      const hush = 0.14 * (breath[j]! + u * (breath[j + 1]! - breath[j]!))
      const leak = 0.0032 * voice[j]! * gap[i]! * (0.6 + 0.5 * shape[j]!)
      const x = 0.12 * wave[i]! + (2 * next() - 1) * 1.732 * (hush + leak)
      let y = (x - zero[1]! * zero[3]! - zero[2]! * zero[4]!) / zero[0]!
      zero[4] = zero[3]!
      zero[3] = x
      y = pole[0]! * y + pole[1]! * pole[3]! + pole[2]! * pole[4]!
      pole[4] = pole[3]!
      pole[3] = y
      for (let k = 0; k < count; k++) {
        const s = row[k]!
        y = s[0]! * y + s[1]! * s[3]! + s[2]! * s[4]!
        s[4] = s[3]!
        s[3] = y
      }
      // a mouth sends out high sounds better: about 7 dB more above 1 kHz
      low += bright * (y - low)
      y += 1.2 * (y - low) + noise[i]! + buzz[i]! * (0.35 + 0.8 * gap[i]!)
      high = 0.987 * (high + y - last)
      last = y
      out[i] = high
    }
  }
  return out
}
