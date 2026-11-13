// SPDX-License-Identifier: Apache-2.0
/**
 * What an agent reads of an audio document (docs/spec/audio.md, AI): `describeAudio` for
 * `audio_read` (tracks, clips, selection, loudness and peak, the quiet stretches, the
 * sections; never the samples) and `checkAudio` for `audio_check`. Shared by the editor's agent and the CLI.
 */
import { loudness, peakOf, quietStretches } from './effects'
import { mix } from './mix'
import type { AudioDoc, Channels } from './model'
import type { AudioSelection } from './ops'

/** the stretches `removeSilence` finds with its defaults */
export const QUIET_DB = -50
export const QUIET_SECONDS = 0.5
/** at most this many clips and quiet stretches per track are listed */
const LIST = 40
/** sections: window length, most windows, most sections, shortest section, seconds */
const WINDOW = 0.1
const WINDOWS = 1200
const SECTIONS = 16
const SHORTEST = 0.5
/** a window joins the running stretch within this many dB */
const JOIN_DB = 6
/** a window is clicky when its peak is this far above its RMS, and above CLICK_FLOOR */
const CLICK_CREST = 18
const CLICK_FLOOR = 10 ** (-40 / 20)

const round = (x: number, digits = 3) => {
  const k = 10 ** digits
  return Math.round(x * k) / k
}
const dbOf = (x: number) => (x > 0 ? round(20 * Math.log10(x), 1) : null)
const lufsOf = (channels: Channels, rate: number) => {
  const value = loudness(channels, rate)
  return Number.isFinite(value) ? round(value, 1) : null
}

export interface AudioTrackInfo {
  id: string
  name: string
  seconds: number
  volume: number
  mute: boolean
  solo: boolean
  ducking?: { amount: number; attack: number; release: number }
  /** where each clip plays, seconds */
  clips: { from: number; to: number }[]
  /** integrated LUFS, null when silent or too short */
  loudness: number | null
  /** dBFS, null when silent */
  peakDb: number | null
  /** stretches below -50 dBFS of 0.5 s or more, seconds */
  quiet: { from: number; to: number }[]
  /** consecutive stretches of similar level covering the track (docs/spec/audio.md, Sections) */
  sections: AudioSection[]
  /** set when a list was cut short */
  more?: { clips?: number; quiet?: number }
}

export interface AudioSection {
  from: number
  to: number
  /** RMS over all channels, dBFS; null when digital silence */
  rmsDb: number | null
  peakDb: number | null
  /** most of it is sharp spikes far above its level: clicks, pops */
  clicks?: true
}

interface Stretch {
  from: number
  to: number
  /** sum of squares over all channels */
  energy: number
  peak: number
  /** frames in clicky windows */
  clicky: number
}

const levelOf = (s: Stretch, channels: number) =>
  10 * Math.log10(Math.max(1e-10, s.energy / ((s.to - s.from) * channels)))
const isClicky = (s: Stretch) => 2 * s.clicky >= s.to - s.from

/**
 * Consecutive stretches of similar level: windows of 0.1 s (longer for long files) join
 * while within JOIN_DB of the running stretch and of the same clickiness; then the closest
 * neighbours merge while one is shorter than SHORTEST or there are more than SECTIONS.
 */
function sections(channels: Channels, rate: number): AudioSection[] {
  const length = channels[0]?.length ?? 0
  const count = channels.length
  if (!length) return []
  const window = Math.max(Math.round(WINDOW * rate), Math.ceil(length / WINDOWS))
  const list: Stretch[] = []
  for (let from = 0; from < length; from += window) {
    const to = Math.min(length, from + window)
    let energy = 0,
      peak = 0
    for (const c of channels)
      for (let i = from; i < to; i++) {
        const v = c[i]!
        energy += v * v
        peak = Math.max(peak, Math.abs(v))
      }
    const rms = Math.sqrt(energy / ((to - from) * count))
    const clicky = peak >= CLICK_FLOOR && peak >= rms * 10 ** (CLICK_CREST / 20) ? to - from : 0
    const w: Stretch = { from, to, energy, peak, clicky }
    const last = list.at(-1)
    if (
      last &&
      isClicky(last) === !!clicky &&
      Math.abs(levelOf(last, count) - levelOf(w, count)) <= JOIN_DB
    ) {
      last.to = to
      last.energy += energy
      last.peak = Math.max(last.peak, peak)
      last.clicky += clicky
    } else list.push(w)
  }
  const shortest = SHORTEST * rate
  const cost = (a: Stretch, b: Stretch) =>
    (Math.abs(levelOf(a, count) - levelOf(b, count)) + (isClicky(a) === isClicky(b) ? 0 : 20)) *
    Math.min(a.to - a.from, b.to - b.from)
  for (;;) {
    const many = list.length > SECTIONS
    let best = -1,
      bestCost = Infinity
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i]!,
        b = list[i + 1]!
      if (!many && a.to - a.from >= shortest && b.to - b.from >= shortest) continue
      const c = cost(a, b)
      if (c < bestCost) {
        bestCost = c
        best = i
      }
    }
    if (best < 0) break
    const a = list[best]!,
      b = list[best + 1]!
    list.splice(best, 2, {
      from: a.from,
      to: b.to,
      energy: a.energy + b.energy,
      peak: Math.max(a.peak, b.peak),
      clicky: a.clicky + b.clicky,
    })
  }
  return list.map((x) => ({
    from: round(x.from / rate),
    to: round(x.to / rate),
    rmsDb: x.energy > 0 ? round(levelOf(x, count), 1) : null,
    peakDb: dbOf(x.peak),
    ...(isClicky(x) ? { clicks: true as const } : {}),
  }))
}

export interface AudioInfo {
  sampleRate: number
  channels: number
  seconds: number
  selection: { track: string; from: number; to: number } | null
  tracks: AudioTrackInfo[]
}

export function describeAudio(doc: AudioDoc, selection?: AudioSelection): AudioInfo {
  const rate = doc.sampleRate
  const s = (frames: number) => round(frames / rate)
  return {
    sampleRate: rate,
    channels: doc.channelCount,
    seconds: s(doc.length),
    selection:
      selection && doc.tracks.some((t) => t.id === selection.track)
        ? { track: selection.track, from: s(selection.start), to: s(selection.end) }
        : null,
    tracks: doc.tracks.map((track) => {
      const end = doc.trackEnd(track.id)
      const samples = doc.renderTrack(track.id, 0, end)
      const clips = track.clips.map((c) => ({ from: s(c.at), to: s(c.at + c.length) }))
      const quiet = quietStretches(samples, rate, QUIET_DB, QUIET_SECONDS).map(([a, b]) => ({
        from: s(a),
        to: s(b),
      }))
      const more = {
        ...(clips.length > LIST ? { clips: clips.length - LIST } : {}),
        ...(quiet.length > LIST ? { quiet: quiet.length - LIST } : {}),
      }
      return {
        id: track.id,
        name: track.name,
        seconds: s(end),
        volume: track.volume,
        mute: track.mute,
        solo: track.solo,
        ...(track.ducking ? { ducking: { ...track.ducking } } : {}),
        clips: clips.slice(0, LIST),
        loudness: lufsOf(samples, rate),
        peakDb: dbOf(peakOf(samples)),
        quiet: quiet.slice(0, LIST),
        sections: sections(samples, rate),
        ...(Object.keys(more).length ? { more } : {}),
      }
    }),
  }
}

export type AudioIssueCode =
  'clipping' | 'dc-offset' | 'leading-silence' | 'trailing-silence' | 'loudness' | 'silent'

export interface AudioIssue {
  code: AudioIssueCode
  level: 'error' | 'warning'
  /** the track, or none for the mix */
  track?: string
  /** where, seconds */
  at?: number
  message: string
}

/** a sample at or above this is clipped */
const CLIP = 0.999
/** a mean above this is a DC offset */
const DC = 0.01
/** how far from the target loudness passes, LU */
const TOLERANCE = 1

export interface AudioCheckOptions {
  /** the loudness the mix should have, LUFS (default -16) */
  target?: number
}

/**
 * The mix as it saves: clipped samples, loudness against the target, leading and trailing
 * silence; per track, a DC offset.
 */
export function checkAudio(doc: AudioDoc, options: AudioCheckOptions = {}): AudioIssue[] {
  const rate = doc.sampleRate
  const target = options.target ?? -16
  const issues: AudioIssue[] = []
  const out = mix(doc)
  const length = out[0]?.length ?? 0
  if (!length || peakOf(out) === 0) {
    issues.push({ code: 'silent', level: 'error', message: 'the mix is silent or empty' })
    return issues
  }
  let clipped = 0
  let first = -1
  for (let i = 0; i < length; i++)
    if (out.some((c) => Math.abs(c[i]!) >= CLIP)) {
      clipped++
      if (first < 0) first = i
    }
  if (clipped)
    issues.push({
      code: 'clipping',
      level: 'error',
      at: round(first / rate),
      message: `${clipped} sample(s) of the mix clip, the first at ${round(first / rate)} s: lower the gain or normalize to -1 dBFS`,
    })
  const lufs = loudness(out, rate)
  if (Number.isFinite(lufs) && Math.abs(lufs - target) > TOLERANCE)
    issues.push({
      code: 'loudness',
      level: 'warning',
      message: `the mix is ${round(lufs, 1)} LUFS, the target ${target} LUFS: loudnessMatch`,
    })
  const quiet = quietStretches(out, rate, QUIET_DB, QUIET_SECONDS)
  const head = quiet[0]
  if (head && head[0] === 0 && head[1] < length)
    issues.push({
      code: 'leading-silence',
      level: 'warning',
      at: 0,
      message: `${round(head[1] / rate)} s of silence at the start`,
    })
  const tail = quiet.at(-1)
  if (tail && tail[1] === length && tail[0] > 0)
    issues.push({
      code: 'trailing-silence',
      level: 'warning',
      at: round(tail[0] / rate),
      message: `${round((length - tail[0]) / rate)} s of silence at the end`,
    })
  for (const track of doc.tracks) {
    const samples = doc.renderTrack(track.id, 0, doc.trackEnd(track.id))
    const n = samples[0]?.length ?? 0
    if (!n) continue
    const offset = Math.max(...samples.map((c) => Math.abs(c.reduce((a, b) => a + b, 0) / n)))
    if (offset > DC)
      issues.push({
        code: 'dc-offset',
        level: 'warning',
        track: track.id,
        message: `track ${track.name} (${track.id}) has a DC offset of ${round(offset, 4)}: eq with low -12 lowers it`,
      })
  }
  return issues
}
