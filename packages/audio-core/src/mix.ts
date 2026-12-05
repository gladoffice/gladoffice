// SPDX-License-Identifier: Apache-2.0
/**
 * The mix (docs/spec/audio.md, Document; docs/format/gladaudio.md, What a project sounds
 * like): the sum of the tracks with each one's volume, pan, mute and solo; a track with
 * ducking lowers the others while it sounds. The editor, the CLI and MCP all render with it.
 */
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

/** the gain the ducking tracks put on the others, per frame */
function duckGain(
  voices: { track: Track; samples: Channels }[],
  rate: number,
  length: number,
): Float32Array {
  const gain = new Float32Array(length).fill(1)
  const window = Math.max(1, Math.round(WINDOW * rate))
  for (const { track, samples } of voices) {
    const { amount, attack, release } = track.ducking!
    const floor = 10 ** (-Math.abs(amount) / 20)
    const down = 1 - Math.exp(-1 / Math.max(1, attack * rate))
    const up = 1 - Math.exp(-1 / Math.max(1, release * rate))
    let level = 1
    for (let start = 0; start < length; start += window) {
      const stop = Math.min(length, start + window)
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
  }
  return gain
}

/** the document's mix over [from, to) */
export function mix(doc: AudioDoc, from = 0, to = doc.length): Channels {
  const length = Math.max(0, to - from)
  assertMixable(length, doc.channelCount)
  const out = Array.from({ length: doc.channelCount }, () => new Float32Array(length))
  const solo = doc.tracks.some((t) => t.solo)
  const heard = doc.tracks.filter((t) => !t.mute && (!solo || t.solo))
  // only a ducking track is rendered whole (its level drives the others); every other track
  // adds its clips straight into the mix, so a long mix holds no buffer per track
  const voices = heard
    .filter((t) => t.ducking && t.ducking.amount)
    .map((track) => ({ track, samples: renderClips(track.clips, doc.channelCount, from, to) }))
  const duck = voices.length ? duckGain(voices, doc.sampleRate, length) : undefined
  const rendered = new Map(voices.map((v) => [v.track, v.samples]))
  for (const track of heard) {
    const gain = (c: number) => track.volume * panGain(track.pan, c, out.length)
    const samples = rendered.get(track)
    if (samples) {
      for (let c = 0; c < out.length; c++) {
        const target = out[c]!
        const source = samples[c]!
        const g = gain(c)
        for (let i = 0; i < length; i++) target[i]! += source[i]! * g
      }
      continue
    }
    // each clip with its gain and fades, the track's volume and pan, and the ducking
    addClips(out, track.clips, from, to, gain, duck && !track.ducking ? duck : undefined)
  }
  return out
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
