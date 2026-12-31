// SPDX-License-Identifier: Apache-2.0
// The sources of a video export's sound (docs/spec/video.md, 4. Sound in the preview and in
// the export): each planned sound's source read once, built-in sounds rendered by
// `@gladoffice/music-core/sfx`, synthesized clips by `@gladoffice/audio-core/sound-clip` and
// the others decoded, at the mix's 48 kHz (resampled with
// `@gladoffice/audio-core`). Kept apart from the mix (`audio-mix.ts`), which the encoder
// loads, so the encoder carries neither the sound list nor the resampler.
import { remap, resample } from '@gladoffice/audio-core'
import { untilAborted } from '@gladoffice/platform/worker-task'
import { isSfxId, type SfxId } from '@gladoffice/music-core/sfx-ids'
import { RATE, sourceKey, type Source } from './audio-mix'
import type { AudioSynth } from '../../types'
import type { PlannedSound } from './audio-plan'

/** a decoded file: its channels at its own rate */
export interface Decoded {
  channels: Float32Array[]
  sampleRate: number
}

interface ReadOptions {
  /** the sources' rate (absent: `RATE`) */
  rate?: number
  /** decodes a data or blob URL's audio (rejects when it cannot) */
  decode(src: string): Promise<Decoded>
  /** a built-in sound's samples at `rate` (mono) */
  sfx(id: SfxId, rate: number): Float32Array | Promise<Float32Array>
  /** a synthesized clip's sound at `rate`, one or two channels (absent: none can be read) */
  synth?(s: AudioSynth, rate: number): Float32Array[] | Promise<Float32Array[]>
  /** whether a video clip's file carries a sound track (its container read, nothing decoded) */
  hasSound?(src: string): Promise<boolean>
  /** s a file's sound starts after its picture: `decode` leaves that time out */
  soundStart?(src: string): Promise<number>
  signal?: AbortSignal | undefined
}

/**
 * Every source the sounds play, by `src`, read once at `rate` (two channels at most); the
 * names of the sounds that could not be read. A video clip without sound is not named; one
 * whose file has a sound track that could not be decoded is (`hasSound`).
 */
export async function readSources(
  sounds: readonly PlannedSound[],
  options: ReadOptions,
): Promise<{ sources: Map<string, Source>; skipped: string[] }> {
  const to = options.rate ?? RATE
  const sources = new Map<string, Source>()
  const failed = new Set<string>()
  const skipped = new Set<string>()
  /** a quiet source that failed: whether its file has sound after all, asked once */
  const heard = new Map<string, Promise<boolean>>()
  const hasSound = (src: string) => {
    let h = heard.get(src)
    if (!h) {
      h = options.hasSound ? options.hasSound(src).catch(() => false) : Promise.resolve(false)
      heard.set(src, h)
    }
    return h
  }
  for (const s of sounds) {
    options.signal?.throwIfAborted()
    const key = sourceKey(s)
    if (!sources.has(key) && !failed.has(key)) {
      try {
        // played `rate` times as fast: read as if recorded at `rate` times its own rate
        const rate = s.rate && s.rate > 0 ? s.rate : 1
        if (s.synth) {
          if (!options.synth) throw new Error('no synthesizer')
          const channels = await options.synth(s.synth, to)
          sources.set(key, rate === 1 ? channels : resample(channels, to * rate, to))
        } else if (isSfxId(s.src)) {
          const mono = [await options.sfx(s.src, to)]
          sources.set(key, rate === 1 ? mono : resample(mono, to * rate, to))
        } else {
          const d = await untilAborted(options.decode(s.src), options.signal)
          // surround is mixed down as the preview's player does it: the centre has the speech
          let channels = d.channels.length > 2 ? remap(d.channels, 2) : d.channels
          if (!channels.length) throw new Error('no audio')
          const late = Math.round(((await options.soundStart?.(s.src)) ?? 0) * d.sampleRate)
          if (late)
            channels = channels.map((c) => {
              const padded = new Float32Array(late + c.length)
              padded.set(c, late)
              return padded
            })
          const from = d.sampleRate * rate
          sources.set(key, from === to ? channels : resample(channels, from, to))
        }
      } catch {
        options.signal?.throwIfAborted()
        failed.add(key)
      }
    }
    if (failed.has(key) && (!s.quiet || (await hasSound(s.src)))) skipped.add(s.name)
  }
  return { sources, skipped: [...skipped] }
}
