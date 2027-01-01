// SPDX-License-Identifier: Apache-2.0
/**
 * The robot singer (docs/spec/music/singer.md, The voice): a formant synthesizer that sings a
 * phrase of syllables in one piece. Written from Klatt's published description (1980).
 */
import type { PhraseNote } from '../../sing/phrases'
import { herPhoneOf, phoneOf, phoneSeconds, type Phone, type PhoneName } from '../../sing/phones'
import { fadeIn, highpass1, mtof, release, type VoiceInput } from './voice'

/** samples between two settings of the resonators */
const BLOCK = 32
/** the RMS of a held vowel at velocity 1 */
const LEVEL = 0.17
const BURST_SECONDS = 0.012
const BREATH_AFTER_STOP_SECONDS = 0.06
/** the mouth starts to move this long before a sound begins */
const AHEAD_SECONDS = 0.025
/**
 * A nasal vowel (Klatt 1980): a resonance of the nose and, above it, a gap in the sound, which weakens
 * the first resonance; the gap lies on the resonance and both cancel in every other sound.
 */
const NOSE = { hz: 270, gap: 470, width: 100 }
/** harmonics up to here decide the level */
const HEARD_HZ = 4000

/** What makes one singer differ from another. */
interface Body {
  phoneOf: (name: PhoneName) => Phone
  /** the fixed upper resonances, Hz */
  upper: [number, number]
  /** the five bandwidths, Hz */
  widths: [number, number, number, number, number]
  /** the pitch (Hz) the phones are for; the mouth gets smaller by `perSemitone` above it, up to `most` */
  speech: { hz: number; perSemitone: number; most: number }
  /** the first harmonic of the glottal pulse over a sawtooth's: more is softer */
  first: number
}
const HIS: Body = {
  phoneOf,
  upper: [3500, 4500],
  widths: [70, 90, 130, 250, 300],
  speech: { hz: 130.8, perSemitone: 0.006, most: 36 },
  first: 1,
}
const HERS: Body = {
  phoneOf: herPhoneOf,
  upper: [4100, 5250],
  widths: [85, 105, 150, 280, 330],
  speech: { hz: 220, perSemitone: 0.003, most: 24 },
  first: 1.8,
}

/** What the voice does from `from` on. */
interface Pose {
  from: number
  f: Phone['f']
  v: number
  h: number
  n?: Phone['n']
  damped?: boolean
  nasal?: boolean
  /** the end of a diphthong: a slow slide */
  slide?: boolean
}

/** One phone from `from` to `to`; a stop is a closure, a burst and, before a vowel, breath. */
function poses(
  { phoneOf }: Body,
  name: PhoneName,
  from: number,
  to: number,
  before?: PhoneName,
  next?: PhoneName,
) {
  const phone = phoneOf(name)
  const { v, h = 0, damped } = phone
  let { f, n } = phone
  const nextPhone = next && phoneOf(next)
  // h is the breath of the vowel after it
  if (name === 'HH' && nextPhone) f = nextPhone.f
  // the back of the tongue shuts the mouth where the vowel beside it has it, further front for "ee"
  if (name === 'NG' && before && phoneOf(before).f[1] < 1600) f = [f[0], 1050, f[2]]
  if ((name === 'K' || name === 'G') && nextPhone?.v) {
    const f2 = 0.3 * f[1] + 0.7 * nextPhone.f[1]
    f = [f[0], f2, f[2]]
    n = [1.28 * f2 + 60, 700, n![2]]
  }
  // the l of "well" is darker than that of "let"
  if (name === 'L' && !(nextPhone && nextPhone.v > 0.6)) f = phoneOf('DARK').f
  const slide = name[0] === '~'
  // the whole of a nasal diphthong is nasal
  const nasal = phone.nasal || (slide && before?.endsWith('*'))
  if (!phone.stop) return [{ from, f, v, h, n, damped, nasal, slide }] as Pose[]
  const hiss = nextPhone && !nextPhone.stop ? nextPhone.n : undefined
  const breathed = phone.stop === 'breathed' && !hiss && before !== 'S' && before !== 'SH'
  const length = to - from
  const breath = breathed ? Math.min(BREATH_AFTER_STOP_SECONDS, length * 0.5) : 0
  const burst = Math.min(BURST_SECONDS, length * 0.3)
  const out: Pose[] = [{ from, f, v, h: 0 }]
  // ch and ts open with a burst of their own hiss
  if (hiss) n = [hiss[0], hiss[1], hiss[2] * 1.6]
  out.push({ from: to - breath - burst, f, v: 0, h: 0, n })
  if (breath) out.push({ from: to - breath, f: nextPhone?.f ?? f, v: 0, h: 0.3 })
  return out
}

/** The phrase's phones in time (docs/spec/music/singer.md): vowels start on their notes. */
function timeline(body: Body, notes: PhraseNote[]): Pose[] {
  const starts = notes.flatMap((n, i) => (n.syllable || i === 0 ? [i] : []))
  const out: Pose[] = []
  const run = (
    phones: PhoneName[],
    from: number,
    scale: number,
    before?: PhoneName,
    next?: PhoneName,
  ) => {
    let at = from
    const seconds = phoneSeconds(phones)
    phones.forEach((name, i) => {
      const to = at + seconds[i]! * scale
      out.push(...poses(body, name, at, to, phones[i - 1] ?? before, phones[i + 1] ?? next))
      at = to
    })
  }
  const sum = (phones: PhoneName[]) => phoneSeconds(phones).reduce((s, d) => s + d, 0)
  starts.forEach((first, g) => {
    const { on, held, off } = notes[first]!.syllable ?? { on: [], held: 'A', off: [] }
    const begin = notes[first]!.at
    const nextIndex = starts[g + 1]
    const next = nextIndex === undefined ? undefined : notes[nextIndex]!.syllable
    const end = nextIndex === undefined ? notes.at(-1)!.end : notes[nextIndex]!.at
    let vowelAt = begin
    if (g === 0 && on.length) {
      // where the piece starts there may be no time before the beat
      const seconds = Math.min(sum(on), begin + 0.4 * (end - begin))
      vowelAt = Math.max(begin, seconds)
      run(on, vowelAt - seconds, seconds / sum(on), undefined, held)
    }
    const { f, v, damped, nasal } = body.phoneOf(held)
    out.push({ from: vowelAt, f, v, h: 0, damped, nasal })
    // this syllable's last consonants and the next one's first share the end of the note
    const nextOn = next?.on ?? []
    const wanted = sum(off) + sum(nextOn)
    const scale = wanted ? Math.min(1, (0.6 * (end - vowelAt)) / wanted) : 1
    run(off, end - wanted * scale, scale, held, nextOn[0] ?? next?.held)
    run(nextOn, end - sum(nextOn) * scale, scale, off.at(-1) ?? held, next?.held)
  })
  return out
}

/** A resonance's gain at `hz`, 1 at 0 Hz. */
function resonance(hz: number, f: number, width: number): number {
  const w = width / 2
  const top = f * f + w * w
  return top / Math.hypot(top - hz * hz, width * hz)
}

const towards = (seconds: number, sr: number) => 1 - Math.exp(-BLOCK / (sr * seconds))

function sing(body: Body, { midi, hold, vel, p, sr, n, rng, phrase }: VoiceInput): Float64Array {
  const { upper, widths, speech, first: softness } = body
  const notes = phrase ?? [
    { at: 0, end: hold, midi, vel: 1, syllable: { on: [], held: 'A', off: [] } } as PhraseNote,
  ]
  const line = timeline(body, notes)
  const out = new Float64Array(n)
  const nyquist = sr * 0.45

  // the mouth: two one-pole steps to each target, so it starts and stops smoothly
  const first = line[0]!.f
  const mouth = [...first]
  const goal = [...first]
  const quick = towards(0.012, sr)
  const slow = towards(0.035, sr)
  const levelStep = towards(0.006, sr)
  const hissStep = towards(0.004, sr)
  const glide = towards(Math.max(0.002, p.glide! / 3), sr)
  const tune = [Math.log(mtof(notes[0]!.midi)), Math.log(mtof(notes[0]!.midi))]
  let loud = notes[0]!.vel
  let voiced = 0
  let breathing = 0
  let hissing = 0
  let hiss: NonNullable<Phone['n']> = [5000, 2000, 0]
  const hasNasals = line.some((pose) => pose.nasal)
  const noseR = Math.exp((-Math.PI * NOSE.width) / sr)
  const noseB = 2 * noseR * Math.cos((2 * Math.PI * NOSE.hz) / sr)
  const noseC = -noseR * noseR
  let gap = NOSE.hz
  let nose1 = 0
  let nose2 = 0
  let mouth1 = 0
  let mouth2 = 0

  const b = new Float64Array(5)
  const c = new Float64Array(5)
  const y1 = new Float64Array(5)
  const y2 = new Float64Array(5)
  let phase = 0.5
  let tilted = 0
  let voiceGain = 0
  let noiseGain = 0
  let hissGain = 0
  let h1 = 0
  let h2 = 0
  let x1 = 0
  let x2 = 0
  let now = 0
  let soon = 0
  let note = 0

  for (let start = 0; start < n; start += BLOCK) {
    const t = start / sr
    while (line[now + 1] && line[now + 1]!.from <= t) now++
    while (line[soon + 1] && line[soon + 1]!.from <= t + AHEAD_SECONDS) soon++
    while (notes[note + 1] && notes[note + 1]!.at <= t) note++
    const pose = line[now]!
    const shape = line[soon]!
    const playing = notes[note]!

    // pitch: a glide between notes, then vibrato
    const goalPitch = Math.log(mtof(playing.midi))
    tune[0]! += glide * (goalPitch - tune[0]!)
    tune[1]! += glide * (tune[0]! - tune[1]!)
    const since = t - playing.at - p.vibratoDelay!
    const depth = p.vibratoDepth! * Math.max(0, Math.min(1, since / 0.3))
    const f0 = Math.exp(
      tune[1]! + ((depth * Math.LN2) / 1200) * Math.sin(2 * Math.PI * p.vibratoRate! * t),
    )

    // a higher singer has a smaller mouth
    const above = Math.max(-6, Math.min(speech.most, 12 * Math.log2(f0 / speech.hz)))
    const tract = p.tone! * (1 + speech.perSemitone * above)
    const step = shape.slide ? slow : quick
    for (let k = 0; k < 3; k++) {
      goal[k]! += step * (shape.f[k]! - goal[k]!)
      mouth[k]! += step * (goal[k]! - mouth[k]!)
    }
    const f = [...mouth, ...upper].map((hz) => hz * tract)
    if (pose.v === 1) {
      f[0] = Math.max(f[0]!, f0 * 1.05)
      f[1] = Math.max(f[1]!, f[0]! + 200)
      f[2] = Math.max(f[2]!, f[1]! + 200)
    }
    // on a high note the gap stays between the first two harmonics: on one it would take the note away
    if (hasNasals) gap += quick * ((shape.nasal ? Math.max(NOSE.gap, 1.5 * f0) : NOSE.hz) - gap)
    const gapB = 2 * noseR * Math.cos((2 * Math.PI * gap) / sr)
    const noseLevel = (1 - noseB - noseC) / (1 - gapB - noseC)
    const damping = pose.damped ? 2.5 : 1
    for (let k = 0; k < 5; k++) {
      const r = Math.exp((-Math.PI * widths[k]! * damping) / sr)
      b[k] = 2 * r * Math.cos((2 * Math.PI * Math.min(f[k]!, nyquist)) / sr)
      c[k] = -r * r
    }

    // levels: what the resonances make of the voice and of noise is taken out again
    const fall = playing.recover === undefined ? 1 : Math.exp(-(t - playing.at) / 0.12)
    const force = playing.vel * (fall + (1 - fall) * (playing.recover ?? 1))
    loud += levelStep * (force - loud)
    voiced += levelStep * (pose.v - voiced)
    breathing += levelStep * (pose.h + p.breath! * pose.v - breathing)
    hissing += hissStep * ((pose.n?.[2] ?? 0) - hissing)
    if (pose.n) hiss = pose.n
    const cutoff = 700 * 8 ** p.brightness! * (0.6 + 0.4 * Math.min(1, vel * loud))
    let power = 0
    let noise = 0
    for (let hz = f0, k = 1; hz < HEARD_HZ; hz += f0, k++) {
      let gain = 1
      if (hasNasals) gain = resonance(hz, NOSE.hz, NOSE.width) / resonance(hz, gap, NOSE.width)
      for (let i = 0; i < 5; i++) gain *= resonance(hz, f[i]!, widths[i]! * damping)
      noise += gain * gain
      if (k === 1) gain *= softness
      power += (gain * gain) / (k * k * (1 + (hz / cutoff) ** 2))
    }
    const voiceTo = (LEVEL * loud * voiced) / Math.sqrt((power * 2) / Math.PI ** 2)
    const noiseTo = (LEVEL * loud * breathing) / Math.sqrt((noise * f0) / (sr / 2))
    const [centre, width] = hiss
    const hissTo = (LEVEL * loud * hissing) / Math.sqrt((Math.PI * width) / sr)
    const w = (2 * Math.PI * Math.min(centre, nyquist)) / sr
    const alpha = Math.sin(w) * Math.sinh(Math.min(2, (width * Math.PI) / sr / Math.sin(w)))
    const cos = Math.cos(w)

    const tilt = 1 - Math.exp((-2 * Math.PI * cutoff) / sr)
    const dt = f0 / sr
    const size = Math.min(BLOCK, n - start)
    const voiceStep = (voiceTo - voiceGain) / BLOCK
    const noiseStep = (noiseTo - noiseGain) / BLOCK
    const hissStepTo = (hissTo - hissGain) / BLOCK
    for (let i = start; i < start + size; i++) {
      voiceGain += voiceStep
      noiseGain += noiseStep
      hissGain += hissStepTo
      // the glottal pulse: a sawtooth, its step rounded over a sample on either side (PolyBLEP)
      const pulse = phase
      let saw = 2 * pulse - 1
      if (phase < dt) saw -= 2 * (phase / dt) - (phase / dt) ** 2 - 1
      else if (phase > 1 - dt) saw -= (1 + (phase - 1) / dt) ** 2
      phase += dt
      if (phase >= 1) phase -= 1
      // the sawtooth is −(2/π) Σ sin(2πkφ)/k
      if (softness !== 1) saw -= (softness - 1) * (2 / Math.PI) * Math.sin(2 * Math.PI * pulse)
      tilted += tilt * (saw - tilted)
      const white = (2 * rng.next() - 1) * 1.732
      let y = tilted * voiceGain + white * noiseGain
      for (let k = 0; k < 5; k++) {
        const next = (1 - b[k]! - c[k]!) * y + b[k]! * y1[k]! + c[k]! * y2[k]!
        y2[k] = y1[k]!
        y1[k] = next
        y = next
      }
      if (hasNasals) {
        const next =
          noseLevel * (y - gapB * mouth1 - noseC * mouth2) + noseB * nose1 + noseC * nose2
        mouth2 = mouth1
        mouth1 = y
        nose2 = nose1
        nose1 = next
        y = next
      }
      const x = white * hissGain
      const h = (alpha * (x - x2) + 2 * cos * h1 - (1 - alpha) * h2) / (1 + alpha)
      x2 = x1
      x1 = x
      h2 = h1
      h1 = h
      out[i] = y + h
    }
  }
  highpass1(out, 30, sr)
  fadeIn(out, sr, 0.004)
  release(out, sr, hold, p.release!)
  return out
}

export const singLow = (input: VoiceInput) => sing(HIS, input)
export const singHigh = (input: VoiceInput) => sing(HERS, input)
