// SPDX-License-Identifier: Apache-2.0
// The auto adjustments' analysis (docs/spec/image-editor.md, Auto adjustments): image
// statistics only, no model. Every result is values for an existing adjustment or filter
// (Levels, Temperature/Tint, Reduce noise, Unsharp mask), so the user can fine-tune it there.
// Pure: the editor, the AI's ops and the command line share it.
import type { LateKey } from '../late/strings.svelte'
import type { Pixels } from '../pixels'
import { levelTable, luma, neutralLevel, type Level } from './maths'

export type Rgb = readonly [number, number, number]
type Mask = Uint8Array | null | undefined

const within = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
const round2 = (v: number) => Math.round(v * 100) / 100

/** the analysis reads about this many pixels for tone and colour */
const SAMPLED = 1 << 20
/** the share clipped at each end of the histogram */
const CLIP = 0.001
/** a pure power law: close enough to sRGB for a cast's ratio, and its gains stay powers */
const GAMMA = 2.2
const LINEAR = Float64Array.from({ length: 256 }, (_, v) => (v / 255) ** GAMMA)

/**
 * the opaque (and selected) pixels, every n-th of them in reading order: about SAMPLED, as r,
 * g, b triples. Counted among the eligible pixels, so a thin selection is never skipped.
 */
function samples(p: Pixels, mask?: Mask): Uint8Array {
  const d = p.data
  const size = p.width * p.height
  const takes = (i: number) => d[i * 4 + 3]! > 0 && (!mask || mask[i]! > 0)
  let count = 0
  for (let i = 0; i < size; i++) if (takes(i)) count++
  const step = Math.max(1, Math.ceil(count / SAMPLED))
  const out = new Uint8Array(Math.ceil(count / step) * 3)
  let n = 0
  let seen = 0
  for (let i = 0; i < size; i++)
    if (takes(i) && seen++ % step === 0) {
      out[n++] = d[i * 4]!
      out[n++] = d[i * 4 + 1]!
      out[n++] = d[i * 4 + 2]!
    }
  return out.subarray(0, n)
}

/** the value below which `share` of the histogram's count lies */
function percentile(h: Uint32Array, share: number): number {
  let total = 0
  for (const c of h) total += c
  let sum = 0
  for (let v = 0; v < h.length; v++) if ((sum += h[v]!) > share * total) return v
  return h.length - 1
}

/** the joint histogram's clip points, the mean luma (0–255) and the luma histogram */
function points(s: Uint8Array) {
  const joint = new Uint32Array(256)
  const lum = new Uint32Array(256)
  let sum = 0
  for (let i = 0; i < s.length; i += 3) {
    joint[s[i]!]!++
    joint[s[i + 1]!]!++
    joint[s[i + 2]!]!++
    const y = luma(s[i]!, s[i + 1]!, s[i + 2]!)
    lum[Math.round(y)]!++
    sum += y
  }
  const n = s.length / 3
  return {
    black: percentile(joint, CLIP),
    white: percentile(joint, 1 - CLIP),
    mean: n ? sum / n : 128,
    lum,
  }
}

/** Auto Tone's RGB channel: the clip points, and a gamma that moves the stretched mean luma toward mid grey */
function toneOf(s: Uint8Array): Level {
  const level = neutralLevel()
  if (!s.length) return level
  const { black, white, lum } = points(s)
  if (white - black < 8) return level
  let sum = 0
  let n = 0
  for (let v = 0; v < 256; v++) {
    sum += lum[v]! * within((v - black) / (white - black), 0, 1)
    n += lum[v]!
  }
  const mean = sum / n
  const gamma = mean > 0 && mean < 1 ? Math.log(mean) / Math.log(0.5) : 1
  return { ...level, black, white, gamma: round2(within(gamma, 0.7, 1.6)) }
}

/** Image › Auto Tone: Levels with the same points for every channel */
export function autoTone(p: Pixels, mask?: Mask): Level[] {
  return [toneOf(samples(p, mask)), neutralLevel(), neutralLevel(), neutralLevel()]
}

/** the mid-tones (luma 10–90 %) */
const midtone = (r: number, g: number, b: number) => {
  const y = luma(r, g, b)
  return y >= 25.5 && y <= 229.5
}

/**
 * Each channel's gain in linear light that neutralises the cast: shades of grey (a power mean,
 * p = 4) over the mid-tones, each channel brought to the luma of the three; clamped, so a
 * picture that is meant to be one colour is not turned grey. Null without mid-tones.
 */
function castGains(s: Uint8Array): Rgb | null {
  const m = [0, 0, 0]
  let n = 0
  for (let i = 0; i < s.length; i += 3) {
    if (!midtone(s[i]!, s[i + 1]!, s[i + 2]!)) continue
    for (let c = 0; c < 3; c++) m[c]! += LINEAR[s[i + c]!]! ** 4
    n++
  }
  if (!n) return null
  const mean = m.map((v) => (v / n) ** (1 / 4))
  const target = 0.2126 * mean[0]! + 0.7152 * mean[1]! + 0.0722 * mean[2]!
  return mean.map((v) => (v > 0 ? within(target / v, 0.6, 1.6) : 1)) as unknown as Rgb
}

/** a linear-light gain as one channel's Levels: its white input (more) or its output white (less) */
function gainLevel(k: number): Level {
  const g = k ** (1 / GAMMA)
  return g >= 1
    ? { ...neutralLevel(), white: Math.round(255 / g) }
    : { ...neutralLevel(), high: Math.round(255 * g) }
}

/** Image › Auto Color: each channel's cast gain, then Auto Tone measured on the corrected picture */
export function autoColor(p: Pixels, mask?: Mask): Level[] {
  const s = samples(p, mask)
  const channels = (castGains(s) ?? [1, 1, 1]).map(gainLevel)
  const tables = channels.map(levelTable)
  return [toneOf(s.map((v, i) => tables[i % 3]![v]!)), ...channels]
}

/** Temperature and Tint (−100 to 100) closest to these gains of the sRGB values */
function temperatureTintOf([r, g, b]: Rgb): { temperature: number; tint: number } {
  // Temperature multiplies red by 1 + 0.3t and blue by 1 − 0.3t, Tint green by 1 − 0.3t'
  const ratio = r / b
  const t = within((ratio - 1) / (0.3 * (ratio + 1)), -1, 1)
  const tint = within((1 - (g / Math.sqrt(r * b)) * Math.sqrt(1 - 0.09 * t * t)) / 0.3, -1, 1)
  return { temperature: Math.round(t * 100), tint: Math.round(tint * 100) }
}

/** the Temperature/Tint dialog's Auto: the cast as Temperature and Tint */
export function autoTemperatureTint(p: Pixels, mask?: Mask) {
  return castTemperatureTint(samples(p, mask))
}
function castTemperatureTint(s: Uint8Array) {
  const gains = castGains(s) ?? [1, 1, 1]
  return temperatureTintOf(gains.map((k) => k ** (1 / GAMMA)) as unknown as Rgb)
}

/** the Temperature/Tint dialog's eyedropper: the values that make this colour neutral */
export function neutralTemperatureTint(rgb: Rgb) {
  const y = luma(...rgb)
  // black (or nearly) holds no colour to neutralise: its gains would be 0 / 0
  if (y < 1) return { temperature: 0, tint: 0 }
  return temperatureTintOf(rgb.map((v) => y / Math.max(1, v)) as unknown as Rgb)
}

/**
 * The Levels dialog's eyedroppers: each colour channel's levels set so that `rgb` becomes
 * black, white, or a neutral grey of its own luma (each channel's gamma)
 */
export function pickLevels(
  channels: readonly Level[],
  rgb: Rgb,
  point: 'black' | 'grey' | 'white',
): Level[] {
  const y = luma(...rgb)
  return channels.map((l, i) => {
    if (!i) return { ...l }
    const v = rgb[i - 1]!
    if (point === 'black') return { ...l, black: Math.min(v, l.white - 2) }
    if (point === 'white') return { ...l, white: Math.max(v, l.black + 2) }
    const t = within((v - l.black) / (l.white - l.black), 0.004, 0.996)
    const u = within((y - l.low) / (l.high - l.low || 1), 0.004, 0.996)
    return { ...l, gamma: round2(within(Math.log(t) / Math.log(u), 0.1, 9.99)) }
  })
}

// ── Auto Enhance ─────────────────────────────────────────────────────

export type StepId = 'noise' | 'tone' | 'color' | 'sharpen'

export interface Step {
  id: StepId
  needed: boolean
  /** the one-line finding, a late string */
  finding: LateKey
}

/** what Auto Enhance found, and each step's values at full strength */
export interface Plan {
  /** in the order they run; a black and white picture has no colour step */
  steps: Step[]
  /** Reduce noise's strength */
  noise: number
  /** Levels' RGB channel */
  tone: Level
  temperature: number
  tint: number
  /** Unsharp mask's amount (%) and radius (px) */
  amount: number
  radius: number
  /** the measures, for the AI's analyse */
  measures: {
    meanLuma: number
    black: number
    white: number
    a: number
    b: number
    noiseSigma: number
    sharpness: number
  }
}

/** noise and softness read a crop of at most this side from the middle, at full resolution */
const CROP = 1024

/** the luma of the middle crop */
function middleLuma(p: Pixels): { w: number; h: number; y: Float32Array } {
  const w = Math.min(CROP, p.width)
  const h = Math.min(CROP, p.height)
  const x0 = (p.width - w) >> 1
  const y0 = (p.height - h) >> 1
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = ((y + y0) * p.width + x + x0) * 4
      out[y * w + x] = luma(p.data[i]!, p.data[i + 1]!, p.data[i + 2]!)
    }
  return { w, h, y: out }
}

/**
 * Noise σ (0–255) by Immerkaer's Laplacian difference kernel, its median absolute response
 * (the median keeps edges out), and the variance of the 4-neighbour Laplacian
 */
function noiseAndDetail(p: Pixels): { sigma: number; laplace: number } {
  const { w, h, y } = middleLuma(p)
  if (w < 3 || h < 3) return { sigma: 0, laplace: 0 }
  const counts = new Uint32Array(16 * 255 + 1)
  let sum = 0
  let sq = 0
  let n = 0
  for (let j = 1; j < h - 1; j++)
    for (let i = 1; i < w - 1; i++) {
      const at = j * w + i
      const c = y[at]!
      const edges = y[at - 1]! + y[at + 1]! + y[at - w]! + y[at + w]!
      const corners = y[at - w - 1]! + y[at - w + 1]! + y[at + w - 1]! + y[at + w + 1]!
      counts[Math.min(counts.length - 1, Math.round(Math.abs(4 * c - 2 * edges + corners)))]!++
      const lap = 4 * c - edges
      sum += lap
      sq += lap * lap
      n++
    }
  let seen = 0
  let median = 0
  while ((seen += counts[median]!) <= n / 2) median++
  const mean = sum / n
  return { sigma: median / (0.6745 * 6), laplace: sq / n - mean * mean }
}

/** CIELAB a* and b* (D65) of a linear colour */
function labAb(r: number, g: number, b: number): [number, number] {
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505)
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)
  return [500 * (x - y), 200 * (y - z)]
}

/**
 * The cast: `grey`, the mean of the near-grey mid-tones' colour and the near-grey highlights'
 * colour (each when at least 0.5 % of the samples) in linear light, as a* and b*;
 * and the mean chroma (largest minus smallest channel)
 */
function colourOf(s: Uint8Array) {
  // [r, g, b, count] in linear light: the mid-tones, the highlights
  const mid = [0, 0, 0, 0]
  const high = [0, 0, 0, 0]
  let chroma = 0
  for (let i = 0; i < s.length; i += 3) {
    const r = s[i]!
    const g = s[i + 1]!
    const b = s[i + 2]!
    const max = Math.max(r, g, b)
    const spread = max - Math.min(r, g, b)
    chroma += spread
    // a cast shows in what should be grey: strongly coloured pixels are the scene's own colour
    if (spread > 0.5 * max) continue
    const at = (m: number[]) => {
      m[0]! += LINEAR[r]!
      m[1]! += LINEAR[g]!
      m[2]! += LINEAR[b]!
      m[3]!++
    }
    if (midtone(r, g, b)) at(mid)
    // warm light and coloured objects tint the mid-tones; a cast tints the whites too
    if (luma(r, g, b) > 190) at(high)
  }
  const n = s.length / 3
  // a few stray brownish pixels in a saturated picture are no evidence of a cast
  const both = [mid, high].filter((m) => m[3]! > 0.005 * n)
  // the two groups' mean colours, averaged
  const grey = [0, 1, 2].map((c) =>
    both.length ? both.reduce((sum, m) => sum + m[c]! / m[3]!, 0) / both.length : 1,
  ) as unknown as Rgb
  const [a, b] = labAb(...grey)
  return { a, b, chroma: n ? chroma / n : 0, grey }
}

/**
 * the layer's mean chroma (max − min of a pixel's channels) over the samples, as Auto Enhance
 * measures it: under 3 is black and white (Colorize's row is for those)
 */
export function meanChroma(p: Pixels, mask?: Mask): number {
  return Math.round(colourOf(samples(p, mask)).chroma * 10) / 10
}

/** the standard deviation of luma over the samples */
function lumaDeviation(s: Uint8Array, mean: number): number {
  let sq = 0
  for (let i = 0; i < s.length; i += 3) sq += (luma(s[i]!, s[i + 1]!, s[i + 2]!) - mean) ** 2
  return s.length ? Math.sqrt(sq / (s.length / 3)) : 0
}

/** Image › Auto Enhance's analysis of the layer (inside `mask` for tone and colour) */
export function analyse(p: Pixels, mask?: Mask): Plan {
  const s = samples(p, mask)
  const { black, white, mean } = points(s)
  const tone = toneOf(s)
  // the thresholds were tuned on 40 library photos and their degraded copies (the spec's
  // Auto Enhance tuning): a night scene is dark but keeps its highlights, a white-backed
  // product is bright but keeps its shadows
  const toneFinding: LateKey =
    mean < 110 && white < 200 && black < 40
      ? 'autoTooDark'
      : mean > 170 && black > 60
        ? 'autoTooBright'
        : white - black < 180
          ? 'autoLowContrast'
          : 'autoFine'
  const { a, b, chroma, grey: castRgb } = colourOf(s)
  const grey = chroma < 3
  const cast = Math.hypot(a, b) > 20
  const colorFinding: LateKey = !cast
    ? 'autoFine'
    : Math.abs(b) >= Math.abs(a)
      ? b > 0
        ? 'autoWarmCast'
        : 'autoCoolCast'
      : a > 0
        ? 'autoMagentaCast'
        : 'autoGreenCast'
  // corrected from the same near-grey colour the cast was measured on, not the whole
  // picture's, so a scene's own colours are not pulled toward grey
  const y = 0.2126 * castRgb[0] + 0.7152 * castRgb[1] + 0.0722 * castRgb[2]
  const tt = grey
    ? { temperature: 0, tint: 0 }
    : temperatureTintOf(
        // Auto Color's 0.6–1.6 gain limit, so a toned picture is softened, not stripped
        castRgb.map(
          (v) => within(y / Math.max(v, 1e-6), 0.6, 1.6) ** (1 / GAMMA),
        ) as unknown as Rgb,
      )
  const { sigma, laplace } = noiseAndDetail(p)
  const sharpness = laplace - 20 * sigma * sigma
  const soft = lumaDeviation(s, mean) > 12 && sharpness < 120
  const neutral = tone.black === 0 && tone.white === 255 && tone.gamma === 1
  const steps: Step[] = [
    // fine texture (stone, denim, pencil) measures up to σ 5; shot noise above
    { id: 'noise', needed: sigma > 5, finding: sigma > 5 ? 'autoNoise' : 'autoFine' },
    { id: 'tone', needed: toneFinding !== 'autoFine' && !neutral, finding: toneFinding },
    ...(grey
      ? []
      : [
          {
            id: 'color' as const,
            needed: cast && (tt.temperature !== 0 || tt.tint !== 0),
            finding: colorFinding,
          },
        ]),
    { id: 'sharpen', needed: soft, finding: soft ? 'autoSoft' : 'autoFine' },
  ]
  return {
    steps,
    noise: round2(within(sigma * 0.75, 1, 10)),
    tone,
    ...tt,
    amount: 80,
    radius: 1,
    measures: {
      meanLuma: Math.round(mean),
      black,
      white,
      a: round2(a),
      b: round2(b),
      noiseSigma: round2(sigma),
      sharpness: Math.round(sharpness),
    },
  }
}

/** each step's suggested strength (0–100): 100 where it is needed */
export const suggested = (plan: Plan): Record<StepId, number> =>
  Object.fromEntries(plan.steps.map((s) => [s.id, s.needed ? 100 : 0])) as Record<StepId, number>

/** Auto Enhance's filter values (`src/filters/auto-enhance.ts`) for the steps' strengths (0–100; 0 or missing leaves a step out) */
export function enhanceValues(plan: Plan, strengths: Partial<Record<StepId, number>>) {
  const has = new Set(plan.steps.map((s) => s.id))
  const k = (id: StepId) => (has.has(id) ? within(strengths[id] ?? 0, 0, 100) / 100 : 0)
  const tone = k('tone')
  const color = k('color')
  return {
    noise: k('noise') ? round2(Math.max(1, plan.noise * k('noise'))) : 0,
    black: Math.round(plan.tone.black * tone),
    gamma: round2(1 + (plan.tone.gamma - 1) * tone),
    white: Math.round(255 - (255 - plan.tone.white) * tone),
    // `|| 0`: no −0 in the values (JSON and the AI's summary print it as 0 anyway)
    temperature: Math.round(plan.temperature * color) || 0,
    tint: Math.round(plan.tint * color) || 0,
    amount: Math.round(plan.amount * k('sharpen')),
    radius: plan.radius,
  }
}
