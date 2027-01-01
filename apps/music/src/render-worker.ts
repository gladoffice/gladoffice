// SPDX-License-Identifier: Apache-2.0
/**
 * The music editor's render Worker (docs/spec/music.md, Transport): keeps a
 * `MusicRenderer`, so an edit renders only the track × bar segments it changed. A render
 * that has to build much (a score just opened, an instrument changed) runs progressively:
 * chunks in time order from where playback wants to be, so sound can start after the
 * first one, then the exact render from the start.
 */
// the engine alone, without the op and file schemas (zod)
import {
  MusicRenderer,
  type ProgressiveRender,
  type RenderChunk,
  type ScorePlan,
} from '@gladoffice/music-core/engine'
import { loadDataFor, setDataSource } from '@gladoffice/music-core/data'
import type { MusicDoc, Track } from '@gladoffice/music-core'
import type { StemPart } from '@gladoffice/music-core/stem-files'
import { wholePercents } from '@gladoffice/platform/worker-task'
import type { ScoreSound } from '@gladoffice/audio-core/score-sound'

// the data files voices need (spectral models, body responses): hashed static assets,
// fetched only when a score uses them
const DATA = import.meta.glob<string>('../../../packages/music-core/models/*', {
  query: '?url',
  import: 'default',
})
setDataSource(async (file) => {
  const url = Object.entries(DATA).find(([path]) => path.endsWith(`/${file}`))?.[1]
  if (!url) throw new Error(`no data file "${file}"`)
  const response = await fetch(await url())
  if (!response.ok) throw new Error(`data file "${file}": HTTP ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
})

export interface RenderRequest {
  type?: 'render'
  id: number
  doc: MusicDoc
  /** seconds: where playback wants sound first (default the start) */
  from?: number
  /** the finished render the page holds: an edit sends only what changed since */
  have?: number
}
/** Fetch the data files of these tracks' presets now, before any render needs them. */
export interface PreloadRequest {
  type: 'preload'
  tracks: { instrument: Pick<Track['instrument'], 'preset'> }[]
}
/** Render `id` from `from` seconds next (playback moved there). */
export interface SeekRequest {
  type: 'seek'
  id: number
  from: number
}
/**
 * Render one stem (docs/spec/music/synthesizer.md, Stems), in a Worker of its own that ends with
 * it (`runWorkerTask`): it answers `{progress}`, then a `StemReply`.
 */
export interface StemRequest {
  type: 'stem'
  doc: MusicDoc
  index: number
  muted: boolean
  lossy: boolean
}
export type StemReply = { stem: StemPart | null }
/** Measure the finished render `id` of `doc` (synthesizer.md, Sound measurements). */
export interface MeasureRequest {
  type: 'measure'
  id: number
  doc: MusicDoc
}
export type WorkerRequest =
  RenderRequest | PreloadRequest | SeekRequest | StemRequest | MeasureRequest

export type RenderReply =
  | { id: number; error: string }
  | { id: number; kind: 'sound'; sound: ScoreSound | string }
  /** the whole render at once (the page renders without a Worker) */
  | {
      id: number
      kind?: 'full'
      left: Float32Array
      right: Float32Array
      sampleRate: number
      ms: number
      rendered: number
    }
  /** an edit: what changed in the render the page has */
  | { id: number; kind: 'patch'; parts: RenderChunk[]; ms: number; rendered: number }
  /** a progressive render starts: `length` samples, a `long` piece or not; chunks follow */
  | { id: number; kind: 'begin'; length: number; sampleRate: number; long: boolean }
  /**
   * samples from `from`; `exact` ones are not rendered again. They equal the full render, except
   * in a long piece, where they may match it to −90 dB, as the others do
   */
  | {
      id: number
      kind: 'chunk'
      from: number
      left: Float32Array
      right: Float32Array
      exact: boolean
    }
  /** every sample has been sent, none to be rendered again */
  | { id: number; kind: 'done'; ms: number; rendered: number }

/** Seconds rendered at once for an edit, warm-ups counted; more goes progressive. */
const PATCH_SECONDS = 60
/** The first chunk's length, doubling up to the longest. */
const FIRST_CHUNK_SECONDS = 1
const LONGEST_CHUNK_SECONDS = 8

const renderer = new MusicRenderer()
let latest = 0
/** finished renders the page may hold, by id */
const finished = new Map<number, ScorePlan>()

interface Job {
  id: number
  plan: ScorePlan
  began: number
  /** the exact render from the start, which waits while there is a detour */
  main: ProgressiveRender
  /** from where playback wants sound first */
  detour: ProgressiveRender | null
  /** where the main render may end: a long piece has the rest from a detour */
  until: number
  chunk: number
  /** segments rendered in detours that are over */
  rendered: number
  /** a seek waiting to be taken up before the next chunk, in samples */
  seek: number | null
}
let job: Job | null = null
let pumping = false

const fail = (id: number, error: unknown) =>
  postMessage({
    id,
    error: error instanceof Error ? error.message : String(error),
  } satisfies RenderReply)

function endDetour(current: Job): void {
  current.rendered += current.detour?.rendered ?? 0
  current.detour = null
}

/** Render from `from` samples next, unless what there is covers it. */
function seekJob(current: Job, from: number): void {
  const { main, detour, plan, until } = current
  if (from >= until || (detour && detour.start <= from && from <= detour.position)) return
  endDetour(current)
  // within a warm-up of its place, the main render is there as soon
  if (from > main.position + plan.settle) current.detour = renderer.progressive(plan, from, until)
  current.chunk = FIRST_CHUNK_SECONDS * renderer.sampleRate
}

async function pump(): Promise<void> {
  if (pumping) return
  pumping = true
  try {
    while (job) {
      const current = job
      try {
        if (current.seek !== null) {
          seekJob(current, current.seek)
          current.seek = null
        }
        const { main, detour, until } = current
        const left = until - main.position
        const chunk = detour
          ? detour.next(current.chunk)
          : left > 0 && main.next(Math.min(current.chunk, left))
        if (chunk) {
          current.chunk = Math.min(current.chunk * 2, LONGEST_CHUNK_SECONDS * renderer.sampleRate)
          postMessage(
            {
              id: current.id,
              kind: 'chunk',
              from: chunk.from,
              left: chunk.left,
              right: chunk.right,
              exact: !detour || current.plan.long,
            } satisfies RenderReply,
            { transfer: [chunk.left.buffer, chunk.right.buffer] },
          )
        } else if (detour) {
          // the main render makes these samples again, exactly; not those of a long piece, as
          // its segments are no longer held and would take minutes again
          if (current.plan.long) current.until = detour.start
          endDetour(current)
        } else {
          job = null
          finished.set(current.id, current.plan)
          postMessage({
            id: current.id,
            kind: 'done',
            ms: performance.now() - current.began,
            rendered: current.rendered + main.rendered,
          } satisfies RenderReply)
        }
      } catch (error) {
        if (job === current) {
          job = null
          fail(current.id, error)
        }
      }
      // let newer requests in between chunks
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  } finally {
    pumping = false
  }
}

async function render(request: RenderRequest): Promise<void> {
  const began = performance.now()
  try {
    await loadDataFor(request.doc)
    if (request.id !== latest) return
    const sr = renderer.sampleRate
    const plan = renderer.plan(request.doc)
    for (const id of finished.keys()) if (id !== request.have) finished.delete(id)
    const before = finished.get(request.have ?? 0)
    const spans = before && renderer.changes(before, plan)
    const work = spans?.reduce((sum, [from, to]) => sum + plan.settle + to - from, 0)
    if (spans && work! <= PATCH_SECONDS * sr) {
      const passes = spans.map(([from, to]) => renderer.progressive(plan, from, to))
      const parts: RenderChunk[] = []
      // in steps, as what sounds in one is held until its end
      for (const pass of passes)
        for (let part; (part = pass.next(LONGEST_CHUNK_SECONDS * sr));) parts.push(part)
      finished.set(request.id, plan)
      postMessage(
        {
          id: request.id,
          kind: 'patch',
          parts,
          ms: performance.now() - began,
          rendered: passes.reduce((sum, pass) => sum + pass.rendered, 0),
        } satisfies RenderReply,
        { transfer: parts.flatMap(({ left, right }) => [left.buffer, right.buffer]) },
      )
      return
    }
    postMessage({
      id: request.id,
      kind: 'begin',
      length: plan.length,
      sampleRate: sr,
      long: plan.long,
    } satisfies RenderReply)
    job = {
      id: request.id,
      plan,
      began,
      main: renderer.progressive(plan),
      detour: null,
      until: plan.length,
      chunk: FIRST_CHUNK_SECONDS * sr,
      rendered: 0,
      seek: Math.round((request.from ?? 0) * sr),
    }
    void pump()
  } catch (error) {
    if (request.id === latest) {
      job = null
      fail(request.id, error)
    }
  }
}

async function renderStem({ doc, index, muted, lossy }: StemRequest): Promise<void> {
  try {
    const [{ scoreStems, stemPeak }] = await Promise.all([
      import('@gladoffice/music-core/stems'),
      loadDataFor(doc),
    ])
    const stems = scoreStems(doc, { muted })
    const track = stems.tracks[index]
    const count = stems.tracks.length
    if (!track) return postMessage({ stem: null } satisfies StemReply)
    const stem = stems.render(
      index,
      // of all the stems: only here is their number known before the first is rendered
      wholePercents((share) => postMessage({ progress: (index + share) / count })),
    )
    postMessage(
      {
        stem: { ...stem, id: track.id, count, peak: stemPeak(stem, lossy) },
      } satisfies StemReply,
      { transfer: [stem.left.buffer, stem.right.buffer] },
    )
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}

/** Only what the renderer no longer holds is rendered again; a string is why it ended. */
async function measure({ id, doc }: MeasureRequest): Promise<void> {
  const pause = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (latest !== id) throw new Error('The score changed while it was measured. Try again.')
  }
  let sound: ScoreSound | string
  try {
    const { measureScore } = await import('@gladoffice/audio-core/score-sound')
    await pause()
    sound = await measureScore(renderer, doc, pause)
  } catch (error) {
    sound = error instanceof Error ? error.message : String(error)
  }
  postMessage({ id, kind: 'sound', sound } satisfies RenderReply)
}

addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const request = event.data
  if (request.type === 'stem') return void renderStem(request)
  if (request.type === 'measure') return void measure(request)
  if (request.type === 'preload') {
    // a failed preload is reported by the render that needs the file
    loadDataFor({ tracks: request.tracks as Track[] }).catch(() => {})
    return
  }
  if (request.type === 'seek') {
    if (job?.id === request.id) job.seek = Math.round(request.from * renderer.sampleRate)
    return
  }
  // only the latest render matters: older ones are dropped
  if (request.id < latest) return
  latest = request.id
  job = null
  void render(request)
})
