// SPDX-License-Identifier: Apache-2.0
/**
 * The mix (docs/spec/audio.md, Document; docs/format/gladaudio.md, What a project sounds
 * like): the sum of the tracks with each one's volume, pan, mute and solo; a track with
 * ducking lowers the others while it sounds. The editor, the CLI and MCP all render with it.
 */
import { atOnce } from '@gladoffice/platform/slices'
import {
  addClips,
  assertMixable,
  renderClips,
  type AudioDoc,
  type Channels,
  type Track,
} from './model'

/** a ducking track "sounds" above this level (about -40 dBFS) */
const THRESHOLD = 0.01
/** the level detector's window, seconds */
const WINDOW = 0.01

/** frames mixed between two yields: a few milliseconds of work a track */
const STEP = 0x10000

/**
 * lowers `gain` by what a ducking track, sounding as `samples`, puts on the others; takes
 * the level it left off at and returns the new one
 */
function duck(
  gain: Float32Array,
  samples: Channels,
  { amount, attack, release }: NonNullable<Track['ducking']>,
  rate: number,
  window: number,
  level: number,
): number {
  const floor = 10 ** (-Math.abs(amount) / 20)
  const down = 1 - Math.exp(-1 / Math.max(1, attack * rate))
  const up = 1 - Math.exp(-1 / Math.max(1, release * rate))
  for (let start = 0; start < gain.length; start += window) {
    const stop = Math.min(gain.length, start + window)
    let sum = 0
    for (const channel of samples)
      for (let i = start; i < stop; i++) sum += channel[i]! * channel[i]!
    const sounding = Math.sqrt(sum / ((stop - start) * samples.length)) > THRESHOLD
    const target = sounding ? floor : 1
    const k = sounding ? down : up
    for (let i = start; i < stop; i++) {
      level += (target - level) * k
      gain[i] = Math.min(gain[i]!, level)
    }
  }
  return level
}

/** the document's mix over [from, to) */
export function mix(doc: AudioDoc, from = 0, to = doc.length): Channels {
  return atOnce(mixSteps(doc, from, to))
}

/**
 * `mix`, a step at a time: half an hour of sound is seconds of work on a page. It mixes the
 * tracks as they are at the call; an edit made between two steps is not in it.
 */
export function mixSteps(doc: AudioDoc, from = 0, to = doc.length): Generator<void, Channels> {
  const { channelCount, sampleRate, tracks } = doc
  const length = Math.max(0, to - from)
  assertMixable(length, channelCount)
  const solo = tracks.some((t) => t.solo)
  const heard = tracks.filter((t) => !t.mute && (!solo || t.solo))
  // the level of each ducking track goes on from step to step, in whole windows
  const levels = new Map(heard.filter((t) => t.ducking?.amount).map((t) => [t, 1]))
  const window = Math.max(1, Math.round(WINDOW * sampleRate))
  const step = window * Math.ceil(STEP / window)
  return (function* () {
    const out = Array.from({ length: channelCount }, () => new Float32Array(length))
    for (let start = 0; start < length; start += step) {
      const part = out.map((c) => c.subarray(start, start + step))
      const frames = part[0]!.length
      const [a, b] = [from + start, from + start + frames]
      // only a ducking track is rendered on its own (its level drives the others); every
      // other track adds its clips straight into the mix
      const rendered = new Map<Track, Channels>()
      const gains = levels.size ? new Float32Array(frames).fill(1) : undefined
      for (const [track, level] of levels) {
        const samples = renderClips(track.clips, channelCount, a, b)
        rendered.set(track, samples)
        levels.set(track, duck(gains!, samples, track.ducking!, sampleRate, window, level))
      }
      for (const track of heard) {
        const gain = (c: number) => track.volume * panGain(track.pan, c, channelCount)
        const samples = rendered.get(track)
        if (samples) {
          for (let c = 0; c < channelCount; c++) {
            const target = part[c]!
            const source = samples[c]!
            const g = gain(c)
            for (let i = 0; i < frames; i++) target[i]! += source[i]! * g
          }
          continue
        }
        // each clip with its gain and fades, the track's volume and pan, and the ducking
        addClips(part, track.clips, a, b, gain, track.ducking ? undefined : gains)
      }
      yield
    }
    return out
  })()
}

/**
 * A track's pan on channel `c` (docs/format/gladaudio.md, Tracks): the far side of the first
 * two goes down linearly, the near side stays, as the Balance effect; 0, a mono mix and the
 * channels past the second are unchanged.
 */
function panGain(pan: number | undefined, c: number, count: number): number {
  if (!pan || count < 2 || c > 1) return 1
  return c === 0 ? (pan > 0 ? 1 - pan : 1) : pan < 0 ? 1 + pan : 1
}
