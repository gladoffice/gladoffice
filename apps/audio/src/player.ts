// SPDX-License-Identifier: Apache-2.0
/** Playback through Web Audio (docs/spec/audio.md, Editor › transport). */
import type { Channels } from '@gladoffice/audio-core'

export class Player {
  #context: AudioContext | undefined
  #source: AudioBufferSourceNode | undefined
  #startedAt = 0
  #from = 0
  #loop: [number, number] | undefined
  #rate = 48000
  /** the last sound's buffer, kept for a seek or a resume of the same sound */
  #buffer: { channels: Channels; buffer: AudioBuffer } | undefined
  /** called when playing stops by itself, at the end */
  onEnded: () => void = () => {}

  get playing(): boolean {
    return !!this.#source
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
    this.#context ??= new AudioContext()
    const context = this.#context
    void context.resume?.()
    const length = channels[0]?.length ?? 0
    if (!length) return
    // the same sound again (a seek, a resume): its buffer, not another copy
    let buffer = this.#buffer?.channels === channels ? this.#buffer.buffer : undefined
    if (!buffer || buffer.sampleRate !== rate) {
      buffer = context.createBuffer(channels.length, length, rate)
      const fresh = buffer
      channels.forEach((c, i) => fresh.copyToChannel(c as Float32Array<ArrayBuffer>, i))
      this.#buffer = { channels, buffer }
    }
    const source = context.createBufferSource()
    source.buffer = buffer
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
  }

  /** the frame playing now */
  position(): number {
    if (!this.#source || !this.#context) return this.#from
    const at = this.#from + (this.#context.currentTime - this.#startedAt) * this.#rate
    const loop = this.#loop
    if (loop && at >= loop[1]) return loop[0] + ((at - loop[0]) % (loop[1] - loop[0]))
    return Math.round(at)
  }

  stop(): void {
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
