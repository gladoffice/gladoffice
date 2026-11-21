// SPDX-License-Identifier: Apache-2.0
// Sound in the timeline's preview (docs/spec/video.md, 3, Playhead and preview): the
// document's audio clips scheduled with Web Audio from the playhead, each a buffer source
// with a gain for its volume and fades. No mixing here: the export mixes
// (export/video/audio-mix.ts). Sources are decoded once and kept: the waveforms read them too.
import { isSfxId } from '@gladoffice/music-core/sfx-ids'
import type { AudioClip } from '../types'
import { dataUrlBytes } from '../sound/sounds'
import { duckEnvelope, duckGain } from './duck'
import { validRate } from './model'

/** a clip's source decoded: its channels and their rate */
export interface ClipSamples {
  channels: Float32Array[]
  rate: number
}

/** the rate built-in sounds are rendered at */
const SFX_RATE = 48_000

const decoded = new Map<string, Promise<ClipSamples | null>>()

/** a clip's source (a built-in sound's id or a data URL), decoded once; null when it cannot be */
export function clipSamples(src: string): Promise<ClipSamples | null> {
  let found = decoded.get(src)
  if (!found) {
    found = (async (): Promise<ClipSamples | null> => {
      try {
        if (isSfxId(src)) {
          const { renderSfx } = await import('@gladoffice/music-core/sfx')
          return { channels: [renderSfx(src, SFX_RATE)], rate: SFX_RATE }
        }
        const Offline = globalThis.OfflineAudioContext
        if (!Offline) return null
        const bytes = dataUrlBytes(src)
        const buffer = await new Offline(1, 1, SFX_RATE).decodeAudioData(
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        )
        const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
          buffer.getChannelData(i),
        )
        return { channels, rate: buffer.sampleRate }
      } catch {
        return null
      }
    })()
    decoded.set(src, found)
  }
  return found
}

/** a clip's playback rate (docs/spec/video.md, 4, Per-clip rate): 1 when absent or out of range */
const clipRate = (clip: AudioClip): number => (validRate(clip.rate) ? clip.rate : 1)

/** one stretch of a clip's source to play, ms (`offset` the source's, the rest the video's) */
interface ClipPart {
  clip: AudioClip
  /** from the playhead until it starts */
  when: number
  /** into the source */
  offset: number
  /** how long it plays */
  duration: number
}

/**
 * What plays from `from` (ms on the video's clock) on: each clip's stretches still to come,
 * a looped clip's source repeated to fill it (`length`: the source's ms, by `src`). A clip
 * already playing starts part way in.
 */
export function clipParts(
  clips: readonly AudioClip[],
  from: number,
  length: (src: string) => number | undefined,
): ClipPart[] {
  const out: ClipPart[] = []
  for (const clip of clips) {
    const end = clip.start + clip.duration
    if (end <= from) continue
    const offset = clip.offset ?? 0
    const source = length(clip.src)
    // a clip at a rate: the source's ms go by `rate` times as fast as the video's
    const rate = clipRate(clip)
    // a looped clip repeats what follows its offset; else it plays once
    const period =
      clip.loop && source && source - offset > 0 ? (source - offset) / rate : Infinity
    let at = clip.start
    while (at < end) {
      const stop = Math.min(end, at + period)
      if (stop > from) {
        const skip = Math.max(0, from - at)
        out.push({
          clip,
          when: at + skip - from,
          offset: offset + skip * rate,
          duration: stop - at - skip,
        })
      }
      if (period === Infinity) break
      at = stop
    }
  }
  return out
}

/** a clip's gain at `t` ms into it (its volume, faded in and out linearly) */
export function clipGain(clip: AudioClip, t: number): number {
  const v = clip.volume ?? 1
  const fadeIn = clip.fadeIn ?? 0
  const fadeOut = clip.fadeOut ?? 0
  let g = v
  if (fadeIn > 0 && t < fadeIn) g = Math.min(g, (v * Math.max(0, t)) / fadeIn)
  const left = clip.duration - t
  if (fadeOut > 0 && left < fadeOut) g = Math.min(g, (v * Math.max(0, left)) / fadeOut)
  return g
}

/**
 * The preview's audio: `start(clips, playhead)` schedules what plays from the playhead (ms,
 * moved on by the time decoding takes), `join(clips, playhead)` schedules only the clips
 * this play has not (one that joined the document while it plays: a template's music
 * arriving), `stop()` silences it. One AudioContext, made on the first Play (a user gesture).
 */
export function previewAudio() {
  let ctx: AudioContext | null = null
  let playing: { source: AudioBufferSourceNode; gains: GainNode[] }[] = []
  let run = 0
  /** the clips this play has scheduled, by id */
  let scheduled = new Set<string>()
  const buffers = new WeakMap<ClipSamples, AudioBuffer>()
  const bufferOf = (c: AudioContext, s: ClipSamples): AudioBuffer => {
    let b = buffers.get(s)
    if (!b) {
      b = c.createBuffer(s.channels.length, s.channels[0]!.length, s.rate)
      s.channels.forEach((ch, i) => b!.copyToChannel(ch as Float32Array<ArrayBuffer>, i))
      buffers.set(s, b)
    }
    return b
  }
  const stop = () => {
    run++
    for (const { source, gains } of playing) {
      try {
        source.stop()
        source.disconnect()
        for (const gain of gains) gain.disconnect()
      } catch {
        // already stopped
      }
    }
    playing = []
    scheduled = new Set()
  }
  /** what plays of `clips` (those this play has not scheduled) from `playhead` */
  async function join(all: readonly AudioClip[], playhead: number) {
    const mine = run
    const clips = all.filter((c) => !scheduled.has(c.id))
    if (!clips.length) return
    for (const clip of clips) scheduled.add(clip.id)
    const asked = performance.now()
    try {
      ctx ??= new AudioContext()
    } catch {
      return
    }
    const c = ctx
    if (c.state === 'suspended') void c.resume().catch(() => undefined)
    const sources = new Map<string, ClipSamples | null>()
    for (const clip of clips) sources.set(clip.src, await clipSamples(clip.src))
    // stopped or started again while decoding
    if (mine !== run) return
    // the playhead went on while the sources were decoded
    const from = playhead + (performance.now() - asked)
    const length = (src: string) => {
      const s = sources.get(src)
      return s ? (s.channels[0]!.length / s.rate) * 1000 : undefined
    }
    const now = c.currentTime
    // a music clip's duck under the voice (docs/spec/video.md, 4, Ducking)
    const ducks = new Map(clips.map((clip) => [clip, duckEnvelope(clip, all)]))
    for (const part of clipParts(clips, from, length)) {
      const samples = sources.get(part.clip.src)
      if (!samples) continue
      const source = c.createBufferSource()
      source.buffer = bufferOf(c, samples)
      const gain = c.createGain()
      const at = now + part.when / 1000
      // the clip's gain over this stretch: its value now, then linear to each fade's edge
      const into = part.when + from - part.clip.start
      gain.gain.setValueAtTime(clipGain(part.clip, into), at)
      const fadeIn = part.clip.fadeIn ?? 0
      const fadeOut = part.clip.fadeOut ?? 0
      const end = into + part.duration
      if (fadeIn > into && fadeIn < end)
        gain.gain.linearRampToValueAtTime(part.clip.volume ?? 1, at + (fadeIn - into) / 1000)
      const outFrom = part.clip.duration - fadeOut
      if (fadeOut > 0 && end > outFrom) {
        if (outFrom > into)
          gain.gain.setValueAtTime(clipGain(part.clip, outFrom), at + (outFrom - into) / 1000)
        gain.gain.linearRampToValueAtTime(clipGain(part.clip, end), at + part.duration / 1000)
      }
      const rate = clipRate(part.clip)
      if (rate !== 1) source.playbackRate.value = rate
      const gains = [gain]
      let out: AudioNode = source.connect(gain)
      const duck = ducks.get(part.clip) ?? []
      if (duck.length) {
        const dip = c.createGain()
        const first = from + part.when
        dip.gain.setValueAtTime(duckGain(duck, first), at)
        for (const [t, g] of duck)
          if (t > first && t < first + part.duration)
            dip.gain.linearRampToValueAtTime(g, now + (t - from) / 1000)
        out = out.connect(dip)
        gains.push(dip)
      }
      out.connect(c.destination)
      source.start(at, part.offset / 1000, (part.duration * rate) / 1000)
      playing.push({ source, gains })
    }
  }
  return {
    start(clips: readonly AudioClip[], playhead: number) {
      stop()
      return join(clips, playhead)
    },
    join,
    stop,
    close() {
      stop()
      void ctx?.close().catch(() => undefined)
      ctx = null
    },
  }
}
