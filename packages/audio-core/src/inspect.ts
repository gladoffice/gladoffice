// SPDX-License-Identifier: Apache-2.0
/**
 * What an agent reads of an audio document (docs/spec/audio.md, AI): `describeAudio` for
 * `audio_read` (tracks, clips, selection, loudness and peak, the quiet stretches, the
 * sections; never the samples) and `checkAudio` for `audio_check`. Shared by the editor's agent and the CLI.
 */
import type { CurvePoint } from '@gladoffice/gladformat/curve'
import { dbOf, round } from './db'
import { loudness, peakOf, quietStretches } from './effects'
import { mix } from './mix'
import type { AudioDoc, Channels } from './model'
import type { AudioSelection } from './ops'
import type { ProjectMeta } from './project-meta'
import { isGladsound, isScore } from './score-bytes'
import { sourceMediaOf } from './source-media'

export { dbOf }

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
/** a window is clicky when its kurtosis is at least this, and its peak above CLICK_FLOOR */
const CLICK_KURTOSIS = 10
const CLICK_FLOOR = 10 ** (-40 / 20)
/** the level that ends a stretch is smoothed over SMOOTH windows each side */
const SMOOTH = 2
/** a level boundary snaps within, and compares, this many windows each side */
const SNAP = 4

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
  /** its volume (dB added) and pan over time, points in seconds */
  curves?: Partial<Record<'volume' | 'pan', { at: number; value: number }[]>>
  /** where each clip plays, seconds */
  /**
   * `score`: the name of the `.gladmusic` it plays (docs/spec/audio.md, Score tracks);
   * `gladsound`: the sound document it plays (docs/spec/sound-effects.md)
   */
  clips: { from: number; to: number; score?: string; gladsound?: unknown }[]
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
  /** window indexes, [from, to) */
  from: number
  to: number
  /** sum of squares over all channels */
  energy: number
  /** sample frames */
  frames: number
  peak: number
  /** frames in clicky windows */
  clicky: number
}

const dbPower = (energy: number, frames: number) =>
  10 * Math.log10(Math.max(1e-10, energy / frames))
const levelOf = (s: Stretch, channels: number) => dbPower(s.energy, s.frames * channels)
const isClicky = (s: Stretch) => 2 * s.clicky >= s.frames

/**
 * Consecutive stretches of similar level (docs/spec/audio.md, Sections): windows of 0.1 s
 * (longer for long files) join while their smoothed level stays within JOIN_DB of the
 * running stretch and their clickiness is the same; level boundaries snap to the sharpest
 * step nearby; then the closest neighbours merge while one is shorter than SHORTEST or
 * there are more than SECTIONS.
 */
function sections(channels: Channels, rate: number): AudioSection[] {
  const length = channels[0]?.length ?? 0
  const count = channels.length
  if (!length) return []
  const window = Math.max(Math.round(WINDOW * rate), Math.ceil(length / WINDOWS))
  const n = Math.ceil(length / window)
  const energy = new Float64Array(n)
  const peak = new Float64Array(n)
  const clicky: boolean[] = []
  const framesOf = (i: number) => Math.min(length, (i + 1) * window) - i * window
  for (let w = 0; w < n; w++) {
    let e = 0,
      q = 0,
      p = 0
    for (const c of channels)
      for (let i = w * window, end = Math.min(length, i + window); i < end; i++) {
        const v = c[i]! * c[i]!
        e += v
        q += v * v
        p = Math.max(p, v)
      }
    const samples = framesOf(w) * count
    energy[w] = e
    peak[w] = Math.sqrt(p)
    clicky.push(e > 0 && peak[w]! >= CLICK_FLOOR && (q * samples) / (e * e) >= CLICK_KURTOSIS)
  }
  // the sum of energy and frames over windows [a, b), clipped to the track
  const sum = (a: number, b: number) => {
    let e = 0,
      f = 0
    for (let i = Math.max(0, a); i < Math.min(n, b); i++) {
      e += energy[i]!
      f += framesOf(i)
    }
    return dbPower(e, f * count)
  }
  // cut before each window that starts a stretch; `level` marks a cut by level alone
  const cuts: { at: number; level: boolean }[] = []
  let runEnergy = 0,
    runCount = 0
  const smooth = (i: number) => {
    let e = 0,
      f = 0
    for (let j = Math.max(0, i - SMOOTH); j <= Math.min(n - 1, i + SMOOTH); j++) {
      e += energy[j]!
      f += framesOf(j)
    }
    return e / (f * count)
  }
  for (let i = 0; i < n; i++) {
    const s = smooth(i)
    const level = runCount > 0 && Math.abs(dbPower(s, 1) - dbPower(runEnergy, runCount)) > JOIN_DB
    if (i > 0 && (clicky[i] !== clicky[i - 1] || level)) {
      cuts.push({ at: i, level: clicky[i] === clicky[i - 1] })
      runEnergy = 0
      runCount = 0
    }
    runEnergy += s
    runCount++
  }
  // a level cut moves to the sharpest step within SNAP windows, between its neighbours
  for (let k = 0; k < cuts.length; k++) {
    const cut = cuts[k]!
    if (!cut.level) continue
    const lo = Math.max((cuts[k - 1]?.at ?? 0) + 1, cut.at - SNAP)
    const hi = Math.min((cuts[k + 1]?.at ?? n) - 1, cut.at + SNAP)
    let best = cut.at,
      step = -1
    for (let i = lo; i <= hi; i++) {
      const d = Math.abs(sum(i - SNAP, i) - sum(i, i + SNAP))
      if (d > step) {
        step = d
        best = i
      }
    }
    cut.at = best
  }
  const list: Stretch[] = []
  const bounds = [0, ...cuts.map((c) => c.at), n]
  for (let k = 0; k + 1 < bounds.length; k++) {
    const s: Stretch = {
      from: bounds[k]!,
      to: bounds[k + 1]!,
      energy: 0,
      frames: 0,
      peak: 0,
      clicky: 0,
    }
    if (s.to <= s.from) continue
    for (let i = s.from; i < s.to; i++) {
      s.energy += energy[i]!
      s.frames += framesOf(i)
      s.peak = Math.max(s.peak, peak[i]!)
      if (clicky[i]) s.clicky += framesOf(i)
    }
    list.push(s)
  }
  const shortest = SHORTEST * rate
  const cost = (a: Stretch, b: Stretch) =>
    (Math.abs(levelOf(a, count) - levelOf(b, count)) + (isClicky(a) === isClicky(b) ? 0 : 20)) *
    Math.min(a.frames, b.frames)
  for (;;) {
    const many = list.length > SECTIONS
    let best = -1,
      bestCost = Infinity
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i]!,
        b = list[i + 1]!
      if (!many && (isClicky(a) !== isClicky(b) || (a.frames >= shortest && b.frames >= shortest)))
        continue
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
      frames: a.frames + b.frames,
      peak: Math.max(a.peak, b.peak),
      clicky: a.clicky + b.clicky,
    })
  }
  return list.map((x) => ({
    from: round((x.from * window) / rate),
    to: round(Math.min(length, x.to * window) / rate),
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
  /** the labels (docs/spec/audio.md, Labels): a point has from === to; absent when none */
  labels?: { id: string; from: number; to: number; text: string }[]
  /** the project's tags (setDocumentInfo; docs/format/gladaudio.md, The project's tags); absent when none */
  meta?: ProjectMeta
  /** why setDocumentInfo is refused for this sound file (its tags unreadable, or no WAV or FLAC); absent when it is not */
  infoLocked?: string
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
      const clips = track.clips.map((c) => ({
        from: s(c.at),
        to: s(c.at + c.length),
        ...(isScore(c.source) ? { score: sourceMediaOf(c.source)?.name ?? 'score' } : {}),
        ...(isGladsound(c.source)
          ? { gladsound: JSON.parse(new TextDecoder().decode(sourceMediaOf(c.source)!.bytes)) }
          : {}),
      }))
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
        ...(track.curves
          ? {
              curves: Object.fromEntries(
                Object.entries(track.curves).map(([name, points]) => [
                  name,
                  points.map((p: CurvePoint) => ({ at: p.at / rate, value: p.value })),
                ]),
              ),
            }
          : {}),
        clips: clips.slice(0, LIST),
        loudness: lufsOf(samples, rate),
        peakDb: dbOf(peakOf(samples)),
        quiet: quiet.slice(0, LIST),
        sections: sections(samples, rate),
        ...(Object.keys(more).length ? { more } : {}),
      }
    }),
    ...(doc.labels.length
      ? { labels: doc.labels.map((l) => ({ id: l.id, from: s(l.at), to: s(l.end), text: l.text })) }
      : {}),
    ...(Object.keys(doc.meta).length ? { meta: doc.meta } : {}),
    ...(doc.infoLocked ? { infoLocked: doc.infoLocked } : {}),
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
export const DEFAULT_LOUDNESS_TARGET = -16

export function checkAudio(doc: AudioDoc, options: AudioCheckOptions = {}): AudioIssue[] {
  const rate = doc.sampleRate
  const target = options.target ?? DEFAULT_LOUDNESS_TARGET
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
