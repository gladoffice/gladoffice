// SPDX-License-Identifier: Apache-2.0
// The frame loop of a video export (docs/spec/editors.md, Video and animated GIF export):
// for each frame time, the pages it needs (asked for one page ahead, let go once passed),
// the scene from the sampler, the clips' pictures, the drawing and the encoder. The same
// loop runs in the worker and, where a worker cannot, on the page.
import type { CapturedPage } from './layers'
import {
  SMALL,
  drawFrame,
  type Ctx2D,
  type DrawnPage,
  type Picture,
  type Placement,
  type Scratch,
} from './draw'
import { frameCount, frameTime, videoAt, type VideoPlan } from './plan'
import { frameScene, type PageInput } from './scene'
import type { FilterPass } from './canvas-filters'
import type { FrameSink } from './encoder'
import type { VideoTags } from './tags'
import type { AudioJob } from './audio-mix'
import { captionFrames, drawCaption, type CaptionSpan } from './caption-frames'
import { yieldToMain } from '@gladoffice/platform/yield-to-main'
import { model3dReader } from './model3d'
import { livingReader } from './living'
import { lightFieldReader } from '../../lightfield/clip'
import { blurScene, type BlurOptions } from './blur'
import { drawLook, gradedCanvas, grainTile } from './look'
import { grainCell, type Bloom, type Film } from '../../video/film'
import type { VideoQuality } from '@gladoffice/platform/export-settings'
import { flyThroughPlanes } from './fly-through'

export interface VideoJob {
  plan: VideoPlan
  fps: number
  /** output px */
  width: number
  height: number
  /** each planned page's placement in the frame */
  placements: Placement[]
  /** the sound track (docs/spec/video.md, 4); absent: a video without sound */
  audio?: AudioJob
  /** captions burned in over the scenes (docs/spec/video.md, 10), on the export's clock */
  captions?: CaptionSpan[]
  /**
   * the film post (docs/spec/motion/film-post.md): motion blur, the look over every
   * frame (`grain` false: without its grain) and the bloom (11.8)
   */
  film?: { blur?: BlurOptions; look?: Film; grain?: boolean; bloom?: Bloom }
  /** the encoder's quality (the media library's preset); absent: high */
  quality?: VideoQuality
  /** the document's Info as an MP4's tags (tags.ts) */
  tags?: VideoTags
}

/** where pages come from: rendered on the page's main thread, kept until released */
export interface PageSource {
  page(planIndex: number): Promise<CapturedPage>
  /**
   * a sampled layer of a page as the player shows it `local` ms into the page, a layer's
   * text laid out from its glyphs then (LayerMeta.glyphs), or its deep picture from then on
   * (LayerMeta.deep)
   */
  sample(planIndex: number, layer: number, local: number): Promise<Picture | null>
  release(planIndex: number): void
  /** a caption's picture over the whole frame, output px (docs/spec/video.md, 10) */
  caption?(cue: number, read?: number): Promise<Picture | null>
  /** an SVG editor picture `id` drawn at `ms` on its own clock (docs/spec/svg-editor.md) */
  artwork?(planIndex: number, id: string, ms: number): Promise<Picture | null>
  /**
   * a deck's fly-through at driver `t` over the page's frame, drawn moving the way `moving` goes
   * in a move (fly-through-picture.ts `flyThroughPicture`)
   */
  flyThrough?(t: number, moving?: -1 | 1): Promise<Picture | null>
}

/** a playing clip's frames by time (Mediabunny's decoder), or none when it cannot decode */
interface ClipReader {
  frame(seconds: number): Promise<(CanvasImageSource & { width: number; height: number }) | null>
  close(): void
}

/** a clip's frames, decoded with WebCodecs through Mediabunny; null when it cannot be */
export async function clipReader(blob: Blob, loop: boolean): Promise<ClipReader | null> {
  let input: { dispose(): void } | null = null
  try {
    // the clips Insert › Video takes: mp4, webm, mov
    const { BlobSource, CanvasSink, Input, MATROSKA, MP4, QTFF, WEBM } = await import('./media')
    const source = new Input({ source: new BlobSource(blob), formats: [MP4, QTFF, WEBM, MATROSKA] })
    input = source
    const track = await source.getPrimaryVideoTrack()
    // a clip that cannot be read lets its input go (the export shows its poster)
    if (!track || !(await track.canDecode())) {
      source.dispose()
      return null
    }
    const duration = await track.computeDuration()
    const sink = new CanvasSink(track, { poolSize: 2 })
    type Wrapped = { canvas: HTMLCanvasElement | OffscreenCanvas; timestamp: number }
    let iter: AsyncGenerator<Wrapped> | null = null
    let current: Wrapped | null = null
    let next: Wrapped | null = null
    const restart = async (s: number) => {
      await iter?.return(undefined)
      iter = sink.canvases(s)
      current = (await iter.next()).value ?? null
      next = (await iter.next()).value ?? null
    }
    return {
      async frame(seconds) {
        const end = Math.max(0, duration - 1e-3)
        const s = loop && duration > 0 ? seconds % duration : Math.min(seconds, end)
        // forwards in small steps: decode on; backwards or a jump: seek
        if (!current || s < current.timestamp || s > current.timestamp + 2) await restart(s)
        while (next && next.timestamp <= s + 1e-6) {
          current = next
          next = (await iter!.next()).value ?? null
        }
        return current?.canvas ?? null
      },
      close() {
        void iter?.return(undefined)
        source.dispose()
      },
    }
  } catch {
    input?.dispose()
    return null
  }
}

/** the bytes of artwork frames kept for reuse: a loop's moments are drawn once */
const ARTWORK_KEEP = 256 * 1024 * 1024

/**
 * An SVG editor picture's frames by the seconds on its clock (looping every `duration` ms,
 * else holding its last moment), each moment drawn on the page by `draw` (the worker cannot
 * decode SVG); a moment already drawn is reused while the frames kept fit ARTWORK_KEEP.
 */
export function artworkReader(
  duration: number,
  loop: boolean,
  draw: (ms: number) => Promise<Picture | null>,
): ClipReader {
  type Frame = CanvasImageSource & { width: number; height: number }
  const kept = new Map<number, Frame | null>()
  let bytes = 0
  /** the last frame not kept, let go when the next one comes */
  let spare: Frame | null = null
  return {
    async frame(seconds) {
      const ms = seconds * 1000
      // a code element (no end) gets the frame's moment as the page clock has it: rounded to
      // 0.01 ms, frame 1 at 30 fps reached it as 33.33 ms, before the frame's start, and a
      // script counting Math.floor(t * 30) drew frame 0 twice
      let at =
        duration === Infinity
          ? ms
          : duration > 0
            ? Math.round((loop ? ms % duration : Math.min(ms, duration)) * 100) / 100
            : 0
      if (loop && at >= duration) at = 0
      if (kept.has(at)) return kept.get(at)!
      const image = ((await draw(at))?.image ?? null) as Frame | null
      close(spare ?? undefined)
      spare = null
      const size = image ? image.width * image.height * 4 : 0
      if (bytes + size <= ARTWORK_KEEP) {
        kept.set(at, image)
        bytes += size
      } else spare = image
      return image
    },
    close() {
      for (const image of kept.values()) close(image ?? undefined)
      close(spare ?? undefined)
      kept.clear()
    },
  }
}

interface RunHooks {
  onProgress(done: number, total: number): void
  signal?: AbortSignal
  /**
   * a note for the export notice (`poster`: a clip showed its poster; `artwork-still`: an
   * SVG editor picture could not be drawn at its clock and shows still; `living-still`: a
   * living picture shows its still, without WebGL; `no-filters`: a canvas filter was not drawn)
   */
  onNote?(note: string): void
  /** on the page: give the browser a moment between frames */
  yieldEvery?: number
}

/** a canvas of the frame's size, on the page or in a worker */
export function makeCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}

/**
 * The 2D context of `canvas`. WebKit has no canvas filters (Safari 26) and takes one silently:
 * there `pass` (canvas-filters.ts) draws each picture that has one, and where it cannot,
 * `missed` is called and the picture is drawn without. Only pictures: no path has a filter.
 */
export function contextOf(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  missed: () => void,
  pass?: FilterPass | null,
): Ctx2D {
  const ctx = canvas.getContext('2d') as Ctx2D
  if (!ctx || 'filter' in ctx) return ctx
  const native = ctx as CanvasRenderingContext2D
  const { save, restore, drawImage } = native
  let filter = 'none'
  const saved: string[] = []
  return Object.defineProperties(native, {
    filter: { get: () => filter, set: (v: string) => void (filter = v || 'none') },
    save: {
      value: () => {
        saved.push(filter)
        save.call(native)
      },
    },
    restore: {
      value: () => {
        filter = saved.pop() ?? filter
        restore.call(native)
      },
    },
    drawImage: {
      value: (...args: Parameters<FilterPass>[2]) => {
        if (filter !== 'none') {
          if (pass?.(native, filter, args)) return
          missed()
        }
        ;(drawImage as (...a: typeof args) => void).apply(native, args)
      },
    },
  })
}

/** whether filters can be drawn here, by the browser or through WebGL2 (a worker may lack both) */
export function filtersHere(): boolean {
  const ctx = makeCanvas(1, 1).getContext('2d')
  return !ctx || 'filter' in ctx || !!makeCanvas(1, 1).getContext('webgl2')
}

/** Every frame of `job` drawn on `canvas` and handed to `sink`. */
export async function runFrames(
  job: VideoJob,
  source: PageSource,
  canvas: HTMLCanvasElement | OffscreenCanvas,
  sink: FrameSink,
  hooks: RunHooks,
): Promise<void> {
  const missed = () => hooks.onNote?.('no-filters')
  const bare = !('filter' in (canvas.getContext('2d') ?? { filter: '' }))
  const filters = bare ? (await import('./canvas-filters')).filterPass(makeCanvas) : null
  const ctx = contextOf(canvas, missed, filters)
  /** canvases for the code of light fields and living pictures, which asks them for a context */
  const filtering = bare
    ? (w: number, h: number) => {
        const c = makeCanvas(w, h)
        const g = contextOf(c, missed, filters)
        // WebKit may hand out another wrapper of the context, without what was put on this one
        return Object.assign(c, { getContext: () => g }) as typeof c
      }
    : undefined
  const scratches = new Map<string, { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: Ctx2D }>()
  const scratch: Scratch = (name, w = 0, h = 0) => {
    let s = scratches.get(name)
    if (!s) {
      const small = name.endsWith('-small') || name.startsWith('group-')
      const c = small ? makeCanvas(SMALL, SMALL) : makeCanvas(job.width, job.height)
      s = { canvas: c, ctx: contextOf(c, missed, filters) }
      scratches.set(name, s)
    }
    // in steps: a group that grows would have a new canvas every frame
    if (s.canvas.width < w) s.canvas.width = Math.ceil(w / 128) * 128
    if (s.canvas.height < h) s.canvas.height = Math.ceil(h / 128) * 128
    return s
  }
  type Loaded = {
    drawn: DrawnPage
    input: PageInput
    readers: Map<string, ClipReader | null>
    /** the moment each sampled layer's picture shows */
    sampledAt: Map<number, number>
  }
  const loading = new Map<number, Promise<Loaded>>()
  const loaded = new Map<number, Loaded>()
  const load = (i: number) => {
    let p = loading.get(i)
    if (!p) {
      p = source.page(i).then(async (captured) => {
        const readers = new Map<string, ClipReader | null>()
        for (const c of captured.clips)
          readers.set(
            c.id,
            c.artwork
              ? source.artwork
                ? artworkReader(c.artwork.duration, c.loop, (ms) => source.artwork!(i, c.id, ms))
                : null
              : c.living
                ? // here (the worker's OffscreenCanvas) when WebGL works, else on the page;
                  // a bounded loop holds its end, its still (living.ts `livingClock`)
                  ((await livingReader(c.living, filtering)) ??
                  (source.artwork
                    ? artworkReader(
                        c.living.plan.d * (c.living.plan.r || 1),
                        !c.living.plan.r,
                        (ms) => source.artwork!(i, c.id, ms),
                      )
                    : null))
                : c.model3d
                  ? await model3dReader(c.blob, c.model3d)
                  : c.lightfield
                    ? lightFieldReader(c.lightfield, filtering)
                    : await clipReader(c.blob, c.loop),
          )
        const page: Loaded = {
          drawn: {
            meta: captured.meta,
            layers: captured.layers,
            ...(captured.backdrop ? { backdrop: captured.backdrop } : {}),
            placement: job.placements[i]!,
            clips: new Map(),
            samples: new Map(),
          },
          input: { meta: captured.meta },
          readers,
          sampledAt: new Map(),
        }
        loaded.set(i, page)
        return page
      })
      loading.set(i, p)
    }
    return p
  }
  const release = (i: number) => {
    const page = loaded.get(i)
    if (!page) return
    for (const l of page.drawn.layers) {
      close(l.picture?.image)
      for (const p of l.boil?.values() ?? []) close(p.image)
      for (const p of l.tints?.values() ?? []) close(p.image)
    }
    for (const p of page.drawn.samples?.values() ?? []) close(p?.image)
    close(page.drawn.backdrop?.image)
    for (const r of page.readers.values()) r?.close()
    loaded.delete(i)
    loading.delete(i)
    source.release(i)
  }

  const captions =
    job.captions?.length && source.caption
      ? captionFrames(job.captions, (cue, read) => source.caption!(cue, read))
      : null
  const total = frameCount(job.plan, job.fps)
  const film = job.film
  const tile =
    film?.look && film.grain && film.look.grain > 0
      ? grainTile(grainCell(Math.min(job.width, job.height)))
      : null
  // a deck's fly-through (fly-through.ts): its kind's planes, and its picture at the frame's t, kept
  // while t stays (a slide at rest)
  const planes = job.plan.flyThrough ? await flyThroughPlanes(job.plan.flyThrough) : undefined
  let flyThrough = null as { t: number; moving?: -1 | 1; picture: Picture | null } | null
  // the bloom's code loads only for a film with bloom (11.8)
  const level = (w: number, h: number) => {
    const c = makeCanvas(w, h)
    return { canvas: c, g: contextOf(c, missed, filters) }
  }
  const bloom = film?.bloom ? (await import('./bloom')).bloomPass(level) : null
  /** the scene at `s` ms (inside the video), or null while one of its pages is not loaded */
  const sceneAt = (s: number) => {
    const inside = Math.min(Math.max(0, s), job.plan.duration - 0.001)
    const at = videoAt(job.plan, inside)
    if (!loaded.has(at.current) || (at.previous && !loaded.has(at.previous.index))) return null
    return frameScene(job.plan, inside, (i) => loaded.get(i)!.input, 1000 / job.fps, planes)
  }
  const blurLayers = {
    rect: (i: number, layer: number) => loaded.get(i)?.drawn.meta.layers[layer]?.rect,
    still: (i: number, layer: number) => !!loaded.get(i)?.drawn.meta.layers[layer]?.still,
    scale: (i: number) => job.placements[i]!.scale,
    size: (i: number): [number, number] => {
      const meta = loaded.get(i)?.drawn.meta
      return meta ? [meta.width, meta.height] : [0, 0]
    },
  }
  let since = performance.now()
  try {
    for (let n = 0; n < total; n++) {
      if (hooks.signal?.aborted) throw new DOMException('Export cancelled', 'AbortError')
      const t = frameTime(n, job.fps)
      const at = videoAt(job.plan, t, 1000 / job.fps)
      const first = at.previous?.index ?? at.current
      for (const i of [...loaded.keys()]) if (i < first) release(i)
      await load(at.current)
      if (at.previous) await load(at.previous.index)
      // the next page renders while this one encodes
      if (at.current + 1 < job.plan.pages.length) void load(at.current + 1).catch(() => undefined)

      const scene = frameScene(job.plan, t, (i) => loaded.get(i)!.input, 1000 / job.fps, planes)
      const under = scene[0]?.under
      if (
        under &&
        source.flyThrough &&
        (flyThrough?.t !== under.t || flyThrough.moving !== under.moving)
      ) {
        close(flyThrough?.picture?.image)
        const { t, moving } = under
        flyThrough = { t, moving, picture: await source.flyThrough(t, moving) }
      }
      if (film?.blur) blurScene(scene, t, film.blur, sceneAt, blurLayers)
      for (const draw of scene) {
        const page = loaded.get(draw.page)!
        page.drawn.clips!.clear()
        for (const op of draw.over ? [...draw.ops, ...draw.over] : draw.ops) {
          // a sampled or deep layer, or text laid out from its glyphs: once for each moment
          const moment = op.sample ?? op.glyphs ?? op.deep
          if (moment !== undefined && page.sampledAt.get(op.layer) !== moment) {
            close(page.drawn.samples!.get(op.layer)?.image)
            page.drawn.samples!.set(op.layer, await source.sample(draw.page, op.layer, moment))
            page.sampledAt.set(op.layer, moment)
          }
          const layer = page.drawn.meta.layers[op.layer]
          const id = layer?.media
          if (op.clip === undefined || !id) continue
          const reader = page.readers.get(id)
          const frame = reader ? await reader.frame(op.clip) : null
          if (!frame)
            hooks.onNote?.(
              layer.living
                ? 'living-still'
                : layer.code
                  ? 'code-not-run'
                  : layer.artwork
                    ? 'artwork-still'
                    : 'poster',
            )
          page.drawn.clips!.set(id, frame)
        }
      }
      // with a grade the frame is drawn aside and comes onto the frame through it (look.ts)
      const graded = gradedCanvas(film?.look, scratch)
      drawFrame(
        graded?.ctx ?? ctx,
        scene,
        (i) => loaded.get(i)!.drawn,
        scratch,
        flyThrough?.picture,
      )
      // the bloom before the grade, so the grade takes the glow too (11.8)
      if (bloom) bloom(graded?.ctx ?? ctx, film!.bloom!, t)
      if (film?.look) drawLook(ctx, film.look, n, tile, graded?.canvas)
      const caption = await captions?.at(t)
      if (caption) drawCaption(ctx, caption)
      await sink.add(n)
      hooks.onProgress(n + 1, total)
      if (hooks.yieldEvery && performance.now() - since > hooks.yieldEvery) {
        await yieldToMain()
        since = performance.now()
      }
    }
  } finally {
    captions?.close()
    close(flyThrough?.picture?.image)
    for (const i of [...loaded.keys()]) release(i)
    // pages still on their way are let go when they arrive
    for (const [i, p] of loading) void p.then(() => release(i)).catch(() => undefined)
  }
}

function close(image: CanvasImageSource | undefined) {
  if (image && typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close()
}
