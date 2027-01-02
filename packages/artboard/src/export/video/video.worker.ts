// SPDX-License-Identifier: Apache-2.0
// The video export's worker (docs/spec/editors.md, Video and animated GIF export): draws
// the frames on an OffscreenCanvas and encodes them, asking the page for each page's
// layers (only the page can render them), so the editor stays responsive.
import '@gladoffice/platform/trusted-types-default'
import { gifSink, webCodecsSink, type FrameSink } from './encoder'
import type { ExportChoice } from './animated-image'
import type { Picture } from './draw'
import type { CapturedPage } from './layers'
import { filtersHere, runFrames, type VideoJob } from './run'

export type ToWorker =
  | {
      type: 'start'
      job: VideoJob
      choice: Exclude<ExportChoice, { kind: 'recorder' }>
      /** the page can draw filters (run.ts `filtersHere`) */
      filters: boolean
    }
  | { type: 'page'; index: number; page: CapturedPage }
  | { type: 'page-error'; index: number; message: string }
  | { type: 'sampled'; id: number; picture: Picture | null; message?: string }
  | { type: 'cancel' }

export type FromWorker =
  /** nothing was drawn: the page can draw filters and this worker cannot (WebKit on Linux) */
  | { type: 'page-instead' }
  | { type: 'need'; index: number }
  | { type: 'sample'; id: number; index: number; layer: number; local: number }
  /** an SVG editor picture `element` at `ms` on its clock (answered with `sampled`) */
  | { type: 'artwork'; id: number; index: number; element: string; ms: number }
  /** a deck's fly-through at driver `t` (answered with `sampled`) */
  | { type: 'flyThrough'; id: number; t: number; moving?: -1 | 1 }
  /** a caption's picture (answered with `sampled`) */
  | { type: 'caption'; id: number; cue: number; read?: number }
  | { type: 'release'; index: number }
  | { type: 'progress'; done: number; total: number }
  | { type: 'note'; note: string }
  | { type: 'done'; blob: Blob; ext: string }
  | { type: 'error'; message: string; cancelled?: boolean }

const scope = self as unknown as {
  postMessage(message: FromWorker): void
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null
}
const waiting = new Map<number, { resolve(p: CapturedPage): void; reject(e: Error): void }>()
const samples = new Map<number, { resolve(p: Picture | null): void; reject(e: Error): void }>()
let nextSample = 0
const abort = new AbortController()

scope.onmessage = (e) => {
  const msg = e.data
  if (msg.type === 'page') waiting.get(msg.index)?.resolve(msg.page)
  else if (msg.type === 'page-error') waiting.get(msg.index)?.reject(new Error(msg.message))
  else if (msg.type === 'sampled') {
    const wait = samples.get(msg.id)
    samples.delete(msg.id)
    if (msg.message !== undefined) wait?.reject(new Error(msg.message))
    else wait?.resolve(msg.picture)
  } else if (msg.type === 'cancel') abort.abort()
  else if (msg.type === 'start')
    if (msg.filters && !filtersHere()) scope.postMessage({ type: 'page-instead' })
    else void start(msg.job, msg.choice)
}

async function start(job: VideoJob, choice: Exclude<ExportChoice, { kind: 'recorder' }>) {
  let sink: FrameSink | null = null
  try {
    const notes = new Set<string>()
    const note = (n: string) => {
      if (notes.has(n)) return
      notes.add(n)
      scope.postMessage({ type: 'note', note: n })
    }
    const canvas = new OffscreenCanvas(job.width, job.height)
    sink =
      choice.kind === 'gif'
        ? gifSink(canvas, job.fps)
        : choice.kind === 'image'
          ? (await import('./animated-image')).animatedImageSink(canvas, choice.format, job.fps)
          : await webCodecsSink(canvas, choice, job.fps, job.audio, job.quality, job.tags, note)
    await runFrames(
      job,
      {
        page: (index) =>
          new Promise<CapturedPage>((resolve, reject) => {
            waiting.set(index, { resolve, reject })
            scope.postMessage({ type: 'need', index })
          }),
        sample: (index, layer, local) =>
          new Promise<Picture | null>((resolve, reject) => {
            const id = nextSample++
            samples.set(id, { resolve, reject })
            scope.postMessage({ type: 'sample', id, index, layer, local })
          }),
        artwork: (index, element, ms) =>
          new Promise<Picture | null>((resolve, reject) => {
            const id = nextSample++
            samples.set(id, { resolve, reject })
            scope.postMessage({ type: 'artwork', id, index, element, ms })
          }),
        release: (index) => scope.postMessage({ type: 'release', index }),
        flyThrough: (t, moving) =>
          new Promise<Picture | null>((resolve, reject) => {
            const id = nextSample++
            samples.set(id, { resolve, reject })
            scope.postMessage({ type: 'flyThrough', id, t, moving })
          }),
        caption: (cue, read) =>
          new Promise<Picture | null>((resolve, reject) => {
            const id = nextSample++
            samples.set(id, { resolve, reject })
            scope.postMessage({ type: 'caption', id, cue, read })
          }),
      },
      canvas,
      sink,
      {
        signal: abort.signal,
        onProgress: (done, total) => scope.postMessage({ type: 'progress', done, total }),
        onNote: note,
      },
    )
    const { blob, ext } = await sink.finish()
    scope.postMessage({ type: 'done', blob, ext })
  } catch (err) {
    await sink?.cancel().catch(() => undefined)
    scope.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
      cancelled: abort.signal.aborted,
    })
  }
}
