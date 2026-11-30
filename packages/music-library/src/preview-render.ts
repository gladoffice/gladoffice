// SPDX-License-Identifier: Apache-2.0
/**
 * The preview's render service (docs/spec/music-library.md, Library view › Preview): one
 * per Worker, kept for the view's life, so data files and instrument models loaded for
 * one piece stay for the next. A piece renders progressively from its start, as the music
 * editor's render Worker does: a first chunk of `FIRST_CHUNK_SECONDS`, each next one twice
 * as long up to `LONGEST_CHUNK_SECONDS`. A newer request drops an older render between
 * chunks. Preparing a piece (the pointer is on its ▶) loads its data files and makes its
 * first chunk ahead, as the editor renders a score on opening; playing it then starts there.
 */
// the engine alone, without the op and file schemas (zod)
import {
  MusicRenderer,
  type ProgressiveRender,
  type RenderChunk,
} from '@gladoffice/music-core/engine'
import type { MusicDoc } from '@gladoffice/music-core'

export const FIRST_CHUNK_SECONDS = 1
export const LONGEST_CHUNK_SECONDS = 8
/** seconds rendered ahead of the sound at most: past them the render rests, so a switch
 * is taken up at once instead of after a long chunk nobody may hear */
export const AHEAD_SECONDS = 12

export type PreviewRequest =
  /** get piece `key` ready, without sound: its data files and its first chunk */
  | { type: 'prepare'; key: string; doc: MusicDoc }
  /** render piece `key` as request `id`, dropping any older render */
  | { type: 'play'; id: number; key: string; doc: MusicDoc }
  /** drop any render older than `id` */
  | { type: 'stop'; id: number }
  /** render a piece whole, at once, for background music (docs/spec/editors.md); `id` is
   * the render's own, apart from the plays'; `seconds`: only its first seconds (a template's
   * music clip needs no more than it plays, docs/spec/video.md 1) */
  | { type: 'render'; id: number; doc: MusicDoc; seconds?: number }

export type PreviewReply =
  /** a render starts: `length` samples at `sampleRate`; chunks follow */
  | { id: number; kind: 'begin'; length: number; sampleRate: number }
  /** the samples from `from`, equal to the same slice of the full render */
  | { id: number; kind: 'chunk'; from: number; left: Float32Array; right: Float32Array }
  /** every sample has been sent */
  | { id: number; kind: 'done' }
  | { id: number; kind: 'error'; error: string }
  /** a whole render (`render` requests) */
  | { id: number; kind: 'rendered'; sampleRate: number; left: Float32Array; right: Float32Array }
  /** a whole render's share done so far, 0 to 1, after each chunk, with the chunk's samples
   * from `from` and the render's `length` and `sampleRate` */
  | {
      id: number
      kind: 'render-progress'
      done: number
      from: number
      left: Float32Array
      right: Float32Array
      length: number
      sampleRate: number
    }
  | { id: number; kind: 'render-error'; error: string }

/** Hands a request to the service; resolves once it has handled it (or dropped it). */
type PreviewService = (request: PreviewRequest) => Promise<void>

/** After `ms` (a turn of the event loop at least), so newer requests come in between chunks. */
const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** A piece's render begun ahead of its play. */
interface Begun {
  key: string
  pass: ProgressiveRender
  sampleRate: number
  first: RenderChunk | null
}

/** A renderer per piece, so a dropped render leaves nothing behind; its first chunk made. */
function begin(key: string, doc: MusicDoc): Begun {
  const renderer = new MusicRenderer()
  const sampleRate = renderer.sampleRate
  const pass = renderer.progressive(doc, 0)
  return { key, pass, sampleRate, first: pass.next(FIRST_CHUNK_SECONDS * sampleRate) }
}

export function previewService(
  /** loads the data files a piece's presets need (each file once) */
  loadData: (doc: MusicDoc) => Promise<void>,
  post: (reply: PreviewReply, transfer?: Transferable[]) => void,
  /** milliseconds on a steady clock (tests set it) */
  now: () => number = () => performance.now(),
): PreviewService {
  let latest = 0
  /** the latest piece prepared, and its render once begun */
  let preparing = ''
  let ready: Begun | null = null
  return async (request) => {
    if (request.type === 'prepare') {
      const { key, doc } = request
      preparing = key
      try {
        await loadData(doc)
        if (preparing === key && ready?.key !== key) ready = begin(key, doc)
      } catch {
        // a failed preparation is reported by the play that needs it
      }
      return
    }
    if (request.type === 'render') {
      const { id, doc, seconds } = request
      try {
        await loadData(doc)
        const renderer = new MusicRenderer()
        // in time order, so it can say how far it is; from the start it equals `update`
        const pass = renderer.progressive(doc, 0)
        const length =
          seconds === undefined
            ? pass.length
            : Math.min(pass.length, Math.max(0, Math.round(seconds * renderer.sampleRate)))
        const left = new Float32Array(length)
        const right = new Float32Array(length)
        const sampleRate = renderer.sampleRate
        // chunks that grow as a play's do, so the first second is out at once (a video plays
        // a template's music from it, docs/spec/video.md 1); never resting
        let size = FIRST_CHUNK_SECONDS * sampleRate
        let at = 0
        while (at < length) {
          const chunk = pass.next(Math.min(size, length - at))
          if (!chunk) break
          const cut = (c: Float32Array) => c.subarray(0, Math.max(0, length - chunk.from))
          left.set(cut(chunk.left), chunk.from)
          right.set(cut(chunk.right), chunk.from)
          at = chunk.from + chunk.left.length
          size = Math.min(size * 2, LONGEST_CHUNK_SECONDS * sampleRate)
          const l = cut(chunk.left).slice()
          const r = cut(chunk.right).slice()
          post(
            {
              id,
              kind: 'render-progress',
              done: Math.min(1, at / length),
              from: chunk.from,
              left: l,
              right: r,
              length,
              sampleRate,
            },
            [l.buffer, r.buffer],
          )
        }
        post({ id, kind: 'rendered', sampleRate: renderer.sampleRate, left, right }, [
          left.buffer,
          right.buffer,
        ])
      } catch (error) {
        post({
          id,
          kind: 'render-error',
          error: error instanceof Error ? error.message : String(error),
        })
      }
      return
    }
    if (request.id < latest) return
    latest = request.id
    if (request.type === 'stop') return
    const { id, key, doc } = request
    try {
      await loadData(doc)
      if (id !== latest) return
      const begun = ready?.key === key ? ready : begin(key, doc)
      if (ready === begun) ready = null
      const { pass, sampleRate: sr } = begun
      post({ id, kind: 'begin', length: pass.length, sampleRate: sr })
      let size = FIRST_CHUNK_SECONDS * sr
      /** when the sound started, about: the first chunk plays as it arrives */
      let started = 0
      for (let chunk = begun.first; chunk; chunk = pass.next(size)) {
        const { from, left, right } = chunk
        post({ id, kind: 'chunk', from, left, right }, [left.buffer, right.buffer])
        started ||= now()
        size = Math.min(size * 2, LONGEST_CHUNK_SECONDS * sr)
        // a late chunk only holds the sound back, so this errs on rendering more
        const ahead = pass.position / sr - (now() - started) / 1000
        await after(Math.max(0, (ahead - AHEAD_SECONDS) * 1000))
        if (id !== latest) return
      }
      post({ id, kind: 'done' })
    } catch (error) {
      if (id === latest)
        post({ id, kind: 'error', error: error instanceof Error ? error.message : String(error) })
    }
  }
}
