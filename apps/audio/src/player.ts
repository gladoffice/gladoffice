// SPDX-License-Identifier: Apache-2.0
/** Playback through Web Audio (docs/spec/audio.md, Editor › transport). */
import type { Channels } from '@gladoffice/audio-core'
import { atOnce } from '@gladoffice/platform/slices'
import { openSound, type SoundOutputError } from '@gladoffice/platform/sound-output'

/** frames copied between two yields: about a millisecond */
const STEP = 0x100000

export class Player {
  #context: AudioContext | undefined
  /** the output `wake` asked for, until the play it was for waits for it */
  #resumed: Promise<void> | undefined
  #source: AudioBufferSourceNode | undefined
  #startedAt = 0
  #from = 0
  #loop: [number, number] | undefined
  #rate = 48000
  /** the last sound's buffer, kept for a seek or a resume of the same sound */
  #buffer: { channels: Channels; buffer: AudioBuffer } | undefined
  /** called when playing stops by itself, at the end */
  onEnded: () => void = () => {}
  /** called when the sound was stopped, as no output opened for it */
  onSilent: (error: SoundOutputError) => void = () => {}

  get playing(): boolean {
    return !!this.#source
  }

  /** the audio output, asked for in the click itself: a browser may refuse it later */
  wake(): void {
    this.#resumed = this.#output().resume()
  }

  #output(): AudioContext {
    return (this.#context ??= new AudioContext())
  }

  /** `play` starts these without a copy */
  holds(channels: Channels, rate: number): boolean {
    return this.#buffer?.channels === channels && this.#buffer.buffer.sampleRate === rate
  }

  /** copies `channels` into the buffer `play` starts from, unless it is there: a step at a time */
  *load(channels: Channels, rate: number): Generator<void, void> {
    const length = channels[0]?.length ?? 0
    if (!length) return
    // the same sound again (a seek, a resume): its buffer, not another copy
    if (this.holds(channels, rate)) return
    const buffer = this.#output().createBuffer(channels.length, length, rate)
    for (const [i, channel] of channels.entries())
      for (let at = 0; at < length; at += STEP) {
        const part = channel.subarray(at, at + STEP) as Float32Array<ArrayBuffer>
        buffer.copyToChannel(part, i, at)
        yield
      }
    this.#buffer = { channels, buffer }
  }

  /**
   * `channels` from frame `from`; with `loop`, round [start, end) again and again; else,
   * with `until`, it stops there (a selection played once)
   */
  play(
    channels: Channels,
    rate: number,
    from: number,
    loop?: [number, number],
    until?: number,
  ): void {
    this.stop()
    if (!this.#resumed) this.wake()
    const resumed = this.#resumed
    this.#resumed = undefined
    const context = this.#output()
    if (!channels[0]?.length) return
    atOnce(this.load(channels, rate))
    const source = context.createBufferSource()
    source.buffer = this.#buffer!.buffer
    if (loop && loop[1] > loop[0]) {
      source.loop = true
      source.loopStart = loop[0] / rate
      source.loopEnd = loop[1] / rate
      if (from < loop[0] || from >= loop[1]) from = loop[0]
    }
    source.connect(context.destination)
    source.onended = () => {
      if (this.#source !== source) return
      this.#source = undefined
      this.onEnded()
    }
    this.#rate = rate
    this.#from = from
    this.#loop = source.loop ? loop : undefined
    this.#startedAt = context.currentTime
    this.#source = source
    if (!source.loop && until !== undefined && until > from)
      source.start(0, from / rate, (until - from) / rate)
    else source.start(0, from / rate)
    openSound(context, resumed).catch((error: SoundOutputError) => {
      if (this.#source !== source) return
      this.stop()
      this.onSilent(error)
    })
  }

  /** the frame playing now, or where it stopped */
  position(): number {
    if (!this.#source || !this.#context) return this.#from
    const at = this.#from + (this.#context.currentTime - this.#startedAt) * this.#rate
    const loop = this.#loop
    if (loop && at >= loop[1]) return loop[0] + ((at - loop[0]) % (loop[1] - loop[0]))
    return Math.round(at)
  }

  stop(): void {
    this.#from = this.position()
    const source = this.#source
    this.#source = undefined
    if (!source) return
    source.onended = null
    try {
      source.stop()
    } catch {
      // never started
    }
    source.disconnect()
  }

  /** forget the kept buffer: nothing will seek or resume this sound */
  release(): void {
    this.#buffer = undefined
  }

  dispose(): void {
    this.stop()
    void this.#context?.close?.()
    this.#context = undefined
    this.#buffer = undefined
  }
}
