// SPDX-License-Identifier: Apache-2.0
// Video and animated GIF export (docs/spec/editors.md, Video and animated GIF export):
// plans the video, picks the encoder, and runs the frames in a worker (the page renders
// each page's layers when the worker asks) or, where a worker cannot, on the page.
// Loaded only when a video or GIF is exported.
import { pageShot } from '../../fly-through/shot'
import { flyThroughPicture } from './fly-through-picture'
import type { ArtboardDocument } from '../../types'
import type { VideoQuality } from '@gladoffice/platform/export-settings'
import { drawableDocument } from '../../media/unknown-appearance'
import { t } from '../../i18n'
import { pageHeight } from '../../utils/pages'
import { isVideo } from '../../video/model'
import { pictureFonts } from '../rasterize'
import { untilAborted } from '@gladoffice/platform/worker-task'
import {
  browserEncoders,
  chooseAudioCodec,
  chooseEncoder,
  mp4FallbackNote,
  soundNote,
  gifSink,
  recorderSink,
  webCodecsSink,
  type FrameSink,
} from './encoder'
import { openPage, type CapturedPage, type PageSession } from './layers'
import { nativeH264, openH264Note, runsOnPage, useOpenH264 } from './openh264'
import { simplifiedEffects, stillArtwork } from './split'
import { outputSize, pageFrames, placementIn, planVideo, type VideoPlan } from './plan'
import { makeCanvas, runFrames, type PageSource, type VideoJob } from './run'
import { videoTags } from './tags'
import type { Picture } from './draw'
import type { FromWorker, ToWorker } from './video.worker'
import { planAudio, type PlannedSound } from './audio-plan'
import { RATE, framesIn, sourceKey, type AudioJob } from './audio-mix'
import { readSources, type Decoded } from './audio-read'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { probeSound } from '../../media/probe'
import { captionMeasurer, captionPicture, captionSpans } from './captions'
import type { ExportChoice } from './animated-image'
import { filmJob } from './look'
import { filmOf } from '../../video/film'
import { loudnessTarget, masterMix } from './audio-master'

type VideoFormat = 'mp4' | 'webm' | 'gif' | 'apng' | 'webp'

interface VideoExportOptions {
  format: VideoFormat
  /** px on the frame's short side (720, 1080; a GIF 360, 480, 720), or the page's own size */
  resolution: number | 'page'
  fps: number
  /** ms a page without its own time stays */
  perPage: number
  /** the document's page indexes, in order */
  pages: number[]
  /** write its sound (a video; docs/spec/video.md, 4) */
  sound?: boolean
  /** burn its captions into the frames (a video; docs/spec/video.md, 10) */
  captions?: boolean
  /** the encoder's quality (a video); absent: high */
  quality?: VideoQuality
}

/**
 * What the export notice says: `fallback` (the other container was written), `recorder`
 * (recorded in real time), `morph` (played as a fade), `poster` (a clip showed its poster),
 * `no-sound` (the browser could not write the sound), `gif-no-sound` (a GIF of a document
 * with sound), `image-no-sound` (an APNG or animated WebP of a document with sound), `sound-skipped` (sounds that could not be read, listed in `skipped`),
 * `opus-sound` (an MP4 whose sound is Opus: the browser encodes no AAC), `no-h264` (WebCodecs
 * has no H.264 encoder, so an MP4 became WebM; says nothing itself, it tells `fallback`'s cause),
 * `mp4-size` (its H.264 encoder refuses only this size or frame rate; tells `fallback`'s cause),
 * `simplified` (effects and transitions turning in 3-D, drawn flat, listed in `simplified`),
 * `artwork-still` (an animated picture from another app is drawn still), `living-still` (a
 * living picture is drawn still: no WebGL in the worker or on the page), `openh264` (written
 * by the desktop app's OpenH264: Cisco's credit), `openh264-offer` and `openh264-unavailable`
 * (MP4 fell back to WebM with the switch off, or on but failed; openh264.ts).
 */
type VideoNote =
  | 'fallback'
  | 'recorder'
  | 'morph'
  | 'poster'
  | 'no-sound'
  | 'gif-no-sound'
  | 'image-no-sound'
  | 'sound-skipped'
  | 'opus-sound'
  | 'no-h264'
  | 'mp4-size'
  | 'simplified'
  | 'artwork-still'
  | 'living-still'
  | 'openh264'
  | 'openh264-offer'
  | 'openh264-unavailable'

interface VideoExportResult {
  blob: Blob
  /** the file's extension: mp4, webm, gif, png (an APNG) or webp */
  ext: string
  notes: VideoNote[]
  /** the effects `simplified` names */
  simplified: string[]
  /** the sounds `sound-skipped` names */
  skipped: string[]
}

interface VideoExportHooks {
  /** frames done of total; `realtime` while MediaRecorder records */
  onProgress(done: number, total: number, realtime: boolean): void
  signal?: AbortSignal
}

/** the browser can export no video at all (no WebCodecs, no MediaRecorder) */
class VideoUnsupportedError extends Error {
  constructor() {
    super('This browser cannot export video')
    this.name = 'VideoUnsupportedError'
  }
}

/** a file's sound decoded at 48 kHz by the browser (an OfflineAudioContext resamples) */
async function decodeAudio(src: string): Promise<Decoded> {
  // data URLs are read here: the page's CSP lets fetch read blob URLs only
  const bytes = src.startsWith('data:')
    ? dataUrlBytes(src)
    : new Uint8Array(await (await fetch(src)).arrayBuffer())
  const context = new OfflineAudioContext(2, 1, RATE)
  const buffer = await context.decodeAudioData(bytes.slice().buffer)
  return {
    sampleRate: buffer.sampleRate,
    channels: Array.from({ length: buffer.numberOfChannels }, (_, c) =>
      buffer.getChannelData(c).slice(),
    ),
  }
}

/** the sound track of `sounds` over `plan`, read in the browser; null when nothing could be read */
async function audioJob(
  sounds: PlannedSound[],
  plan: VideoPlan,
  codec: AudioJob['codec'],
  loudness: number | null,
  signal?: AbortSignal,
): Promise<{ job: AudioJob | null; skipped: string[] }> {
  const { renderSfx } = await import('@gladoffice/music-core/sfx')
  const { sources, skipped } = await readSources(sounds, {
    decode: decodeAudio,
    sfx: (id, rate) => renderSfx(id, rate),
    synth: async (s, rate) =>
      (await import('@gladoffice/audio-core/sound-clip')).renderSynthClip(s, rate),
    // a clip whose sound track the browser cannot decode is named in the notice
    hasSound: probeSound,
  })
  const playing = sounds.filter((s) => sources.has(sourceKey(s)))
  if (!playing.length) return { job: null, skipped }
  const job: AudioJob = {
    codec,
    sounds: playing,
    sources: [...sources],
    frames: framesIn(plan.duration),
  }
  // the true-peak limit, and the film's loudness when it has one (docs/spec/video.md, 4,
  // Loudness), before the encoder mixes
  return { job: await masterMix(job, loudness, signal), skipped }
}

/** the pictures a page's layers hand to a worker (moved, not copied) */
function transfers(page: CapturedPage): Transferable[] {
  const out: Transferable[] = []
  const add = (p: Picture | null | undefined) => {
    if (p?.image instanceof ImageBitmap) out.push(p.image)
  }
  add(page.backdrop)
  for (const l of page.layers) {
    add(l.picture)
    for (const p of l.boil?.values() ?? []) add(p)
    for (const p of l.tints?.values() ?? []) add(p)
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
  doc = drawableDocument(doc, t('Needs a newer GladOffice'))
  const plan = planVideo(doc, { pages: opts.pages, perPage: opts.perPage })
  if (!plan.pages.length) throw new Error('There are no pages to export')
  const size = outputSize(doc.width, doc.height, opts.resolution)
  // the Linux desktop app's OpenH264 from Cisco, for an MP4 WebCodecs cannot write (desktop.md)
  // (only for a size it can encode; a Cancel stops waiting for its download)
  const openh264 = nativeH264(size.width, size.height, hooks.signal)
  const env = {
    ...(await browserEncoders(size.width, size.height, opts.fps)),
    ...(openh264 ? { openh264 } : {}),
  }
  // an APNG or animated WebP: the browser writes each frame, our writer the file
  const choice: ExportChoice | null =
    opts.format === 'apng' || opts.format === 'webp'
      ? { kind: 'image', format: opts.format }
      : await chooseEncoder(opts.format, env)
  if (!choice) throw new VideoUnsupportedError()
  if (hooks.signal?.aborted) throw abortError()

  const notes = new Set<VideoNote>(plan.notes as VideoNote[])
  if ((choice.kind === 'webcodecs' || choice.kind === 'recorder') && choice.fallback)
    notes.add('fallback')
  // an MP4 written as WebM: no H.264 encoder even at 720p30 (what the Linux desktop app's
  // advice fixes), or one that refuses only this size or frame rate
  const why =
    opts.format === 'mp4' && choice.kind !== 'image'
      ? await mp4FallbackNote(opts.format, choice, env)
      : null
  if (why) notes.add(why)
  if (choice.kind === 'recorder') notes.add('recorder')
  const native = choice.kind === 'webcodecs' && !!choice.openh264
  if (choice.kind !== 'image') {
    const note = openH264Note(opts.format, choice, openh264?.state() ?? 'unknown')
    if (note) notes.add(note)
  }
  const simplified = simplifiedEffects(plan)
  if (simplified.length) notes.add('simplified')
  // an animated SVG without the SVG editor's metadata is drawn still (svg-editor.md)
  if (stillArtwork(plan.pages.map((p) => doc.pages[p.index]!))) notes.add('artwork-still')
  // the sound (docs/spec/video.md, 4): a GIF has none; a video has it when asked for
  // an animated image (GIF, APNG, WebP) has none: its sounds are looked at for the notice
  const still = opts.format === 'gif' || opts.format === 'apng' || opts.format === 'webp'
  const sounds = still || opts.sound ? planAudio(doc, plan) : []
  let audio: AudioJob | null = null
  let skipped: string[] = []
  if (sounds.length) {
    const codec = choice.kind === 'webcodecs' ? await chooseAudioCodec(choice.container, env) : null
    const note = choice.kind === 'image' ? 'image-no-sound' : soundNote(choice, codec)
    if (note) notes.add(note)
    else if (codec) {
      ;({ job: audio, skipped } = await audioJob(
        sounds,
        plan,
        codec,
        loudnessTarget(doc),
        hooks.signal,
      ))
      if (skipped.length) notes.add('sound-skipped')
      // MP4 sound is AAC where the browser encodes it (docs/spec/video.md, 4)
      if (audio && choice.kind === 'webcodecs' && choice.container === 'mp4' && codec !== 'aac')
        notes.add('opus-sound')
    }
  }
  if (hooks.signal?.aborted) throw abortError()

  const job: VideoJob = {
    plan,
    fps: opts.fps,
    width: size.width,
    height: size.height,
    placements: plan.pages.map((p) =>
      placementIn(size, doc.width, pageHeight(doc, doc.pages[p.index])),
    ),
    ...(audio ? { audio } : {}),
    ...(opts.quality ? { quality: opts.quality } : {}),
  }
  // the document's Info in the file (docs/format/README.md, In other formats)
  const tags = videoTags(doc.info)
  if (tags) job.tags = tags
  // the film post (docs/spec/motion/film-post.md): motion blur and the look
  const film = filmJob(filmOf(doc), opts.fps, {
    animatedImage: still,
    realtime: choice.kind === 'recorder',
  })
  if (film) job.film = film
  // the captions (docs/spec/video.md, 10): drawn over the frames, each pictured on its turn
  const spans = opts.captions ? captionSpans(doc, plan) : []
  // a stalled font request never holds a Cancel
  const measurer = spans.length
    ? await untilAborted(captionMeasurer(doc), hooks.signal).catch((error: unknown) => {
        throw hooks.signal?.aborted ? abortError() : error
      })
    : undefined
  if (spans.length) job.captions = spans
  // one page at a time, sharing the page-picture fonts; each kept until the frames let go
  const fonts = pictureFonts()
  const sessions = new Map<number, Promise<PageSession>>()
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work)
    queue = next.catch(() => undefined)
    return next
  }
  const session = (i: number): Promise<PageSession> => {
    let s = sessions.get(i)
    if (!s) {
      const planned = plan.pages[i]!
      const page = doc.pages[planned.index]!
      s = serial(() =>
        openPage(page, doc.width, pageHeight(doc, page), planned.timeline, {
          scale: job.placements[i]!.scale,
          number: planned.index + 1,
          fonts,
          clicks: planned.clicks,
          video: isVideo(doc),
          times: pageFrames(plan, i, opts.fps),
          // a deck's fly-through is drawn frame by frame under its fill-less pages (fly-through.ts); a
          // website page shows its first section's still (fly-through.md, 5)
          ...(plan.flyThrough
            ? { backdrop: true, reveal: plan.flyThrough.reveal?.[planned.stop!] }
            : { flyThrough: pageShot(doc, page, 'still') }),
        }),
      )
      sessions.set(i, s)
    }
    return s
  }
  const source: PageSource = {
    caption: (cue, read) => serial(() => captionPicture(doc, cue, size, measurer, fonts, read)),
    page: async (i) => (await session(i)).page,
    sample: (i, layer, local) => session(i).then((s) => serial(() => s.sample(layer, local))),
    artwork: (i, id, ms) => session(i).then((s) => s.artwork(id, ms)),
    ...(plan.flyThrough
      ? {
          flyThrough: (t: number, moving?: -1 | 1) =>
            serial(() =>
              flyThroughPicture(plan.flyThrough!, t, job.placements[0]!.scale, { moving, doc }),
            ),
        }
      : {}),
    release: (i) => {
      const s = sessions.get(i)
      sessions.delete(i)
      void s?.then((x) => x.close()).catch(() => undefined)
    },
  }
  const closeAll = () => {
    for (const i of [...sessions.keys()]) source.release(i)
  }

  const done = (out: { blob: Blob; ext: string }): VideoExportResult => ({
    ...out,
    notes: [...notes],
    simplified,
    skipped,
  })

  // a Cancel during the awaits above (the caption font) came before the frames listen for it
  if (hooks.signal?.aborted) throw abortError()
  // OpenH264 and MediaRecorder run on the page: a worker has no IPC to the app
  let release: (() => void) | null = null
  try {
    if (
      choice.kind !== 'recorder' &&
      !(choice.kind !== 'image' && runsOnPage(choice)) &&
      workerCanRun()
    ) {
      const fromWorker = await inWorker(job, choice, source, hooks, (n) =>
        notes.add(n as VideoNote),
      )
      if (fromWorker) return done(fromWorker)
    }
    if (native) release = await useOpenH264()
    return done(await onPage(job, choice, source, hooks, (n) => notes.add(n as VideoNote)))
  } finally {
    release?.()
    closeAll()
  }
}

const workerCanRun = () =>
  typeof Worker !== 'undefined' &&
  typeof OffscreenCanvas !== 'undefined' &&
  typeof OffscreenCanvas.prototype.getContext === 'function'

/** the frames on the page, yielding between them; MediaRecorder needs a page canvas */
async function onPage(
  job: VideoJob,
  choice: ExportChoice,
  source: PageSource,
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
  else if (choice.kind === 'image')
    sink = (await import('./animated-image')).animatedImageSink(canvas, choice.format, job.fps)
  else sink = await webCodecsSink(canvas, choice, job.fps, job.audio, job.quality, job.tags, note)
  try {
    await runFrames(job, source, canvas, sink, {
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
  choice: Exclude<ExportChoice, { kind: 'recorder' }>,
  source: PageSource,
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
    /** a picture the worker asked for, moved to it */
    const answer = (id: number, picture: Promise<Picture | null>) =>
      picture.then(
        (p) =>
          post(
            { type: 'sampled', id, picture: p },
            p?.image instanceof ImageBitmap ? [p.image] : [],
          ),
        (err) =>
          post({
            type: 'sampled',
            id,
            picture: null,
            message: err instanceof Error ? err.message : String(err),
          }),
      )
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const msg = e.data
      started = true
      if (msg.type === 'need')
        source.page(msg.index).then(
          (page) => post({ type: 'page', index: msg.index, page }, transfers(page)),
          (err) =>
            post({
              type: 'page-error',
              index: msg.index,
              message: err instanceof Error ? err.message : String(err),
            }),
        )
      else if (msg.type === 'sample') answer(msg.id, source.sample(msg.index, msg.layer, msg.local))
      else if (msg.type === 'artwork')
        answer(msg.id, source.artwork!(msg.index, msg.element, msg.ms))
      else if (msg.type === 'caption') answer(msg.id, source.caption!(msg.cue, msg.read))
      else if (msg.type === 'flyThrough') answer(msg.id, source.flyThrough!(msg.t, msg.moving))
      else if (msg.type === 'release') source.release(msg.index)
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
    // the sound's sources are copied, not moved: the page exports if the worker cannot
    post({ type: 'start', job, choice })
  })
}
