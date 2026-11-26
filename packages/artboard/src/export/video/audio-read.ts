// SPDX-License-Identifier: Apache-2.0
// The sources of a video export's sound (docs/spec/video.md, 4. Sound in the preview and in
// the export): each planned sound's source read once, built-in sounds rendered by
// `@gladoffice/music-core/sfx`, synthesized clips by `@gladoffice/audio-core/sound-clip` and
// the others decoded, at the mix's 48 kHz (resampled with
// `@gladoffice/audio-core`). Kept apart from the mix (`audio-mix.ts`), which the encoder
// loads, so the encoder carries neither the sound list nor the resampler.
import { resample } from '@gladoffice/audio-core'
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
  /** decodes a data or blob URL's audio (rejects when it cannot) */
  decode(src: string): Promise<Decoded>
  /** a built-in sound's samples at `rate` (mono) */
  sfx(id: SfxId, rate: number): Float32Array | Promise<Float32Array>
  /** a synthesized clip's sound at `rate`, one or two channels (absent: none can be read) */
  synth?(s: AudioSynth, rate: number): Float32Array[] | Promise<Float32Array[]>
}

/**
 * Every source the sounds play, by `src`, read once at `RATE` (two channels at most); the
 * names of the sounds that could not be read (a video clip without sound is not named).
 */
export async function readSources(
  sounds: readonly PlannedSound[],
  options: ReadOptions,
): Promise<{ sources: Map<string, Source>; skipped: string[] }> {
  const sources = new Map<string, Source>()
  const failed = new Set<string>()
  const skipped = new Set<string>()
  for (const s of sounds) {
    const key = sourceKey(s)
    if (!sources.has(key) && !failed.has(key)) {
      try {
        // played `rate` times as fast: read as if recorded at `rate` times its own rate
        const rate = s.rate && s.rate > 0 ? s.rate : 1
        if (s.synth) {
          if (!options.synth) throw new Error('no synthesizer')
          const channels = await options.synth(s.synth, RATE)
          sources.set(key, rate === 1 ? channels : resample(channels, RATE * rate, RATE))
        } else if (isSfxId(s.src)) {
          const mono = [await options.sfx(s.src, RATE)]
          sources.set(key, rate === 1 ? mono : resample(mono, RATE * rate, RATE))
        } else {
          const d = await options.decode(s.src)
          const channels = d.channels.slice(0, 2)
          if (!channels.length) throw new Error('no audio')
          const from = d.sampleRate * rate
          sources.set(key, from === RATE ? channels : resample(channels, from, RATE))
        }
      } catch {
        failed.add(key)
      }
    }
    if (failed.has(key) && !s.quiet) skipped.add(s.name)
  }
  return { sources, skipped: [...skipped] }
}
