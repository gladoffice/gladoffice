// SPDX-License-Identifier: Apache-2.0
// Video and animated GIF export (docs/spec/editors.md, Video and animated GIF export):
// plans the video, picks the encoder, and runs the frames in a worker (the page renders
// each page's layers when the worker asks) or, where a worker cannot, on the page.
// Loaded only when a video or GIF is exported.
import type { ArtboardDocument } from '../../types'
import { pageHeight } from '../../utils/pages'
import { pictureFonts } from '../rasterize'
import {
  browserEncoders,
  chooseEncoder,
  gifSink,
  recorderSink,
  webCodecsSink,
  type EncoderChoice,
  type FrameSink,
} from './encoder'
import { capturePage, type CapturedPage } from './layers'
import { outputSize, pageTexts, placementIn, planVideo, type VideoPlan } from './plan'
import { makeCanvas, runFrames, type VideoJob } from './run'
import type { FromWorker, ToWorker } from './video.worker'

export type VideoFormat = 'mp4' | 'webm' | 'gif'

export interface VideoExportOptions {
  format: VideoFormat
  /** px on the frame's short side (720, 1080; a GIF 360, 480, 720), or the page's own size */
  resolution: number | 'page'
  fps: number
  /** ms a page without its own time stays */
  perPage: number
  /** the document's page indexes, in order */
  pages: number[]
}

/**
 * What the export notice says: `fallback` (the other container was written), `recorder`
 * (recorded in real time), `morph` (played as a fade), `poster` (a clip showed its poster),
 * `no-sound`, `simplified` (effects drawn without some of their motion, listed in
 * `simplified`).
 */
export type VideoNote = 'fallback' | 'recorder' | 'morph' | 'poster' | 'no-sound' | 'simplified'

export interface VideoExportResult {
  blob: Blob
  /** the file's extension: mp4, webm or gif */
  ext: string
  notes: VideoNote[]
  /** the effects `simplified` names */
  simplified: string[]
}

export interface VideoExportHooks {
  /** frames done of total; `realtime` while MediaRecorder records */
  onProgress(done: number, total: number, realtime: boolean): void
  signal?: AbortSignal
}

/** the browser can export no video at all (no WebCodecs, no MediaRecorder) */
export class VideoUnsupportedError extends Error {
  constructor() {
    super('This browser cannot export video')
    this.name = 'VideoUnsupportedError'
  }
}

/** the frame properties the compositor draws (scene.ts, draw.ts) */
const DRAWN = new Set<string>([
  'opacity',
  'x',
  'y',
  'xp',
  'yp',
  'scale',
  'rotate',
  'inset',
  'circle',
])

/** effects whose frames use properties the compositor does not draw yet */
export function simplifiedEffects(plan: VideoPlan): string[] {
  const out = new Set<string>()
  for (const p of plan.pages) {
    const t = p.timeline
    for (const s of [...t.auto, ...t.clicks.flat(), ...(t.camera ?? []), ...(t.loops ?? [])])
      if (s.kf?.some((f) => Object.keys(f).some((k) => k !== 'o' && !DRAWN.has(k))))
        out.add(s.effect)
  }
  return [...out]
}

const hasMedia = (doc: ArtboardDocument, plan: VideoPlan) =>
  plan.pages.some((p) => {
    const walk = (els: ArtboardDocument['pages'][number]['elements']): boolean =>
      els.some((el) => el.type === 'media' || (el.type === 'group' && walk(el.children)))
    return walk(doc.pages[p.index]!.elements)
  })

/** the pictures a page's layers hand to a worker (moved, not copied) */
function transfers(page: CapturedPage): Transferable[] {
  const out: Transferable[] = []
  for (const l of page.layers) {
    if (l.picture?.image instanceof ImageBitmap) out.push(l.picture.image)
    for (const p of l.texts?.values() ?? []) if (p.image instanceof ImageBitmap) out.push(p.image)
  }
  return out
}

const abortError = () => new DOMException('Export cancelled', 'AbortError')

/** Exports `doc` as a video or an animated GIF. Rejects with an AbortError when cancelled. */
export async function exportVideo(
  doc: ArtboardDocument,
  opts: VideoExportOptions,
  hooks: VideoExportHooks,
): Promise<VideoExportResult> {
  const plan = planVideo(doc, { pages: opts.pages, perPage: opts.perPage })
  if (!plan.pages.length) throw new Error('There are no pages to export')
  const size = outputSize(doc.width, doc.height, opts.resolution)
  const choice = await chooseEncoder(
    opts.format,
    await browserEncoders(size.width, size.height, opts.fps),
  )
  if (!choice) throw new VideoUnsupportedError()
  if (hooks.signal?.aborted) throw abortError()

  const notes = new Set<VideoNote>(plan.notes as VideoNote[])
  if (choice.kind !== 'gif' && choice.fallback) notes.add('fallback')
  if (choice.kind === 'recorder') notes.add('recorder')
  if (hasMedia(doc, plan)) notes.add('no-sound')
  const simplified = simplifiedEffects(plan)
  if (simplified.length) notes.add('simplified')

  const job: VideoJob = {
    plan,
    fps: opts.fps,
    width: size.width,
    height: size.height,
    placements: plan.pages.map((p) =>
      placementIn(size, doc.width, pageHeight(doc, doc.pages[p.index])),
    ),
    texts: plan.pages.map((p) => [...pageTexts(doc.pages[p.index]!)]),
  }
  // one page at a time, sharing the page-picture fonts
  const fonts = pictureFonts()
  let queue: Promise<unknown> = Promise.resolve()
  const capture = (i: number): Promise<CapturedPage> => {
    const planned = plan.pages[i]!
    const page = doc.pages[planned.index]!
    const next = queue.then(() =>
      capturePage(page, doc.width, pageHeight(doc, page), planned.timeline, {
        scale: job.placements[i]!.scale,
        number: planned.index + 1,
        fonts,
      }),
    )
    queue = next.catch(() => undefined)
    return next
  }

  const done = (out: { blob: Blob; ext: string }): VideoExportResult => ({
    ...out,
    notes: [...notes],
    simplified,
  })

  if (choice.kind !== 'recorder' && workerCanRun()) {
    const fromWorker = await inWorker(job, choice, capture, hooks, (n) => notes.add(n as VideoNote))
    if (fromWorker) return done(fromWorker)
  }
  return done(await onPage(job, choice, capture, hooks, (n) => notes.add(n as VideoNote)))
}

const workerCanRun = () =>
  typeof Worker !== 'undefined' &&
  typeof OffscreenCanvas !== 'undefined' &&
  typeof OffscreenCanvas.prototype.getContext === 'function'

/** the frames on the page, yielding between them; MediaRecorder needs a page canvas */
async function onPage(
  job: VideoJob,
  choice: EncoderChoice,
  capture: (i: number) => Promise<CapturedPage>,
  hooks: VideoExportHooks,
  note: (n: string) => void,
): Promise<{ blob: Blob; ext: string }> {
  const recorder = choice.kind === 'recorder'
  const canvas = recorder ? document.createElement('canvas') : makeCanvas(job.width, job.height)
  canvas.width = job.width
  canvas.height = job.height
  let sink: FrameSink
  if (choice.kind === 'recorder') sink = recorderSink(canvas as HTMLCanvasElement, choice, job.fps)
  else if (choice.kind === 'gif') sink = gifSink(canvas, job.fps)
  else sink = await webCodecsSink(canvas, choice, job.fps)
  try {
    await runFrames(job, capture, canvas, sink, {
      onProgress: (d, t) => hooks.onProgress(d, t, recorder),
      onNote: note,
      yieldEvery: 30,
      ...(hooks.signal ? { signal: hooks.signal } : {}),
    })
    return await sink.finish()
  } catch (err) {
    await sink.cancel().catch(() => undefined)
    throw err
  }
}

/**
 * The frames in a worker; null when the worker could not start (the page does it then).
 * The worker asks for each page's layers; the page renders them and moves the pictures.
 */
function inWorker(
  job: VideoJob,
  choice: Exclude<EncoderChoice, { kind: 'recorder' }>,
  capture: (i: number) => Promise<CapturedPage>,
  hooks: VideoExportHooks,
  note: (n: string) => void,
): Promise<{ blob: Blob; ext: string } | null> {
  let worker: Worker
  try {
    worker = new Worker(new URL('./video.worker.ts', import.meta.url), {
      type: 'module',
      name: 'gladoffice-video-export',
    })
  } catch {
    return Promise.resolve(null)
  }
  const post = (msg: ToWorker, transfer: Transferable[] = []) => worker.postMessage(msg, transfer)
  return new Promise((resolve, reject) => {
    let started = false
    let finished = false
    const end = () => {
      finished = true
      hooks.signal?.removeEventListener('abort', onAbort)
      worker.terminate()
    }
    const onAbort = () => {
      post({ type: 'cancel' })
      // a worker stuck in a frame is stopped all the same
      setTimeout(() => {
        if (finished) return
        end()
        reject(abortError())
      }, 2000)
    }
    hooks.signal?.addEventListener('abort', onAbort)
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const msg = e.data
      started = true
      if (msg.type === 'need')
        capture(msg.index).then(
          (page) => post({ type: 'page', index: msg.index, page }, transfers(page)),
          (err) =>
            post({
              type: 'page-error',
              index: msg.index,
              message: err instanceof Error ? err.message : String(err),
            }),
        )
      else if (msg.type === 'progress') hooks.onProgress(msg.done, msg.total, false)
      else if (msg.type === 'note') note(msg.note)
      else if (msg.type === 'done') {
        end()
        resolve({ blob: msg.blob, ext: msg.ext })
      } else if (msg.type === 'error') {
        end()
        reject(msg.cancelled ? abortError() : new Error(msg.message))
      }
    }
    worker.onerror = (e) => {
      e.preventDefault()
      if (finished) return
      end()
      // a worker that never ran (no module workers): the page exports instead
      if (!started) resolve(null)
      else reject(new Error(e.message || 'The video export stopped'))
    }
    post({ type: 'start', job, choice })
  })
}
