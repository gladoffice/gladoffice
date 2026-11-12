// SPDX-License-Identifier: Apache-2.0
/**
 * Video documents in `design` (docs/spec/video.md, 6): the size presets `design create
 * --kind video` takes, the timeline lines of `design read`, and the hints `design check`
 * adds: an element time outside its scene, clips past the video's end, a media clip past its
 * source's end, a long silent video.
 */
import { captionHints } from '../../../artboard/src/agent/video-captions'
import { clipsPastSource } from '../../../artboard/src/agent/video-clips'
import { resizePresets } from '../../../artboard/src/data/presets'
import { isVideo, sceneLength, videoLength } from '../../../artboard/src/video/model'
import { sceneBlocks } from '../../../artboard/src/video/rows'
import { documentSounds } from '../../../artboard/src/sound/sounds'
import type { ArtboardDocument, CanvasElement } from '../../../artboard/src/types'
import type { IssueDraft } from '../check'
import { CliError, EXIT } from '../result'

/** a video's size: one of the presets by its aspect (16:9, 9:16, 1:1, 4:5, 4:3, 21:9), or WxH */
export function videoSize(spec: string): string {
  if (/^\d+x\d+$/i.test(spec)) return spec
  const presets = resizePresets('video')
  const hit = presets.find((p) => p.name === `Video ${spec}`)
  if (hit) return `${hit.width}x${hit.height}`
  throw new CliError(
    EXIT.usage,
    `--blank for a video is WxH or one of ${presets.map((p) => p.name.slice(6)).join(', ')}`,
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

interface VideoRead {
  length: number
  scenes: { page: number; start?: number; length: number; hidden?: boolean; elements: unknown[] }[]
  audio: Record<string, { id: string; name: string; start: number; duration: number }[]>
  captions?: { cues: unknown[] }
}

/** the human lines of `design read` for a video: its length, the scenes and the clips */
export function videoOutline(summary: { video?: unknown }): string[] {
  const v = summary.video as VideoRead | undefined
  if (!v) return []
  const s = (ms: number) => `${Math.round(ms) / 1000}s`
  return [
    `  video ${s(v.length)} (detail.video has element times and motions)`,
    ...v.scenes.map(
      (sc) =>
        `    scene ${sc.page}: ${sc.hidden ? 'hidden' : `from ${s(sc.start ?? 0)}`}, ${s(sc.length)}, ${sc.elements.length} element(s)`,
    ),
    ...Object.entries(v.audio).flatMap(([lane, clips]) =>
      clips.map((c) => `    ${lane} ${c.id} "${c.name}" from ${s(c.start)} for ${s(c.duration)}`),
    ),
    ...(v.captions
      ? [`    captions: ${v.captions.cues.length} cue(s) (detail.video.captions)`]
      : []),
  ]
}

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
            code: 'video-time',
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
        code: 'video-clip',
        level: 'warning',
        path: `page ${index}`,
        message: `media ${c.id} shows for ${c.shows} ms but its source plays only ${c.plays} ms from its offset at its rate`,
        ids: [c.id],
        fix: `setElementTime { id: "${c.id}", end } earlier, or setMediaClip { id: "${c.id}", loop: true }`,
      })
  })
  const length = videoLength(doc)
  for (const clip of doc.audio ?? [])
    if (clip.start + clip.duration > length)
      out.push({
        code: 'video-audio',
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
            code: 'video-caption',
            level: 'warning',
            path: 'document',
            message: `caption ${h.id} shows past the video's end at ${length} ms`,
            fix: `setCaption { id: "${h.id}", end } of at most ${length}, or removeCaption`,
          }
        : {
            code: 'video-caption-fast',
            level: 'info',
            path: 'document',
            message: `caption ${h.id} asks for ${h.cps} characters a second (more than 25 is hard to read)`,
            fix: `setCaption { id: "${h.id}", end } later, or split its text`,
          },
    )
  const media = doc.pages.some((p) => p.elements.some((el) => el.type === 'media'))
  if (length > SILENT_HINT_MS && !doc.audio?.length && !documentSounds(doc).size && !media)
    out.push({
      code: 'video-silent',
      level: 'info',
      path: 'document',
      message: `the video lasts ${Math.round(length / 1000)} s without any sound`,
      fix: 'addAudioClip a music library piece (lane music) or a built-in sound, if the user wants sound',
    })
  return out
}
