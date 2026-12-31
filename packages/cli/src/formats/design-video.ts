// SPDX-License-Identifier: Apache-2.0
/**
 * Video documents in `design` (docs/spec/video.md, 6): the size presets `design create
 * --kind video` takes, the timeline lines of `design read`, and the hints `design check`
 * adds: an element time outside its scene, clips past the video's end, a media clip past its
 * source's end, a long silent video.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { captionHints } from '@gladoffice/artboard/agent/video-captions'
import { pictureHeaderSize } from '@gladoffice/artboard/agent/critic'
import { clipsPastSource } from '@gladoffice/artboard/agent/video-clips'
import { resizePresets, sizeParam, turned } from '@gladoffice/artboard/data/presets'
import { isVideo, sceneLength, videoLength } from '@gladoffice/artboard/video/model'
import { sceneBlocks } from '@gladoffice/artboard/video/rows'
import { documentSounds } from '@gladoffice/artboard/sound/sounds'
import { tempoLookup } from '@gladoffice/artboard/video/beats'
import {
  MOTION_CHECK_IDS,
  motionCheck,
  type MotionMeasures,
} from '@gladoffice/artboard/video/motion-check'
import type { ArtboardDocument, CanvasElement } from '@gladoffice/artboard/types'
import type { IssueDraft } from '../check'
import { CliError, EXIT } from '../result'
import { musicLibraryDir } from '../resources'

/**
 * a video's size: one of the presets by its aspect in either orientation (16:9, 9:16, 1:1,
 * 4:5, 5:4, 4:3, 3:4, 21:9, 9:21), or WxH
 */
export function videoSize(spec: string): string {
  if (/^\d+x\d+$/i.test(spec)) return spec
  const presets = resizePresets('video')
  for (const orientation of ['landscape', 'portrait'] as const) {
    const hit = presets.find((p) => sizeParam(p, orientation) === spec)
    if (hit) {
      const { width, height } = turned(hit, orientation)
      return `${width}x${height}`
    }
  }
  const named = presets.flatMap((p) => {
    const both = [sizeParam(p, 'landscape'), sizeParam(p, 'portrait')]
    return both[0] === both[1] ? [both[0]] : both
  })
  throw new CliError(
    EXIT.usage,
    `--blank for a video is WxH or one of ${named.join(', ')}`,
    undefined,
    { reason: 'invalid_argument', suggestion: 'for example --kind video --blank 9:16' },
  )
}

/**
 * Where `render --time` looks (docs/spec/video.md, 6): a video's moment on its clock as a
 * scene and the ms into it; with a page, `time` is on that page's clock. Other kinds: the
 * first page, or the page given.
 */
export function frameAt(
  doc: Pick<ArtboardDocument, 'kind' | 'pages'>,
  time: number,
  page?: number,
): { index: number; local: number } {
  const refuse = (max: number) =>
    new CliError(
      EXIT.usage,
      `--time ${time} is outside 0-${max} ms`,
      { valid_range: [0, max] },
      { reason: 'out_of_range' },
    )
  if (!Number.isFinite(time) || time < 0) throw refuse(isVideo(doc) ? videoLength(doc) - 1 : 0)
  if (page !== undefined || !isVideo(doc)) {
    const index = page ?? 0
    if (isVideo(doc) && time >= sceneLength(doc.pages[index]!))
      throw refuse(sceneLength(doc.pages[index]!) - 1)
    return { index, local: time }
  }
  const block = sceneBlocks(doc).find((b) => time >= b.start && time < b.start + b.length)
  if (!block) throw refuse(Math.max(0, videoLength(doc) - 1))
  return { index: block.index, local: time - block.start }
}

/** the most frames one `render --every` or `--around` draws */
const MAX_FRAMES = 240

/**
 * The moments `render --every` and `--around` draw (docs/spec/video.md, 6, Frames over time):
 * on a video's clock, or with a page on that page's; a design that is not a video needs the
 * page. Refused above MAX_FRAMES.
 */
export function frameTimes(
  doc: Pick<ArtboardDocument, 'kind' | 'pages'>,
  frames: { every: number } | { around: number; step: number; span: number },
  page?: number,
): number[] {
  if (page === undefined && !isVideo(doc))
    throw new CliError(
      EXIT.usage,
      '--every and --around draw a video, or a page of a design with --page',
      undefined,
      { reason: 'invalid_argument', suggestion: 'add --page 1' },
    )
  const length = page === undefined ? videoLength(doc) : sceneLength(doc.pages[page]!)
  const step = 'every' in frames ? frames.every : frames.step
  const from = 'every' in frames ? 0 : Math.max(0, frames.around - frames.span / 2)
  const to = 'every' in frames ? length : Math.min(length, frames.around + frames.span / 2 + 1)
  const count = Math.max(0, Math.ceil((to - from) / step))
  if (count > MAX_FRAMES)
    throw new CliError(
      EXIT.usage,
      `that is ${count} frames; at most ${MAX_FRAMES} a call`,
      { frames: count, max: MAX_FRAMES },
      { reason: 'resource_limit', suggestion: 'take a longer step or a shorter span' },
    )
  return Array.from({ length: count }, (_, i) => Math.round(from + i * step)).filter(
    (t) => t < length,
  )
}

interface ElementRead {
  id: string
  type: string
  kind?: string
  start: number
  end: number
  clip?: { offset?: number; rate?: number; loop?: boolean; muted?: boolean }
  motions?: { id?: string; effect: string; start: number; duration?: number; until?: number }[]
}

interface VideoRead {
  length: number
  scenes: {
    page: number
    start?: number
    length: number
    hidden?: boolean
    transition?: { effect: string; duration: number }
    elements: ElementRead[]
  }[]
  audio: Record<string, { id: string; name: string; start: number; duration: number }[]>
  captions?: { cues: unknown[] }
}

/** the human lines of `design read` for a video: its length, the scenes with their elements' times, trims and motions, and the clips */
export function videoOutline(summary: { video?: unknown }): string[] {
  const v = summary.video as VideoRead | undefined
  if (!v) return []
  const s = (ms: number) => `${Math.round(ms) / 1000}s`
  const element = (el: ElementRead) => {
    const c = el.clip
    const clip = c
      ? [
          c.offset ? `trim ${s(c.offset)}` : '',
          c.rate ? `rate ${c.rate}` : '',
          c.loop ? 'loop' : '',
          c.muted ? 'muted' : '',
        ].filter(Boolean)
      : []
    const motions = (el.motions ?? []).map(
      (m) =>
        `${m.id ? `${m.id} ` : ''}${m.effect} ${m.until === undefined ? `${s(m.start)}+${s(m.duration ?? 0)}` : `${s(m.start)}-${s(m.until)}`}`,
    )
    return `      ${el.id} ${el.kind ?? el.type} ${s(el.start)}-${s(el.end)}${clip.length ? `, ${clip.join(', ')}` : ''}${motions.length ? `; ${motions.join(', ')}` : ''}`
  }
  return [
    `  video ${s(v.length)} (detail.video has every field)`,
    ...v.scenes.flatMap((sc) => [
      `    scene ${sc.page}: ${sc.hidden ? 'hidden' : `from ${s(sc.start ?? 0)}`}, ${s(sc.length)}, ${sc.elements.length} element(s)${sc.transition ? `, transition ${sc.transition.effect} ${s(sc.transition.duration)}` : ''}`,
      ...sc.elements.map(element),
    ]),
    ...Object.entries(v.audio).flatMap(([lane, clips]) =>
      clips.map((c) => `    ${lane} ${c.id} "${c.name}" from ${s(c.start)} for ${s(c.duration)}`),
    ),
    ...(v.captions
      ? [`    captions: ${v.captions.cues.length} cue(s) (detail.video.captions)`]
      : []),
  ]
}

/** a motion check's issue code: `motion_end_hold` for the check end-hold */
const motionCode = (check: string) => `motion_${check.replace(/-/g, '_')}`

/** Every issue code `design check` adds for a video (docs/spec/agent-connector.md, Op names and compatibility). */
export const VIDEO_ISSUE_CODES: readonly string[] = [
  'video_time',
  'video_clip',
  'video_audio',
  'video_caption',
  'video_caption_fast',
  'video_silent',
  'video_loudness',
  ...MOTION_CHECK_IDS.map(motionCode),
]

/** a video plays this long silent before check suggests sound */
const SILENT_HINT_MS = 10_000

/** what a video's timeline gets wrong, as `design check` findings */
export function videoHints(doc: ArtboardDocument): IssueDraft[] {
  if (!isVideo(doc)) return []
  const out: IssueDraft[] = []
  doc.pages.forEach((page, index) => {
    const scene = sceneLength(page)
    const walk = (els: CanvasElement[]) => {
      for (const el of els) {
        const start = el.time?.start ?? 0
        const end = el.time?.end ?? scene
        if (el.time && (start >= scene || end > scene))
          out.push({
            code: 'video_time',
            level: 'warning',
            path: `page ${index}`,
            message: `element ${el.id} shows from ${start} to ${end} ms but its scene lasts ${scene} ms`,
            ids: [el.id],
            fix: `setElementTime { id: "${el.id}", start, end } within 0-${scene}, or setSceneLength`,
          })
        if (el.type === 'group') walk(el.children)
      }
    }
    walk(page.elements)
    // a clip that plays past its source's end without loop holds its last frame, silent
    for (const c of clipsPastSource(page))
      out.push({
        code: 'video_clip',
        level: 'warning',
        path: `page ${index}`,
        message: `media ${c.id} shows for ${c.shows} ms but its source plays only ${c.plays} ms from its offset at its rate`,
        ids: [c.id],
        fix: `setSceneLength { page: ${index}, clip: "${c.id}" } to end the scene with it, setElementTime { id: "${c.id}", end } earlier, or setMediaClip { id: "${c.id}", loop: true }`,
      })
  })
  const length = videoLength(doc)
  for (const clip of doc.audio ?? [])
    if (clip.start + clip.duration > length)
      out.push({
        code: 'video_audio',
        level: 'warning',
        path: 'document',
        message: `audio clip ${clip.id} "${clip.name}" plays until ${clip.start + clip.duration} ms, past the video's end at ${length} ms`,
        fix: `setAudioClip { id: "${clip.id}", duration } of at most ${Math.max(1, length - clip.start)}`,
      })
  // captions (docs/spec/video.md, 10): past the end, or too fast to read
  for (const h of captionHints(doc, length))
    out.push(
      h.issue === 'past-end'
        ? {
            code: 'video_caption',
            level: 'warning',
            path: 'document',
            message: `caption ${h.id} shows past the video's end at ${length} ms`,
            fix: `setCaption { id: "${h.id}", end } of at most ${length}, or removeCaption`,
          }
        : {
            code: 'video_caption_fast',
            level: 'info',
            path: 'document',
            message: `caption ${h.id} asks for ${h.cps} characters a second (more than 25 is hard to read)`,
            fix: `setCaption { id: "${h.id}", end } later, or split its text`,
          },
    )
  // without setFilm loudness the limiter's ceiling is full scale, and a hot mix fails
  // verify-mp4's -1 dBTP; a video clip's own sound is unknown here, so only sure sound counts
  const sound =
    !!doc.audio?.length ||
    documentSounds(doc).size > 0 ||
    doc.pages.some((p) =>
      p.elements.some((el) => el.type === 'media' && el.kind === 'audio' && !el.clip?.muted),
    )
  if (sound && doc.film?.loudness === undefined)
    out.push({
      code: 'video_loudness',
      level: 'warning',
      path: 'document',
      message:
        "the export's mix is not normalised: its true peak may pass -1 dBTP, which fails delivery (verify-mp4), and its loudness is left as it is (the platforms play -16 to -14 LUFS)",
      fix: 'setFilm { loudness: -14 }',
    })
  const media = doc.pages.some((p) => p.elements.some((el) => el.type === 'media'))
  if (length > SILENT_HINT_MS && !doc.audio?.length && !documentSounds(doc).size && !media)
    out.push({
      code: 'video_silent',
      level: 'info',
      path: 'document',
      message: `the video lasts ${Math.round(length / 1000)} s without any sound`,
      fix: 'addAudioClip a music library piece (lane music) or a built-in sound, if the user wants sound',
    })
  return out
}

/**
 * the music library's tempos, when the library is on disk (a checkout, or GLADOFFICE_MUSIC_LIBRARY; a check downloads nothing),
 * the shards' pieces too (docs/spec/music-library.md, Served files, `video/`)
 */
function libraryTempos(env: NodeJS.ProcessEnv) {
  const dir = musicLibraryDir(env)
  const file = dir ? join(dir, 'catalog.json') : null
  if (!dir || !file || !existsSync(file)) return undefined
  type Catalog = { pieces: []; shards?: { path: string }[] }
  try {
    const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Catalog
    const main = read(file)
    const shards = (main.shards ?? []).map((s) => read(join(dir, s.path, 'catalog.json')))
    return tempoLookup([main, ...shards].flatMap((catalog) => catalog.pieces))
  } catch {
    return undefined
  }
}

const sec = (ms: number) => `${(ms / 1000).toFixed(2)} s`

/**
 * A video's motion findings as `design check` issues (docs/spec/motion/checker.md, Wiring):
 * `motion_<check>` (the check's id in snake_case), a fail as a warning and a warning as info, the scene as the path.
 */
export function motionHints(
  doc: ArtboardDocument,
  env: NodeJS.ProcessEnv,
): { issues: IssueDraft[]; measures?: MotionMeasures } {
  if (!isVideo(doc)) return { issues: [] }
  const tempo = libraryTempos(env)
  const { findings, measures } = motionCheck(doc, {
    ...(tempo ? { tempo } : {}),
    pictureSize: pictureHeaderSize,
  })
  const issues = findings.map((f): IssueDraft => ({
    code: motionCode(f.check),
    level: f.level === 'fail' ? 'warning' : 'info',
    path: f.scene === undefined ? 'document' : `page ${f.scene}`,
    message: `${f.level === 'fail' ? 'motion fail' : 'motion'}${f.time === undefined ? '' : ` at ${sec(f.time)}`}: ${f.message}`,
    ...(f.ids ? { ids: f.ids } : {}),
    ...(f.fix ? { fix: f.fix } : {}),
  }))
  return { issues, measures }
}
