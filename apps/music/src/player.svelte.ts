// SPDX-License-Identifier: Apache-2.0
/**
 * Playback (docs/spec/music.md, Transport): renders in a same-origin module Worker and
 * plays the whole score through one `AudioBufferSourceNode`. A new render replaces the
 * buffer; playing continues from the same place.
 */
import { checkScore, MusicRenderer, type MusicDoc } from '@gladoffice/music-core'
import { wrapPosition } from './loop'
import type { RenderReply, RenderRequest } from './render-worker'
import type { MusicMessage } from './strings'

export interface LoopRange {
  start: number
  end: number
}

export class Player {
  playing = $state(false)
  rendering = $state(false)
  error = $state<MusicMessage | null>(null)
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
  private playRequest = 0
  private failure: Error | null = null
  private startedAt = 0
  private offset = 0
  private waiters: { resolve: () => void; reject: (error: Error) => void }[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private disposed = false

  constructor() {
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' })
        this.worker.addEventListener('message', (event: MessageEvent<RenderReply>) =>
          this.receive(event.data),
        )
        this.worker.addEventListener('error', (event: ErrorEvent) => {
          event.preventDefault()
          this.workerFailed(event.message || 'The audio worker could not be loaded.')
        })
        this.worker.addEventListener('messageerror', () =>
          this.workerFailed('The audio worker reply could not be read.'),
        )
      } catch {
        this.worker = null
      }
    }
  }

  /** Render the score soon; a quick series of edits renders once. */
  render(doc: MusicDoc, delay = 60): void {
    if (this.disposed) return
    const id = ++this.requested
    this.failure = null
    this.error = null
    this.rendering = true
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      // Svelte state proxies cannot be cloned; the score is plain data
      const plain = $state.snapshot(doc) as MusicDoc
      const invalid = checkScore(plain).find((issue) => issue.code === 'param-range')
      if (invalid) {
        this.fail(new Error(invalid.message), { key: 'renderInvalidSettings' })
        return
      }
      try {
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
      } catch (error) {
        this.fail(error instanceof Error ? error : new Error(String(error)))
      }
    }, delay)
  }

  /** The stereo samples of the latest render of the current score. */
  async current(): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number }> {
    if (this.disposed) throw new Error('The music player is closed.')
    if (this.failure) throw this.failure
    if (this.received < this.requested || !this.samples)
      await new Promise<void>((resolve, reject) => this.waiters.push({ resolve, reject }))
    return this.samples!
  }

  private workerFailed(reason: string): void {
    this.worker?.terminate()
    this.worker = null
    this.fail(new Error(reason))
  }

  private fail(
    error: Error,
    message: MusicMessage = { key: 'renderFailed', params: { reason: error.message } },
  ): void {
    if (this.disposed) return
    clearTimeout(this.timer)
    this.failure = error
    this.error = message
    this.rendering = false
    this.samples = null
    this.buffer = null
    this.duration = 0
    this.lastRender = null
    this.stop()
    const waiters = this.waiters
    this.waiters = []
    waiters.forEach(({ reject }) => reject(error))
  }

  private receive(reply: RenderReply): void {
    if (this.disposed || this.failure || reply.id !== this.requested) return
    if ('error' in reply) {
      this.fail(new Error(reply.error))
      return
    }
    this.received = reply.id
    this.samples = { left: reply.left, right: reply.right, sampleRate: reply.sampleRate }
    this.duration = reply.left.length / reply.sampleRate
    this.lastRender = { ms: Math.round(reply.ms), rendered: reply.rendered, full: reply.full }
    this.buffer = null
    if (reply.id === this.requested) {
      this.rendering = false
      const waiters = this.waiters
      this.waiters = []
      waiters.forEach(({ resolve }) => resolve())
    }
    // playing on: the new buffer takes over at the same place
    if (this.playing && this.source) this.start(this.position())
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
    if (this.disposed || typeof AudioContext === 'undefined') return
    const request = ++this.playRequest
    this.playing = true
    try {
      this.context ??= new AudioContext()
      if (this.context.state === 'suspended') await this.context.resume()
      if (request !== this.playRequest) return
      await this.current()
      if (request !== this.playRequest) return
      this.start(from ?? (this.loop ? this.loop.start : this.offset))
    } catch (error) {
      if (request === this.playRequest) this.stop()
      if (!this.disposed) throw error
    }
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
    this.playRequest++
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
    if (this.playing && this.source) this.start(keepPosition || !range ? at : range.start)
  }

  dispose(): void {
    this.disposed = true
    clearTimeout(this.timer)
    this.rendering = false
    this.stop()
    const waiters = this.waiters
    this.waiters = []
    waiters.forEach(({ reject }) => reject(new Error('The music player is closed.')))
    this.worker?.terminate()
    void this.context?.close()
  }
}
