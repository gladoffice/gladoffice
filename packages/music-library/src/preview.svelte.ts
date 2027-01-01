// SPDX-License-Identifier: Apache-2.0
/**
 * The library's preview player (docs/spec/music-library.md, Library view › Preview): one
 * piece at a time, rendered by the music editor's synthesizer in one Worker that lives as
 * long as the player. Sound starts with the render's first chunk; each next chunk is
 * scheduled right after the one before, on the same sample.
 */
import type { MusicDoc } from '@gladoffice/music-core'
import { readMusicText } from '@gladoffice/music-core/file-text'
import { openSound, type SoundOutputError } from '@gladoffice/platform/sound-output'
import { loadPreviewData } from './data-source'
import { previewService, type PreviewReply, type PreviewRequest } from './preview-render'

export type PreviewStatus = 'idle' | 'loading' | 'playing'

/** a piece rendered whole: stereo samples at `sampleRate` */
export interface RenderedPiece {
  sampleRate: number
  left: Float32Array
  right: Float32Array
}

/** a whole render's chunk: the samples from `from`, of `length` at `sampleRate` in all */
export interface RenderedChunk {
  from: number
  left: Float32Array
  right: Float32Array
  length: number
  sampleRate: number
}

/** What the view needs of a player; tests give a fake. */
export interface PreviewControl {
  readonly current: string | null
  readonly status: PreviewStatus
  readonly error: string | SoundOutputError | null
  /** play `id` (stopping another), or stop it when it is the one playing */
  toggle(id: string, load: () => Promise<string>): void
  /** get `id` ready to play (the pointer is on its ▶), without sound */
  prepare(id: string, load: () => Promise<string>): void
  stop(): void
  dispose(): void
}

/** Where requests go and replies come from: the Worker, or the same service on this thread. */
export interface PreviewChannel {
  post(request: PreviewRequest): void
  dispose(): void
}
/** `fail` hears once that no reply comes any more: the Worker could not load, or died */
export type Connect = (
  receive: (reply: PreviewReply) => void,
  fail: (error: string) => void,
) => PreviewChannel

/** music-core's `SAMPLE_RATE`, without loading the synthesizer on this thread */
export const PREVIEW_SAMPLE_RATE = 44_100
/** seconds between scheduling a source and its start, so it starts on its sample */
const SCHEDULE_AHEAD = 0.03
/** a chunk due sooner than this is late: the piece goes on from where it stopped */
const LATE = 0.005

/** Without Workers (tests): the same service on this thread, after a turn of the loop. */
export const inThread: Connect = (receive) => {
  const handle = previewService(loadPreviewData, receive)
  return { post: (request) => void setTimeout(() => void handle(request), 0), dispose() {} }
}

function workerConnect(): Connect | null {
  if (typeof Worker === 'undefined') return null
  return (receive, fail) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./preview-worker.ts', import.meta.url), { type: 'module' })
    } catch {
      return inThread(receive, fail)
    }
    worker.addEventListener('message', (event: MessageEvent<PreviewReply>) => receive(event.data))
    worker.addEventListener('error', (event) => fail(event.message || 'The player did not load.'))
    return { post: (request) => worker.postMessage(request), dispose: () => worker.terminate() }
  }
}

/** At the render's rate, so chunks join sample for sample; the default rate otherwise. */
function createContext(): AudioContext {
  try {
    return new AudioContext({ sampleRate: PREVIEW_SAMPLE_RATE })
  } catch {
    return new AudioContext()
  }
}

export class PreviewPlayer implements PreviewControl {
  current = $state<string | null>(null)
  status = $state<PreviewStatus>('idle')
  error = $state<string | SoundOutputError | null>(null)
  private context: AudioContext | null = null
  private channel: PreviewChannel | null = null
  private readonly connect: Connect
  /** the latest request; replies to older ones are dropped */
  private request = 0
  private disposed = false
  /** the render's sample rate, which places its frames in time (not the audio context's) */
  private sampleRate = PREVIEW_SAMPLE_RATE
  /** when the piece's sample 0 is (or would have been) on the context's clock */
  private zero = 0
  private readonly sources = new Set<AudioBufferSourceNode>()
  /** every chunk of the playing render has come */
  private complete = false
  /** the last piece fetched (prepared or played), so a click after pointing reuses it */
  private piece: { id: string; text: Promise<string> } | null = null

  constructor(connect?: Connect) {
    this.connect = connect ?? workerConnect() ?? inThread
  }

  private send(request: PreviewRequest): void {
    if (this.disposed) throw new Error('disposed')
    this.channel ??= this.connect(
      (reply) => this.receive(reply),
      (error) => this.dropChannel(error),
    )
    this.channel.post(request)
  }

  /** ends all that waits for the channel; the next request connects again */
  private dropChannel(error: string): void {
    this.channel?.dispose()
    this.channel = null
    for (const pending of this.renders.values()) pending.reject(new Error(error))
    this.renders.clear()
    if (this.status !== 'idle') this.failed(error)
  }

  /** the piece stops and stays `current`, so the view can name it */
  private failed(error: string | SoundOutputError): void {
    const id = this.current
    this.stop()
    this.current = id
    this.error = error
  }

  private text(id: string, load: () => Promise<string>): Promise<string> {
    if (this.piece?.id === id) return this.piece.text
    const text = load()
    const piece = { id, text }
    this.piece = piece
    // a failed fetch is tried again next time
    text.catch(() => {
      if (this.piece === piece) this.piece = null
    })
    return text
  }

  prepare(id: string, load: () => Promise<string>): void {
    if (this.piece?.id === id) return
    this.text(id, load)
      .then((text) => this.send({ type: 'prepare', key: id, doc: readMusicText(text) }))
      .catch(() => {})
  }

  toggle(id: string, load: () => Promise<string>): void {
    if (this.current === id && this.status !== 'idle') return this.stop()
    this.stop()
    // created in the click itself, so the browser lets it play
    if (!this.context && typeof AudioContext !== 'undefined') this.context = createContext()
    const request = ++this.request
    if (this.context)
      openSound(this.context).catch((error: SoundOutputError) => {
        if (request === this.request && this.status !== 'idle') this.failed(error)
      })
    this.current = id
    this.status = 'loading'
    this.error = null
    this.text(id, load)
      .then((text) => {
        if (request !== this.request) return
        this.send({ type: 'play', id: request, key: id, doc: readMusicText(text) })
      })
      .catch((error: unknown) => {
        if (request !== this.request) return
        this.error = error instanceof Error ? error.message : String(error)
        this.status = 'idle'
      })
  }

  /** whole renders under way (`render`), by their own ids */
  private renders = new Map<
    number,
    {
      resolve: (r: RenderedPiece) => void
      reject: (e: Error) => void
      progress?: (done: number) => void
      chunk?: (chunk: RenderedChunk) => void
    }
  >()
  private renderId = 0

  /**
   * Renders a piece whole, in the preview's Worker (background music), or only its first
   * `seconds`; `progress` hears the share done (0 to 1) as it goes, `chunk` each chunk's
   * samples (a video plays them while the rest renders).
   */
  render(
    doc: MusicDoc,
    progress?: (done: number) => void,
    seconds?: number,
    chunk?: (chunk: RenderedChunk) => void,
  ): Promise<RenderedPiece> {
    const id = ++this.renderId
    return new Promise((resolve, reject) => {
      this.renders.set(id, { resolve, reject, progress, chunk })
      this.send({ type: 'render', id, doc, ...(seconds !== undefined ? { seconds } : {}) })
    })
  }

  private receive(reply: PreviewReply): void {
    if (reply.kind === 'render-progress') {
      const pending = this.renders.get(reply.id)
      pending?.chunk?.(reply)
      return pending?.progress?.(reply.done)
    }
    if (reply.kind === 'rendered' || reply.kind === 'render-error') {
      const pending = this.renders.get(reply.id)
      this.renders.delete(reply.id)
      if (reply.kind === 'rendered') pending?.resolve(reply)
      else pending?.reject(new Error(reply.error))
      return
    }
    if (reply.id !== this.request || this.current === null) return
    if (reply.kind === 'begin') this.sampleRate = reply.sampleRate
    else if (reply.kind === 'chunk') this.schedule(reply.from, reply.left, reply.right)
    else if (reply.kind === 'done') {
      this.complete = true
      if (!this.sources.size) this.finish()
    } else this.failed(reply.error)
  }

  /** Plays the samples from `from` right after what is scheduled, or now when it ran out. */
  private schedule(from: number, left: Float32Array, right: Float32Array): void {
    const context = this.context
    if (!context || !left.length) return
    const sr = this.sampleRate
    const buffer = context.createBuffer(2, left.length, sr)
    buffer.copyToChannel(left as Float32Array<ArrayBuffer>, 0)
    buffer.copyToChannel(right as Float32Array<ArrayBuffer>, 1)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    const offset = from / sr
    // the first chunk starts the piece; a late one starts again where the sound stopped
    if (this.status !== 'playing' || this.zero + offset < context.currentTime + LATE) {
      const soonest =
        Math.ceil((context.currentTime + SCHEDULE_AHEAD) * context.sampleRate) / context.sampleRate
      this.zero = soonest - offset
    }
    source.start(this.zero + offset)
    this.sources.add(source)
    source.onended = () => {
      this.sources.delete(source)
      if (this.complete && !this.sources.size) this.finish()
    }
    this.status = 'playing'
  }

  private finish(): void {
    this.complete = false
    this.status = 'idle'
    this.current = null
  }

  stop(): void {
    this.request++
    this.channel?.post({ type: 'stop', id: this.request })
    for (const source of this.sources) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    this.sources.clear()
    this.complete = false
    this.status = 'idle'
    this.current = null
  }

  dispose(): void {
    this.disposed = true
    this.stop()
    this.dropChannel('disposed')
    void this.context?.close()
    this.context = null
  }
}
