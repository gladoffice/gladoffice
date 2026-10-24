// SPDX-License-Identifier: Apache-2.0
/**
 * The library's preview player (docs/spec/music-library.md, Library view › Preview): one
 * piece at a time, rendered in a Worker by the music editor's synthesizer. The head plays
 * as soon as it is ready; the whole piece then takes over at the same moment.
 */
import type { MusicDoc } from '@gladoffice/music-core'
import { loadPreviewData } from './data-source'
import { renderParts, type RenderPart } from './preview-render'
import type { PreviewReply, PreviewRequest } from './preview-worker'

export type PreviewStatus = 'idle' | 'loading' | 'playing'

/** What the view needs of a player; tests give a fake. */
export interface PreviewControl {
  readonly current: string | null
  readonly status: PreviewStatus
  readonly error: string | null
  /** play `id` (stopping another), or stop it when it is the one playing */
  toggle(id: string, load: () => Promise<string>): void
  stop(): void
  dispose(): void
}

/** Renders a score in parts; returns a function that drops what is still to come. */
export type PartRenderer = (doc: MusicDoc, emit: (part: RenderPart) => void) => () => void

/** A module Worker per render; terminating it is how a switch drops an old render. */
function workerRenderer(): PartRenderer | null {
  if (typeof Worker === 'undefined') return null
  return (doc, emit) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./preview-worker.ts', import.meta.url), { type: 'module' })
    } catch {
      return inThread(doc, emit)
    }
    worker.addEventListener('message', (event: MessageEvent<PreviewReply>) => {
      const reply = event.data
      if ('error' in reply) {
        worker.terminate()
        emit({
          part: 'full',
          left: new Float32Array(0),
          right: new Float32Array(0),
          sampleRate: 1,
          valid: 0,
        })
        return
      }
      emit(reply)
      if (reply.part === 'full') worker.terminate()
    })
    worker.postMessage({ id: 1, doc } satisfies PreviewRequest)
    return () => worker.terminate()
  }
}

/** Without Workers (tests): the same renders on this thread, after a turn of the loop. */
const inThread: PartRenderer = (doc, emit) => {
  let cancelled = false
  setTimeout(() => {
    if (cancelled) return
    void loadPreviewData(doc).then(() => {
      if (!cancelled) renderParts(doc, (part) => !cancelled && emit(part))
    })
  }, 0)
  return () => (cancelled = true)
}

export class PreviewPlayer implements PreviewControl {
  current = $state<string | null>(null)
  status = $state<PreviewStatus>('idle')
  error = $state<string | null>(null)
  private context: AudioContext | null = null
  private source: AudioBufferSourceNode | null = null
  /** when the piece's second 0 was (or would have been) on the context's clock */
  private zero = 0
  private cancel: (() => void) | null = null
  private request = 0
  private readonly render: PartRenderer

  constructor(render?: PartRenderer) {
    this.render = render ?? workerRenderer() ?? inThread
  }

  toggle(id: string, load: () => Promise<string>): void {
    if (this.current === id && this.status !== 'idle') return this.stop()
    this.stop()
    // created in the click itself, so the browser lets it play
    if (!this.context && typeof AudioContext !== 'undefined') this.context = new AudioContext()
    void this.context?.resume()
    const request = ++this.request
    this.current = id
    this.status = 'loading'
    this.error = null
    load()
      .then((text) => {
        if (request !== this.request) return
        const doc = JSON.parse(text) as MusicDoc
        this.cancel = this.render(doc, (part) => {
          if (request === this.request) this.receive(part)
        })
      })
      .catch((error: unknown) => {
        if (request !== this.request) return
        this.error = error instanceof Error ? error.message : String(error)
        this.status = 'idle'
      })
  }

  private receive(part: RenderPart): void {
    const context = this.context
    if (!context || !part.left.length) {
      if (part.part === 'full') {
        this.error = context ? 'render failed' : null
        this.status = 'idle'
      }
      return
    }
    const buffer = context.createBuffer(2, part.left.length, part.sampleRate)
    buffer.copyToChannel(part.left as Float32Array<ArrayBuffer>, 0)
    buffer.copyToChannel(part.right as Float32Array<ArrayBuffer>, 1)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    const previous = this.source
    // a little ahead, so the old and new sources change over on the same sample
    const at = context.currentTime + 0.05
    if (!previous) {
      this.zero = at
      source.start(at)
    } else {
      const offset = at - this.zero
      if (offset < part.valid) source.start(at, offset)
      else {
        // the head ran out before the whole was ready: go on from where it stopped
        this.zero = at - Math.min(offset, buffer.duration)
        source.start(at, Math.min(offset, buffer.duration))
      }
      previous.onended = null
      previous.stop(at)
    }
    // the head stops where its bars end: what follows them is only their echo
    if (part.part === 'head') source.stop(this.zero + part.valid)
    source.onended = () => {
      if (this.source !== source || part.part !== 'full') return
      this.source = null
      this.status = 'idle'
      this.current = null
    }
    this.source = source
    this.status = 'playing'
  }

  stop(): void {
    this.request++
    this.cancel?.()
    this.cancel = null
    const source = this.source
    this.source = null
    if (source) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    this.status = 'idle'
    this.current = null
  }

  dispose(): void {
    this.stop()
    void this.context?.close()
    this.context = null
  }
}
