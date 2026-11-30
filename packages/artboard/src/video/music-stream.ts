// SPDX-License-Identifier: Apache-2.0
// A library piece's samples as its render makes them (docs/spec/video.md, 1, Templates with
// sound and captions, The music streams into the preview): the preview plays a template's
// music from its first chunk while the rest renders, and the clip's MP3, once encoded, maps
// back to the samples it was encoded from, so the preview never decodes it. Pure state,
// loaded with the video code that renders or plays the music.
import type { AudioClip } from '../types'

export class MusicStream {
  /** samples a second; 0 until the render begins */
  rate = 0
  /** samples in all; 0 until the render begins */
  length = 0
  channels: Float32Array[] = []
  /** samples rendered from the start */
  ready = 0
  state: 'waiting' | 'rendering' | 'done' | 'failed' = 'waiting'
  private listeners = new Set<() => void>()

  /** the share rendered, 0 to 1 */
  get progress(): number {
    if (this.state === 'done') return 1
    return this.length ? this.ready / this.length : 0
  }

  /** whether the render has ended, whole or failed: nothing more will come */
  get settled(): boolean {
    return this.state === 'done' || this.state === 'failed'
  }

  /** `fn` hears every change; returns the call that stops it */
  listen(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private changed(): void {
    for (const fn of [...this.listeners]) fn()
  }

  begin(length: number, rate: number): void {
    if (this.state !== 'waiting') return
    this.length = length
    this.rate = rate
    this.channels = [new Float32Array(length), new Float32Array(length)]
    this.state = 'rendering'
    this.changed()
  }

  /** the samples from `from` on (each chunk follows the one before) */
  push(from: number, left: Float32Array, right: Float32Array): void {
    if (this.state !== 'rendering') return
    const [l, r] = this.channels as [Float32Array, Float32Array]
    l.set(left.subarray(0, Math.max(0, this.length - from)), from)
    r.set(right.subarray(0, Math.max(0, this.length - from)), from)
    this.ready = Math.min(this.length, Math.max(this.ready, from + left.length))
    this.changed()
  }

  /**
   * the render is whole: `channels`, when given, are the whole render (equal to the chunks
   * sample for sample) and replace the copy the chunks filled
   */
  end(channels?: Float32Array[]): void {
    if (channels?.[0]) {
      this.channels = channels
      this.length = channels[0].length
    }
    this.ready = this.length
    this.state = 'done'
    this.changed()
  }

  fail(): void {
    this.state = 'failed'
    this.changed()
  }

  /** whether the sound of `clip` at `time` (ms on the video's clock) is still to render */
  behind(clip: AudioClip, time: number): boolean {
    if (this.settled || time < clip.start || time >= clip.start + clip.duration) return false
    if (!this.length) return true
    const rate = clip.rate && clip.rate > 0 ? clip.rate : 1
    const ms = (n: number) => (n / this.rate) * 1000
    const offset = clip.offset ?? 0
    let at = offset + (time - clip.start) * rate
    const loop = ms(this.length) - offset
    if (clip.loop && loop > 0) at = offset + ((at - offset) % loop)
    return at < ms(this.length) && at >= ms(this.ready)
  }
}

const streams = new Map<string, MusicStream>()
const key = (piece: string, score?: string) => `${piece}\n${score ?? ''}`

/** the stream of `piece` (rendered from `score` when given), made waiting when there is none */
export function musicStream(piece: string, score?: string): MusicStream {
  let s = streams.get(key(piece, score))
  if (!s) streams.set(key(piece, score), (s = new MusicStream()))
  return s
}

/** a fresh stream for a render of `piece` about to start (one still waiting is taken over) */
export function startStream(piece: string, score?: string): MusicStream {
  const s = streams.get(key(piece, score))
  if (s?.state === 'waiting') return s
  const fresh = new MusicStream()
  streams.set(key(piece, score), fresh)
  return fresh
}

/** a clip still waiting for its library piece: no audio of its own yet */
export const waitsForPiece = (clip: Pick<AudioClip, 'src' | 'synth' | 'piece'>): boolean =>
  !!clip.piece && !clip.src && !clip.synth

/** the music stream `clip` waits for */
export const clipStream = (clip: AudioClip): MusicStream => musicStream(clip.piece!, clip.score)

const kept = new Map<string, MusicStream>()

/** `src` (the MP3 encoded from `stream`) plays `stream`'s samples */
export function keepSamples(src: string, stream: MusicStream): void {
  kept.set(src, stream)
}

/** the samples `src` was encoded from, when this session rendered them */
export function keptSamples(src: string): { channels: Float32Array[]; rate: number } | null {
  const s = kept.get(src)
  return s?.state === 'done' ? { channels: s.channels, rate: s.rate } : null
}
