// SPDX-License-Identifier: Apache-2.0
/**
 * Rendering a score (docs/spec/music.md, Synthesizer): segments per track × bar, the
 * mix with pan, gain and reverb send, the reverb and the master. A segment renders the
 * same wherever its bar sits, so a render of part of the piece equals the same slice of
 * a full render.
 */
import { arrange, secondsAt, secondsFor, type Arrangement } from '../arrange'
import type { MusicDoc, Track } from '../model'
import { playedScore, sings, trackVoice } from '../played-track'
import { singing } from '../sing/on-use'
import type { PhraseNote } from '../sing/phrases'
import type { VoiceData } from './voice-data'
import { renderVoiceData, voiceDataSamples } from './voice-render'
import { applyMaster, compressorFor } from './master'
import { renderMetronome, type MetronomeOptions } from '../metronome'
import { hash32, mulberry32 } from './prng'
import { reverbPlan } from './reverb'
import { CutReverb, fadeOut, fadeSamples, segmentCut, tailCuts } from './cuts'
import { SAMPLE_RATE } from './sample-rate'
import { playedCurve } from '../curves'
import {
  applyCurve,
  curvePart,
  volumeCurveGain,
  type CurvePoint,
} from '@gladoffice/gladformat/curve'

export { SAMPLE_RATE }

/** One track's events of one bar, rendered relative to the bar's start. */
export interface SegmentSpec {
  /** content key: equal keys render equal samples */
  key: string
  track: Track
  /** the id of the section the bar is in, for its section mix */
  section: string
  /** the bar's first sample in the piece */
  start: number
  /** samples the segment lasts */
  length: number
  events: {
    offset: number
    hold: number
    pitches: number[]
    vel: number
    previousMidi?: number
    /** schema 3 */
    pizz?: true
    recover?: number
    /** a singing track: the phrase this event is */
    phrase?: PhraseNote[]
  }[]
  params: Record<string, number>
  /** what plays: the kept voice or the preset's (played-track.ts, `trackVoice`) */
  voice: VoiceData
  /** the voice as a render cache tells it apart */
  voiceKey: string
  /** a percussion voice: a hit's place in the bar seeds it too */
  drum: boolean
  /** a cut tail's fade, [from, to) samples from the segment's start; it ends at the cut */
  cut?: [number, number]
  /** the track's volume curve over the segment, places in samples from its start */
  volume?: CurvePoint[]
  /** one side of a track whose pan moves: such a track has a segment for each side */
  pan?: { side: 0 | 1; points: CurvePoint[] }
}

const dbToGain = (db: number) => 10 ** (db / 20)

/** Constant-power pan: −1 is left, 1 is right. */
function panGains(pan: number): [number, number] {
  const angle = ((pan + 1) * Math.PI) / 4
  return [Math.cos(angle), Math.sin(angle)]
}

/** The segments of every track, in track then bar order. */
export function segmentSpecs(doc: MusicDoc, arrangement: Arrangement, sr: number): SegmentSpec[] {
  const specs: SegmentSpec[] = []
  const cuts = tailCuts(doc, arrangement, sr).tracks
  for (const { track: own, events } of arrangement.tracks) {
    // a kept voice, else the preset's; an unknown preset plays as its fallback
    const { track, voice, params, key: voiceKey, drum, legato, pizzicato } = trackVoice(own)
    const volume = playedCurve(arrangement, track.id, 'volume', sr)
    const pan = playedCurve(arrangement, track.id, 'pan', sr)
    /** One segment: `placed` from the piece's sample `start`, in the section of `bar`. */
    const add = (placed: SegmentSpec['events'], start: number, bar: number, firstNote = start) => {
      let length = Math.max(
        ...placed.map((e) => e.offset + voiceDataSamples(voice, params, e.hold, !!e.pizz, sr)),
      )
      const cut = segmentCut(cuts.get(track.id), start, length, fadeSamples(sr), firstNote)
      if (cut) length = cut[1]
      const part = (points: CurvePoint[]) => curvePart(points, start, start + length)
      const level = volume.length ? part(volume) : undefined
      const sides = pan.length
        ? ([0, 1] as const).map((side) => ({ side, points: part(pan) }))
        : [undefined]
      for (const side of sides)
        specs.push({
          key: JSON.stringify([voiceKey, params, sr, doc.seed, placed, cut, level, side]),
          track,
          section: arrangement.bars[bar]!.section.id,
          start,
          length,
          events: placed,
          params,
          voice,
          voiceKey,
          drum,
          ...(cut ? { cut } : {}),
          ...(level ? { volume: level } : {}),
          ...(side ? { pan: side } : {}),
        })
    }
    if (sings(track)) {
      // phrases that start together share a segment: a track has one segment a start
      const byStart = new Map<
        number,
        { bar: number; firstNote: number; placed: SegmentSpec['events'] }
      >()
      for (const { start, first, bar, notes } of singing().sungPhrases(
        doc,
        arrangement,
        track,
        events,
      )) {
        const at = Math.round(start * sr)
        const event = {
          offset: 0,
          hold: notes.at(-1)!.end,
          pitches: [notes[0]!.midi],
          vel: 1,
          phrase: notes,
        }
        const together = byStart.get(at)
        if (together) together.placed.push(event)
        else byStart.set(at, { bar, firstNote: Math.round(first * sr), placed: [event] })
      }
      for (const [start, { bar, firstNote, placed }] of byStart) add(placed, start, bar, firstNote)
      continue
    }
    const byBar = new Map<number, number[]>()
    events.forEach((event, i) => {
      const list = byBar.get(event.bar)
      if (list) list.push(i)
      else byBar.set(event.bar, [i])
    })
    for (const [bar, list] of byBar) {
      const barStart = arrangement.bars[bar]!.start
      const placed = list.map((i): SegmentSpec['events'][number] => {
        const e = events[i]!
        const previous = legato ? events[i - 1] : undefined
        // legato instruments glide from the previous note when it reaches this one (in beats,
        // so tempo changes do not matter)
        const connected =
          e.from === undefined &&
          previous &&
          e.pitches.length === 1 &&
          previous.pitches.length === 1 &&
          previous.start < e.start &&
          previous.start + previous.dur >= e.start - 1e-9
        const pizz: true | undefined = e.pizz && pizzicato ? true : undefined
        return {
          ...(connected ? { previousMidi: previous.pitches[0]! } : {}),
          ...(e.from !== undefined && e.pitches.length === 1 && !pizz
            ? { previousMidi: e.from }
            : {}),
          ...(pizz ? { pizz } : {}),
          ...(e.recover !== undefined && e.recover !== 1 ? { recover: e.recover } : {}),
          offset: Math.round(secondsFor(arrangement, barStart, e.start - barStart) * sr),
          hold: secondsFor(arrangement, e.start, e.dur),
          pitches: e.pitches,
          vel: e.vel,
        }
      })
      add(placed, Math.round(secondsAt(arrangement, barStart) * sr), bar)
    }
  }
  return specs
}

/** The segments by start, track order within one start: the order a mix adds them in. */
export const byStart = (specs: SegmentSpec[]): SegmentSpec[] =>
  specs
    .map((spec, i) => ({ spec, i }))
    .sort((a, b) => a.spec.start - b.spec.start || a.i - b.i)
    .map(({ spec }) => spec)

/** seconds: the time constant of an accent's fall to the level after it */
const RECOVER_SECONDS = 0.12

/** Rendered voices by content, so a repeated note or drum hit renders once. */
const voices = new Map<string, Float32Array>()
let voiceSamples = 0
const VOICE_BUDGET = 12_000_000

/**
 * One event's samples. Its randomness is seeded from its own content (and a drum hit's
 * place in the bar, for variety between the hits of a bar), never from render order.
 */
function voiceFor(
  spec: SegmentSpec,
  event: SegmentSpec['events'][number],
  seed: number,
  sr: number,
): Float32Array {
  const preset = spec.track.instrument.preset
  // the seed comes from the preset's name, so a kept voice sounds exactly as its preset
  const content = `${preset}:${event.pitches.join(',')}:${event.hold}:${event.vel}${spec.drum ? `:${event.offset}` : ''}`
  const voiceKey = spec.voiceKey === preset ? '' : `|voice:${spec.voiceKey}`
  const key = `${content}|${JSON.stringify(spec.params)}|${seed}|${sr}${event.previousMidi === undefined ? '' : `|from:${event.previousMidi}`}${event.pizz ? '|pizz' : ''}${event.recover === undefined ? '' : `|recover:${event.recover}`}${event.phrase ? `|sings:${JSON.stringify(event.phrase)}` : ''}${voiceKey}`
  const cached = voices.get(key)
  if (cached) return cached
  const rendered = Float32Array.from(
    renderVoiceData(
      spec.voice,
      spec.params,
      event.pitches,
      event.hold,
      event.vel,
      sr,
      mulberry32(hash32(content, seed)),
      {
        previousMidi: event.previousMidi,
        ...(event.pizz ? { pizz: true } : {}),
        ...(event.phrase ? { phrase: event.phrase } : {}),
      },
    ),
  )
  if (event.recover !== undefined) {
    // an accent dynamic: from its peak back to the level after it
    const k = Math.exp(-1 / (RECOVER_SECONDS * sr))
    let fall = 1
    for (let i = 0; i < rendered.length; i++) {
      rendered[i] = rendered[i]! * (event.recover + (1 - event.recover) * fall)
      fall *= k
    }
  }
  if (voiceSamples + rendered.length > VOICE_BUDGET) {
    voices.clear()
    voiceSamples = 0
  }
  voices.set(key, rendered)
  voiceSamples += rendered.length
  return rendered
}

/** The segment's mono samples. */
export function renderSegment(spec: SegmentSpec, seed: number, sr: number): Float32Array {
  const out = new Float32Array(spec.length)
  for (const event of spec.events) {
    const voice = voiceFor(spec, event, seed, sr)
    const n = Math.min(voice.length, out.length - event.offset)
    for (let i = 0; i < n; i++) out[event.offset + i] = out[event.offset + i]! + voice[i]!
  }
  if (spec.volume) applyCurve(out, spec.volume, 0, volumeCurveGain)
  if (spec.pan) {
    const { side, points } = spec.pan
    applyCurve(out, points, 0, (pan) => panGains(pan)[side])
  }
  return spec.cut ? fadeOut(out, spec.cut) : out
}

export interface TrackGains {
  dryL: number
  dryR: number
  sendL: number
  sendR: number
}

/**
 * The track's dry and send gains in a section, zero when it is muted (song-wide or in the
 * section) or another track is soloed; the section's level adds to the track's. One side of a
 * track whose pan moves has the pan in its samples.
 */
export function trackGains(
  doc: MusicDoc,
  { track, section, pan }: Pick<SegmentSpec, 'track' | 'section' | 'pan'>,
): TrackGains {
  const soloed = doc.tracks.some((t) => t.mix.solo)
  const own = doc.sections.find((s) => s.id === section)?.mix?.[track.id]
  const audible = !track.mix.mute && !own?.mute && (!soloed || track.mix.solo)
  const gain = audible ? dbToGain(track.mix.gainDb + (own?.gainDb ?? 0)) : 0
  const [l, r] = pan ? [1 - pan.side, pan.side] : panGains(track.mix.pan)
  return {
    dryL: gain * l,
    dryR: gain * r,
    sendL: gain * l * track.mix.reverbSend,
    sendR: gain * r * track.mix.reverbSend,
  }
}

/**
 * Adds a track's segments to one channel with the power of both sides (a pan keeps it). The two
 * sides of a segment whose pan moves come one after the other, each with the pan in its samples.
 */
export function aloneMix(out: Float32Array) {
  let first: Float32Array | undefined
  return (samples: Float32Array, start: number, gains: TrackGains, side?: 0 | 1): void => {
    if (side === 0) {
      first = samples
      return
    }
    const gain = Math.hypot(gains.dryL, gains.dryR)
    const end = Math.min(samples.length, out.length - start)
    // a segment may start before the window `out` holds
    for (let i = Math.max(0, -start); i < end; i++) {
      const x = samples[i]!
      const l = side ? first![i]! : 0
      out[start + i]! += (side ? Math.sign(l || x) * Math.hypot(l, x) : x) * gain
    }
  }
}

/** Samples a render lasts: the last segment's end plus the reverb's pre-delay and decay. */
export function renderLength(specs: SegmentSpec[], tail: number): number {
  return specs.reduce((end, s) => Math.max(end, s.start + s.length), 0) + tail
}

/**
 * The sample a render ends at: the last sound, or with `to` (seconds, Infinity for all) also the
 * bars of rest after it.
 */
export function renderEnd(
  arrangement: Arrangement,
  sound: number,
  sampleRate: number,
  to: number | undefined,
): number {
  if (to === undefined) return sound
  const end = Math.round(secondsAt(arrangement, arrangement.totalBeats) * sampleRate)
  return Math.min(Math.max(sound, end), Math.round(to * sampleRate))
}

export interface RenderOptions {
  /** seconds; default 0 */
  from?: number
  /** seconds; default the end of the last sound */
  to?: number
  sampleRate?: number
  /**
   * mix the metronome's clicks in after the master, and from the piece's start put the
   * count-in before it (docs/spec/music.md, Metronome and count-in); off by default
   */
  metronome?: MetronomeOptions
  /**
   * In a render from the piece's start, hears each track that sounds alone, as one channel with
   * the power of both sides, then (null) the mix of the tracks, all before the reverb and the
   * master. The channels hold it only during the call: one track is kept at a time.
   */
  hear?: (track: string | null, channels: Float32Array[]) => void
}
export interface StereoBuffer {
  left: Float32Array
  right: Float32Array
  sampleRate: number
}

/** A score, or part of it, as stereo samples after the master. */
export function renderScore(score: MusicDoc, options: RenderOptions = {}): StereoBuffer {
  const doc = playedScore(score) // values out of range play clamped (format-ops.md, File format)
  const sr = options.sampleRate ?? SAMPLE_RATE
  const arrangement = arrange(doc)
  const specs = segmentSpecs(doc, arrangement, sr)
  const plan = reverbPlan(doc.master.reverb, sr)
  const from = Math.max(0, Math.round((options.from ?? 0) * sr))
  const s1 = renderEnd(arrangement, renderLength(specs, plan.tail), sr, options.to)
  // the compressor's detector runs from the piece's start, so a part needs the mix before it
  const s0 = compressorFor(doc.master, sr) ? 0 : Math.min(from, s1)
  const n = Math.max(0, s1 - s0)
  const left = new Float32Array(n)
  const right = new Float32Array(n)
  // the reverb runs from the start, so the send bus covers everything before s1
  const sendL = new Float64Array(s1)
  const sendR = new Float64Array(s1)
  const alone = new Float32Array(options.hear ? n : 0)
  const add = aloneMix(alone)
  let playing: string | undefined
  for (const spec of specs) {
    if (spec.start >= s1) continue
    const gains = trackGains(doc, spec)
    if (!gains.dryL && !gains.dryR) continue
    const reaches = spec.start + spec.length > s0
    const sends = gains.sendL !== 0 || gains.sendR !== 0
    if (!reaches && !sends) continue
    const samples = renderSegment(spec, doc.seed, sr)
    if (options.hear) {
      // the segments come track by track
      if (playing !== undefined && playing !== spec.track.id) {
        options.hear(playing, [alone])
        alone.fill(0)
      }
      playing = spec.track.id
      add(samples, spec.start, gains, spec.pan?.side)
    }
    for (let i = 0; i < samples.length; i++) {
      const at = spec.start + i
      if (at >= s1) break
      const x = samples[i]!
      if (at >= s0) {
        left[at - s0] = left[at - s0]! + x * gains.dryL
        right[at - s0] = right[at - s0]! + x * gains.dryR
      }
      sendL[at] = sendL[at]! + x * gains.sendL
      sendR[at] = sendR[at]! + x * gains.sendR
    }
  }
  if (playing !== undefined) options.hear?.(playing, [alone])
  options.hear?.(null, [left, right])
  if (doc.master.reverb.wet > 0)
    new CutReverb(plan, tailCuts(doc, arrangement, sr).reverb, 0, sr).process(
      sendL,
      sendR,
      0,
      s0 + left.length,
      left,
      right,
      s0,
      doc.master.reverb.wet,
    )
  applyMaster(doc.master, left, right, sr)
  const skip = Math.min(from, s1) - s0
  const out =
    s0 === from
      ? { left, right, sampleRate: sr }
      : { left: left.slice(skip), right: right.slice(skip), sampleRate: sr }
  return options.metronome ? withClicks(doc, arrangement, out, from, options.metronome) : out
}

/** The score with the metronome's clicks added, and the count-in before a render from 0. */
function withClicks(
  doc: MusicDoc,
  arrangement: Arrangement,
  score: StereoBuffer,
  from: number,
  options: MetronomeOptions,
): StereoBuffer {
  const sr = score.sampleRate
  const countIn = from === 0 ? options.countIn : 0
  const clicks = renderMetronome(doc, { ...options, countIn, sampleRate: sr, arrangement })
  const lead = Math.round(clicks.countInSeconds * sr)
  const n = lead + score.left.length
  const left = new Float32Array(n)
  const right = new Float32Array(n)
  left.set(score.left, lead)
  right.set(score.right, lead)
  // the clicks' buffer starts at the count-in; a later render starts at `from`
  const shift = from - lead
  for (let i = Math.max(0, shift); i < clicks.left.length && i - shift < n; i++) {
    left[i - shift] = left[i - shift]! + clicks.left[i]!
    right[i - shift] = right[i - shift]! + clicks.right[i]!
  }
  return { left, right, sampleRate: sr }
}
