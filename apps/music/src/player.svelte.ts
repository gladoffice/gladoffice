// SPDX-License-Identifier: Apache-2.0
/**
 * Playback (docs/spec/music.md, Transport): renders in a same-origin module Worker and
 * plays the whole score through one `AudioBufferSourceNode`. A new render replaces the
 * buffer; playing continues from the same place.
 */
import { MusicRenderer, type MusicDoc } from '@gladoffice/music-core'
import { wrapPosition } from './loop'
import type { RenderReply, RenderRequest } from './render-worker'

export interface LoopRange {
  start: number
  end: number
}

export class Player {
  playing = $state(false)
  rendering = $state(false)
  /** seconds of the latest render */
  duration = $state(0)
  /** what the latest render took, in ms, and whether it rebuilt everything */
  lastRender = $state<{ ms: number; rendered: number; full: boolean } | null>(null)
  loop = $state<LoopRange | null>(null)
  private worker: Worker | null = null
  private fallback: MusicRenderer | null = null
  private context: AudioContext | null = null
  private source: AudioBufferSourceNode | null = null
  private buffer: AudioBuffer | null = null
  private samples: { left: Float32Array; right: Float32Array; sampleRate: number } | null = null
  private requested = 0
  private received = 0
  private startedAt = 0
  private offset = 0
  private waiters: (() => void)[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private disposed = false

  constructor() {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' })
        this.worker.addEventListener('message', (event: MessageEvent<RenderReply>) =>
          this.receive(event.data),
        )
      } catch {
        this.worker = null
      }
    }
  }

  /** Render the score soon; a quick series of edits renders once. */
  render(doc: MusicDoc, delay = 60): void {
    const id = ++this.requested
    this.rendering = true
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      // Svelte state proxies cannot be cloned; the score is plain data
      const plain = $state.snapshot(doc) as MusicDoc
      if (this.worker) this.worker.postMessage({ id, doc: plain } satisfies RenderRequest)
      else {
        this.fallback ??= new MusicRenderer()
        const result = this.fallback.update(plain)
        this.receive({
          id,
          ...result,
          ms: result.stats.ms,
          rendered: result.stats.rendered,
          full: result.stats.full,
        })
      }
    }, delay)
  }

  /** The stereo samples of the latest render of the current score. */
  async current(): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number }> {
    if (this.received < this.requested || !this.samples)
      await new Promise<void>((resolve) => this.waiters.push(resolve))
    return this.samples!
  }

  private receive(reply: RenderReply): void {
    if (this.disposed || reply.error || reply.id < this.received) return
    this.received = reply.id
    this.samples = { left: reply.left, right: reply.right, sampleRate: reply.sampleRate }
    this.duration = reply.left.length / reply.sampleRate
    this.lastRender = { ms: Math.round(reply.ms), rendered: reply.rendered, full: reply.full }
    this.buffer = null
    if (reply.id === this.requested) {
      this.rendering = false
      const waiters = this.waiters
      this.waiters = []
      waiters.forEach((resolve) => resolve())
    }
    // playing on: the new buffer takes over at the same place
    if (this.playing) this.start(this.position())
  }

  private audioBuffer(): AudioBuffer | null {
    if (this.buffer || !this.samples || !this.context) return this.buffer
    const { left, right, sampleRate } = this.samples
    const buffer = this.context.createBuffer(2, Math.max(1, left.length), sampleRate)
    buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0)
    buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1)
    this.buffer = buffer
    return buffer
  }

  /** Seconds into the score. */
  position(): number {
    if (!this.playing || !this.context) return this.offset
    return wrapPosition(this.offset + this.context.currentTime - this.startedAt, this.loop)
  }

  async play(from?: number): Promise<void> {
    if (typeof AudioContext === 'undefined') return
    this.context ??= new AudioContext()
    if (this.context.state === 'suspended') await this.context.resume()
    this.playing = true
    if (!this.samples) await this.current()
    this.start(from ?? (this.loop ? this.loop.start : this.offset))
  }

  private start(at: number): void {
    const buffer = this.audioBuffer()
    if (!buffer || !this.context) return
    this.source?.stop()
    this.source?.disconnect()
    const source = this.context.createBufferSource()
    source.buffer = buffer
    source.connect(this.context.destination)
    if (this.loop) {
      source.loop = true
      source.loopStart = this.loop.start
      source.loopEnd = Math.min(this.loop.end, buffer.duration)
    }
    // a start outside the loop starts the loop
    const inside = !this.loop || (at >= this.loop.start && at < this.loop.end)
    const offset = Math.max(0, Math.min(inside ? at : this.loop!.start, buffer.duration))
    source.onended = () => {
      if (this.source === source) {
        this.playing = false
        this.offset = 0
        this.source = null
      }
    }
    source.start(0, offset)
    this.source = source
    this.offset = offset
    this.startedAt = this.context.currentTime
  }

  stop(): void {
    this.offset = this.loop ? this.loop.start : 0
    this.playing = false
    const source = this.source
    this.source = null
    source?.stop()
    source?.disconnect()
  }

  /**
   * Loop a range, or stop looping. Playing on: a new loop starts at its start, unless
   * `keepPosition` (the same loop after an edit), which carries on where it is.
   */
  setLoop(range: LoopRange | null, keepPosition = false): void {
    const at = this.position()
    this.loop = range
    if (this.playing) this.start(keepPosition || !range ? at : range.start)
  }

  dispose(): void {
    this.disposed = true
    clearTimeout(this.timer)
    this.stop()
    this.worker?.terminate()
    void this.context?.close()
  }
}
