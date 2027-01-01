// SPDX-License-Identifier: Apache-2.0
// Sound in the timeline's preview (docs/spec/video.md, 3, Playhead and preview): the
// document's audio clips scheduled with Web Audio from the playhead, each a buffer source
// with a gain for its volume and fades. No mixing here: the export mixes
// (export/video/audio-mix.ts). Sources are decoded (a synthesized clip's rendered) once and
// kept: the waveforms read them too. A template's music still on its way plays from its music
// stream as it renders (video.md, 1, The music streams into the preview).
import { isSfxId } from '@gladoffice/music-core/sfx-ids'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import type { AudioClip } from '../types'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { duckEnvelope, duckGain, type sceneVoices } from './duck'
import { clipSource, validRate } from './model'
import { clipStream, keptSamples, waitsForPiece, type MusicStream } from './music-stream'

/** a clip's source decoded: its channels and their rate */
export interface ClipSamples {
  channels: Float32Array[]
  rate: number
}

/** the rate built-in and synthesized sounds are rendered at */
const SFX_RATE = 48_000

const decoded = new Map<string, Promise<ClipSamples | null>>()

/**
 * a clip's source (a built-in sound's id, a data URL or a synthesized sound), decoded or
 * rendered once for every clip that plays it (`clipSource`); null when it cannot be
 */
export function clipSamples(clip: Pick<AudioClip, 'src' | 'synth'>): Promise<ClipSamples | null> {
  const { src, synth } = clip
  // library music this session rendered: the samples its MP3 was encoded from
  const kept = synth ? null : keptSamples(src)
  if (kept) return Promise.resolve(kept)
  const key = clipSource(clip)
  let found = decoded.get(key)
  if (!found) {
    found = (async (): Promise<ClipSamples | null> => {
      try {
        if (synth) {
          const { renderSynthClip } = await import('@gladoffice/audio-core/sound-clip')
          // one render is a few ms to a few tens: the page draws between them
          await yieldToMain()
          return { channels: renderSynthClip(synth, SFX_RATE), rate: SFX_RATE }
        }
        if (isSfxId(src)) {
          const { sfxSamples } = await import('@gladoffice/music-core/sfx')
          return { channels: [await sfxSamples(src, SFX_RATE)], rate: SFX_RATE }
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
        // its recipe did not load (offline): the next play tries again
        if (isSfxId(src)) decoded.delete(key)
        return null
      }
    })()
    decoded.set(key, found)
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
 * a looped clip's source repeated to fill it (`length`: the clip's source's ms). A clip
 * already playing starts part way in.
 */
export function clipParts(
  clips: readonly AudioClip[],
  from: number,
  length: (clip: AudioClip) => number | undefined,
): ClipPart[] {
  const out: ClipPart[] = []
  for (const clip of clips) {
    const end = clip.start + clip.duration
    if (end <= from) continue
    const offset = clip.offset ?? 0
    const source = length(clip)
    // a clip at a rate: the source's ms go by `rate` times as fast as the video's
    const rate = clipRate(clip)
    // a looped clip repeats what follows its offset; else it plays once
    const period = clip.loop && source && source - offset > 0 ? (source - offset) / rate : Infinity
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
 * `voices`: what music ducks under beside the clips; the scenes' own players play it.
 */
export function previewAudio(voices: () => ReturnType<typeof sceneVoices> = () => []) {
  let ctx: AudioContext | null = null
  let playing: { source: AudioBufferSourceNode; gains: GainNode[] }[] = []
  /** stops following the music streams of this play */
  let unfollow: (() => void)[] = []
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
  /** the samples of `window` alone, as a buffer of their own */
  const windowBuffer = (c: AudioContext, s: ClipSamples, [lo, hi]: [number, number]) => {
    const b = c.createBuffer(s.channels.length, hi - lo, s.rate)
    s.channels.forEach((ch, i) =>
      b.copyToChannel(ch.subarray(lo, hi) as Float32Array<ArrayBuffer>, i),
    )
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
    for (const off of unfollow) off()
    unfollow = []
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
    // in the order they start, each scheduled as soon as its source is ready: a video of
    // hundreds of synthesized sounds starts playing at once, the later ones rendered while
    // the first play (docs/spec/video.md, 1, Synthesized sound effects)
    const order = [...clips].sort((a, b) => a.start - b.start)
    for (const clip of order) {
      // over before the playhead gets past the decoding: nothing to read
      if (clip.start + clip.duration <= playhead + (performance.now() - asked)) continue
      if (waitsForPiece(clip)) {
        follow(c, clip, clipStream(clip), all, mine, () => playhead + (performance.now() - asked))
        continue
      }
      const key = clipSource(clip)
      if (!sources.get(key)) sources.set(key, await clipSamples(clip))
      // stopped or started again while decoding
      if (mine !== run) return
      // the playhead went on while the sources were decoded
      const from = playhead + (performance.now() - asked)
      const samples = sources.get(key)
      if (samples) schedule(c, clip, from, samples, all)
    }
  }
  /**
   * `clip` played from `stream` as it renders: what is rendered at once, each later chunk
   * right after it on the same clock (`from`: the playhead when the first is scheduled)
   */
  function follow(
    c: AudioContext,
    clip: AudioClip,
    stream: MusicStream,
    all: readonly AudioClip[],
    mine: number,
    from: () => number,
  ) {
    /** the source's samples scheduled so far */
    let done = 0
    /** the context's time `at` is `ms` on the video's clock */
    let clock: { at: number; ms: number } | null = null
    const step = () => {
      if (mine !== run) return
      if (stream.length && stream.ready > done) {
        const now = c.currentTime
        clock ??= { at: now, ms: from() }
        const samples = { channels: stream.channels, rate: stream.rate }
        schedule(c, clip, clock.ms + (now - clock.at) * 1000, samples, all, [done, stream.ready])
        done = stream.ready
      }
    }
    unfollow.push(stream.listen(step))
    step()
  }
  /**
   * `clip`'s stretches from `from` (ms on the video's clock, now on the context's) played from
   * `samples`; only the source's samples in `window` when given (a stream's new chunk)
   */
  function schedule(
    c: AudioContext,
    clip: AudioClip,
    from: number,
    samples: ClipSamples,
    all: readonly AudioClip[],
    window?: [number, number],
  ) {
    const now = c.currentTime
    const ms = (n: number) => (n / samples.rate) * 1000
    const length = () => ms(samples.channels[0]!.length)
    const [lo, hi] = window ? (window.map(ms) as [number, number]) : [0, Infinity]
    const rate = clipRate(clip)
    // a music clip's duck under the voice (docs/spec/video.md, 4, Ducking)
    const duck = duckEnvelope(clip, [...all, ...voices()])
    let buffer: AudioBuffer | null = null
    for (const whole of clipParts([clip], from, length)) {
      // the stretch of it that `window` holds
      const a = Math.max(whole.offset, lo)
      const b = Math.min(whole.offset + whole.duration * rate, hi)
      if (b <= a) continue
      const part: ClipPart = {
        clip,
        when: whole.when + (a - whole.offset) / rate,
        offset: a - lo,
        duration: (b - a) / rate,
      }
      buffer ??= window ? windowBuffer(c, samples, window) : bufferOf(c, samples)
      const source = c.createBufferSource()
      source.buffer = buffer
      const gain = c.createGain()
      const at = now + part.when / 1000
      // the clip's gain over this stretch: its value now, then linear to each fade's edge
      const into = part.when + from - part.clip.start
      gain.gain.setValueAtTime(clipGain(part.clip, into), at)
      const fadeIn = part.clip.fadeIn ?? 0
      const fadeOut = part.clip.fadeOut ?? 0
      const end = into + part.duration
      const { duration } = part.clip
      const bends =
        fadeIn + fadeOut > duration
          ? [(duration * fadeIn) / (fadeIn + fadeOut)] // where the two fades meet
          : [fadeIn, duration - fadeOut]
      const stops = fadeIn > into || end > duration - fadeOut ? [end] : []
      for (const to of [...bends.filter((t) => t > into && t < end), ...stops])
        gain.gain.linearRampToValueAtTime(clipGain(part.clip, to), at + (to - into) / 1000)
      if (rate !== 1) source.playbackRate.value = rate
      const gains = [gain]
      let out: AudioNode = source.connect(gain)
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
