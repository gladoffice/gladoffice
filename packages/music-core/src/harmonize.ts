// SPDX-License-Identifier: Apache-2.0
/**
 * Chord suggestions from a melody (docs/spec/music.md, Harmonizer): a deterministic,
 * rule-based harmonizer. Each bar (or half bar, when the melody asks for it) gets one
 * chord from the key's diatonic chords, the dominant seventh and the common secondary
 * dominants, chosen for how well its tones cover the melody's weighted notes, with
 * common-progression preferences and a cadence at the phrase's end. No AI, no randomness.
 */
import {
  barEvents,
  sectionContexts,
  timeVoice,
  voiceEvents,
  type MusicDoc,
  type Section,
  type Track,
  type VoiceNo,
} from './model'
import { parseChord, parseKey, type KeyInfo } from './theory'

export interface HarmonizeOptions {
  section: string
  /** first bar, 1-based (default 1) */
  bar?: number
  /** last bar (default: the section's last) */
  toBar?: number
  /** the melody's track (default: the first notes track) */
  track?: string
  /** the melody's voice (default 1) */
  voice?: VoiceNo
}
export interface ChordChoice {
  symbol: string
  /** the chord's function in the bar's key: "I", "V7", "V/V", "iv" … */
  degree: string
  /** how much of the slot's weighted melody the chord's tones cover, 0 to 1 */
  score: number
}
export interface SuggestedChord extends ChordChoice {
  /** 1-based bar of the section */
  bar: number
  /** 1-based beat of the bar, as `set_chord` takes it */
  beat: number
  /** the next best chords for this slot by fit, best first (at most 3) */
  alternatives: ChordChoice[]
}

interface Candidate {
  symbol: string
  degree: string
  tones: number[]
  /** a seventh: a melody note on it counts half */
  seventh?: number
  root: number
  /** a small preference for the primary chords */
  prior: number
}

/** The chords a key offers, in a fixed order (ties go to the earlier one). */
export function harmonyCandidates(key: KeyInfo): Candidate[] {
  const s = key.scale
  const list: [string, string, number][] =
    key.mode === 'major'
      ? [
          [key.triads[0]!, 'I', 0.1],
          [key.triads[3]!, 'IV', 0.1],
          [key.triads[4]!, 'V', 0.1],
          [key.triads[5]!, 'vi', 0.05],
          [key.triads[1]!, 'ii', 0.05],
          [key.triads[2]!, 'iii', 0],
          [`${s[4]}7`, 'V7', 0],
          [s[1]!, 'V/V', -0.1],
          [s[2]!, 'V/vi', -0.1],
          [s[5]!, 'V/ii', -0.15],
        ]
      : [
          [key.triads[0]!, 'i', 0.1],
          [key.triads[3]!, 'iv', 0.1],
          [s[4]!, 'V', 0.1],
          [key.triads[5]!, 'VI', 0.05],
          [key.triads[2]!, 'III', 0.05],
          [key.triads[6]!, 'VII', 0],
          [`${s[4]}7`, 'V7', 0],
          [`${s[0]}7`, 'V/iv', -0.15],
        ]
  return list.flatMap(([symbol, degree, prior]) => {
    const chord = parseChord(symbol)
    if (!chord) return []
    const seventh = symbol.endsWith('7') ? chord.tones[3] : undefined
    return [
      {
        symbol,
        degree,
        tones: chord.tones,
        root: chord.root,
        prior,
        ...(seventh !== undefined ? { seventh } : {}),
      },
    ]
  })
}

/** Progression preferences: [from, to, bonus] by degree (docs/spec/music.md, Harmonizer). */
const TRANSITIONS: [string, string, number][] = [
  ['V', 'I', 0.3],
  ['V7', 'I', 0.35],
  ['IV', 'V', 0.2],
  ['IV', 'V7', 0.2],
  ['ii', 'V', 0.25],
  ['ii', 'V7', 0.25],
  ['I', 'IV', 0.15],
  ['I', 'V', 0.1],
  ['I', 'vi', 0.1],
  ['vi', 'ii', 0.15],
  ['vi', 'IV', 0.15],
  ['IV', 'I', 0.1],
  ['V', 'vi', 0.05],
  ['iii', 'vi', 0.1],
  ['V/V', 'V', 0.3],
  ['V/V', 'V7', 0.3],
  ['V/vi', 'vi', 0.3],
  ['V/ii', 'ii', 0.3],
  ['V', 'IV', -0.15],
  ['V7', 'IV', -0.2],
  ['i', 'iv', 0.15],
  ['i', 'V', 0.1],
  ['iv', 'V', 0.2],
  ['iv', 'V7', 0.2],
  ['V', 'i', 0.3],
  ['V7', 'i', 0.35],
  ['VI', 'iv', 0.1],
  ['VI', 'V', 0.1],
  ['i', 'VI', 0.1],
  ['III', 'VI', 0.1],
  ['VII', 'III', 0.15],
  ['iv', 'i', 0.1],
  ['V/iv', 'iv', 0.3],
]
const transition = (from: string, to: string) => {
  if (from === to) return -0.05
  return TRANSITIONS.find(([a, b]) => a === from && b === to)?.[2] ?? 0
}
const tonic = (d: string) => d === 'I' || d === 'i'
const dominant = (d: string) => d === 'V' || d === 'V7'

/** The melody of one slot: weight per pitch class. */
interface Slot {
  bar: number
  /** 1-based beat */
  beat: number
  weights: number[]
}

/** How strongly a note at `at` ticks counts: the bar's start, its middle, a beat, between. */
function accentAt(at: number, beatTicks: number, half: number | undefined): number {
  if (at === 0) return 1.5
  if (half !== undefined && Math.abs(at - half) < 1e-6) return 1.2
  if (Math.abs(at / beatTicks - Math.round(at / beatTicks)) < 1e-6) return 1
  return 0.6
}

function slotsOf(
  doc: MusicDoc,
  section: Section,
  track: Track,
  voice: VoiceNo,
  from: number,
  to: number,
) {
  const contexts = sectionContexts(doc, section)
  const out: { slots: Slot[]; key: KeyInfo }[] = []
  for (let b = from; b <= to; b++) {
    const context = contexts[b - 1]!
    const [n, d] = context.timeSig
    const compound = d === 8 && n % 3 === 0 && n > 3
    const beatTicks = (compound ? 3 : 1) * (192 / d)
    const full = (n * 192) / d
    // a bar splits in two only when its beats do (2/4, 4/4, 6/8, 12/8) and it is not a pickup
    const half =
      context.ticks === full && (compound ? (n / 3) % 2 === 0 : n % 2 === 0) ? full / 2 : undefined
    const events = voiceEvents(barEvents(doc, section.bars[b - 1]!, track.id, context.ticks), voice)
    const parts =
      half === undefined
        ? [[0, context.ticks]]
        : [
            [0, half],
            [half, context.ticks],
          ]
    const slots: Slot[] = parts.map(([start]) => ({
      bar: b,
      beat: Math.round(start! / (192 / d)) + 1,
      weights: Array.from({ length: 12 }, () => 0),
    }))
    for (const { event, start, ticks } of timeVoice(events)) {
      if (event.grace || event.pitch === null || ticks <= 0) continue
      parts.forEach(([a, z], i) => {
        const inside = Math.min(z!, start + ticks) - Math.max(a!, start)
        if (inside <= 1e-6) return
        const accent = start >= a! - 1e-6 ? accentAt(start, beatTicks, half) : 1
        for (const pitch of [event.pitch!, ...(event.chord ?? [])])
          slots[i]!.weights[((pitch % 12) + 12) % 12]! += (inside / 48) * accent
      })
    }
    out.push({ slots, key: parseKey(context.key) ?? parseKey('C major')! })
  }
  return out
}

const total = (w: number[]) => w.reduce((a, b) => a + b, 0)
/** The share of the slot's weight on the chord's tones, 0 to 1 (0 for an empty slot). */
function coverage(c: Candidate, weights: number[]): number {
  const sum = total(weights)
  if (sum <= 0) return 0
  return c.tones.reduce((a, pc) => a + weights[pc]! * (pc === c.seventh ? 0.5 : 1), 0) / sum
}
/** A slot's own score for a chord: coverage, a bonus for the root in the melody, the prior. */
function local(c: Candidate, weights: number[]): number {
  const sum = total(weights)
  const root = sum > 0 ? weights[c.root]! / sum : 0
  return 2 * coverage(c, weights) + 0.1 * root + c.prior
}
const round = (x: number) => Math.round(x * 1000) / 1000

/** Merge a bar's halves into one slot when one chord covers the bar nearly as well. */
function chooseSplits(bars: { slots: Slot[]; key: KeyInfo }[]): { slot: Slot; key: KeyInfo }[] {
  const out: { slot: Slot; key: KeyInfo }[] = []
  for (const { slots, key } of bars) {
    const candidates = harmonyCandidates(key)
    const whole: Slot = {
      bar: slots[0]!.bar,
      beat: 1,
      weights: slots.reduce<number[]>(
        (w, s) => w.map((x, i) => x + s.weights[i]!),
        Array(12).fill(0),
      ),
    }
    if (slots.length === 2) {
      const best = (w: number[]) => Math.max(...candidates.map((c) => coverage(c, w)))
      const sum = total(whole.weights)
      const halves = slots.reduce((a, s) => a + best(s.weights) * total(s.weights), 0)
      // the halves must both hold melody and fit clearly better than one chord
      if (
        sum > 0 &&
        slots.every((s) => total(s.weights) > 0) &&
        halves / sum - best(whole.weights) > 0.3
      ) {
        out.push(...slots.map((slot) => ({ slot, key })))
        continue
      }
    }
    out.push({ slot: whole, key })
  }
  return out
}

/**
 * One chord per slot for bars `bar` to `toBar` of a section, with scores and
 * alternatives (docs/spec/music.md, Harmonizer). Deterministic.
 */
export function suggestChords(doc: MusicDoc, options: HarmonizeOptions): SuggestedChord[] {
  const section = doc.sections.find((s) => s.id === options.section)
  if (!section) throw new Error(`unknown section "${options.section}"`)
  const track =
    options.track === undefined
      ? doc.tracks.find((t) => t.kind === 'notes')
      : doc.tracks.find((t) => t.id === options.track)
  if (!track || track.kind !== 'notes') throw new Error('the melody must be a notes track')
  const from = options.bar ?? 1
  const to = options.toBar ?? section.bars.length
  const slots = chooseSplits(slotsOf(doc, section, track, options.voice ?? 1, from, to))
  const n = slots.length
  if (!n) return []
  const lastBar = slots[n - 1]!.slot.bar
  /** positional bonuses: start on the tonic, end with a cadence, half cadences each 4 bars */
  const position = (i: number, c: Candidate): number => {
    const { bar } = slots[i]!.slot
    const relative = bar - from
    const lastOfBar = i === n - 1 || slots[i + 1]!.slot.bar !== bar
    let bonus = 0
    if (i === 0 && tonic(c.degree)) bonus += 0.4
    // the last slot is a cadence: the tonic, or a half cadence on the dominant
    if (i === n - 1) bonus += tonic(c.degree) ? 0.6 : c.degree === 'V' ? 0.2 : 0
    if (i === n - 2 && dominant(c.degree)) bonus += 0.4
    if (i === n - 2 && (c.degree === 'IV' || c.degree === 'iv')) bonus += 0.1
    if (to - from + 1 >= 8 && lastOfBar && bar !== lastBar) {
      // phrase ends inside a long range: a half cadence after 4 bars, a full one after 8
      if (relative % 8 === 3 && dominant(c.degree)) bonus += 0.2
      if (relative % 8 === 7 && tonic(c.degree)) bonus += 0.3
    }
    return bonus
  }
  // Viterbi over the slots
  const options_ = slots.map(({ key }) => harmonyCandidates(key))
  let scores = options_[0]!.map((c) => local(c, slots[0]!.slot.weights) + position(0, c))
  const back: number[][] = [options_[0]!.map(() => -1)]
  for (let i = 1; i < n; i++) {
    const here = options_[i]!
    const prev = options_[i - 1]!
    const next: number[] = []
    const from_: number[] = []
    for (const c of here) {
      let best = -Infinity
      let arg = 0
      prev.forEach((p, k) => {
        const s = scores[k]! + transition(p.degree, c.degree)
        if (s > best + 1e-12) {
          best = s
          arg = k
        }
      })
      next.push(best + local(c, slots[i]!.slot.weights) + position(i, c))
      from_.push(arg)
    }
    scores = next
    back.push(from_)
  }
  let pick = 0
  scores.forEach((s, k) => {
    if (s > scores[pick]! + 1e-12) pick = k
  })
  const chosen: number[] = []
  for (let i = n - 1; i >= 0; i--) {
    chosen.unshift(pick)
    pick = back[i]![pick]!
  }
  const out: SuggestedChord[] = []
  slots.forEach(({ slot }, i) => {
    const candidates = options_[i]!
    const c = candidates[chosen[i]!]!
    // the same chord twice in a bar is one chord
    const previous = out.at(-1)
    if (previous && previous.bar === slot.bar && previous.symbol === c.symbol) return
    const alternatives = candidates
      .filter((x) => x !== c)
      .map((x) => ({ x, fit: coverage(x, slot.weights) }))
      .sort((a, b) => b.fit - a.fit || candidates.indexOf(a.x) - candidates.indexOf(b.x))
      .slice(0, 3)
      .map(({ x, fit }) => ({ symbol: x.symbol, degree: x.degree, score: round(fit) }))
    out.push({
      bar: slot.bar,
      beat: slot.beat,
      symbol: c.symbol,
      degree: c.degree,
      score: round(coverage(c, slot.weights)),
      alternatives,
    })
  })
  return out
}
