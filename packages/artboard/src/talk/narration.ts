// SPDX-License-Identifier: Apache-2.0
// The document's recorded talk cut at its slides, for PowerPoint's narration
// (docs/spec/editors/design-slide-tools.md, Record a talk, PowerPoint).
import { encodeAudio } from '@gladoffice/audio-core/encoders/encode'
import { framesIn, mixWindow, RATE, type Source } from '../export/video/audio-mix'
import { decodeAudio } from '../export/video/audio-decode'
import { pptx, type SlideNarration } from '../host/capabilities'
import { t } from '../i18n'
import type { ArtboardDocument } from '../types'
import type { TalkClip } from '../types-show'
import { pageHeight } from '../utils/pages'
import { CAMERA_LOOK, cameraBox, cameraClips, visits } from './camera'
import { CLIP_LEAST } from './takes'
import { toMp4, type Mp4Clip } from './to-mp4'

/** a stretch of a clip: from `offset` in it, at `at` on the slide, ms */
interface Part {
  src: string
  offset: number
  at: number
  duration: number
}

/** a slide's own time in the talk; one shown several times has them one after another */
interface Told {
  index: number
  length: number
  spans: { from: number; to: number; at: number }[]
}

function toldSlides(doc: ArtboardDocument): Told[] {
  const told = new Map<number, Told>()
  for (const { index, from, to } of visits(doc, doc.recording!)) {
    const slide = told.get(index) ?? { index, length: 0, spans: [] }
    slide.spans.push({ from, to, at: slide.length })
    slide.length += to - from
    told.set(index, slide)
  }
  return [...told.values()]
}

const partsOf = (
  clips: readonly (TalkClip & { offset?: number })[] = [],
  { spans }: Told,
): Part[] =>
  spans.flatMap(({ from, to, at }) =>
    clips.flatMap((clip) => {
      const start = Math.max(from, clip.at)
      const duration = Math.min(to, clip.at + clip.duration) - start
      return duration > 0
        ? [
            {
              src: clip.src,
              offset: start - clip.at + (clip.offset ?? 0),
              at: at + start - from,
              duration,
            },
          ]
        : []
    }),
  )

async function voiceOf(parts: Part[], length: number): Promise<Uint8Array> {
  const sources = new Map<string, Source>()
  for (const { src } of parts)
    if (!sources.has(src)) sources.set(src, (await decodeAudio(src, { copy: false })).channels)
  const sounds = parts.map(({ src, offset, at, duration }) => ({
    role: 'track' as const,
    name: '',
    src,
    start: at,
    duration,
    offset,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    loop: false,
  }))
  const frames = framesIn(length)
  const mix = mixWindow(sounds, sources, 0, frames, frames, 1, false)
  const mono = [...sources.values()].every((channels) => channels.length < 2)
  return encodeAudio(mono ? mix.slice(0, 1) : mix, RATE, 'm4a')
}

/** What was made for the talk as it is: a .pptx tab writes its whole file on every save. */
const made = new Map<string, { parts: Part[]; result: Promise<unknown> }>()

const sameParts = (a: Part[], b: Part[]) =>
  a.length === b.length &&
  a.every((p, k) => (Object.keys(p) as (keyof Part)[]).every((key) => p[key] === b[k]![key]))

/** `written` with the talk on its slides, and in words what of it PowerPoint has not got. */
export async function withNarration<T extends { bytes: Uint8Array }>(
  written: T,
  doc: ArtboardDocument,
): Promise<T & { recordingLosses: string[] }> {
  const talk = doc.recording!
  const { camera } = talk
  const used = new Set<string>()
  const once = <R>(key: string, parts: Part[], make: () => Promise<R>): Promise<R | null> => {
    used.add(key)
    const kept = made.get(key)
    if (kept && sameParts(kept.parts, parts)) return kept.result as Promise<R | null>
    const entry = {
      parts,
      result: make().catch(() => {
        // offline before the encoder was ever loaded: the next save tries again
        if (made.get(key) === entry) made.delete(key)
        return null
      }),
    }
    made.set(key, entry)
    return entry.result
  }
  const told = toldSlides(doc)
  const slides: SlideNarration[] = []
  let voiceLost = false
  let cameraLost = false
  for (const slide of told) {
    const page = doc.pages[slide.index]!
    const size = { width: doc.width, height: pageHeight(doc, page) }
    const said = partsOf(talk.voice, slide)
    const voice = said.length
      ? await once(`voice ${page.id} ${slide.length}`, said, () => voiceOf(said, slide.length))
      : null
    if (said.length && !voice) voiceLost = true
    // the clip before runs on for a moment into its slide until the next begins (takes.ts)
    const seen =
      camera && !camera.hidden?.includes(page.id)
        ? partsOf(cameraClips(doc, talk), slide).filter(({ duration }) => duration >= CLIP_LEAST)
        : []
    const pictures: SlideNarration['pictures'] = []
    for (const [k, part] of seen.entries()) {
      const clip: Mp4Clip | null = await once(`camera ${page.id} ${k}`, [part], () =>
        toMp4(part.src, part.offset, part.duration),
      )
      if (!clip) {
        cameraLost = true
        continue
      }
      const { x, y, width, height } = cameraBox(camera!, size)
      const wide = clip.aspect / (width / height)
      pictures.push({
        bytes: clip.bytes,
        ...(clip.poster ? { poster: clip.poster } : {}),
        at: part.at,
        duration: part.duration,
        box: {
          x: x / size.width,
          y: y / size.height,
          width: width / size.width,
          height: height / size.height,
        },
        // it covers its box
        crop: { x: Math.max(0, (1 - 1 / wide) / 2), y: Math.max(0, (1 - wide) / 2) },
        shape: camera!.shape ?? CAMERA_LOOK.shape,
      })
    }
    const laser = slide.spans.flatMap(({ from, to, at }) =>
      (talk.laser ?? []).flatMap((trail) => {
        const points = trail.filter(([ms]) => ms >= from && ms < to)
        return points.length
          ? [
              points.map(([ms, x, y]): [number, number, number] => [
                ms - from + at,
                x / size.width,
                y / size.height,
              ]),
            ]
          : []
      }),
    )
    slides.push({
      slide: slide.index,
      advance: slide.length,
      ...(voice ? { voice: { bytes: voice, duration: slide.length } } : {}),
      pictures,
      laser,
    })
  }
  for (const key of made.keys()) if (!used.has(key)) made.delete(key)
  // PowerPoint plays every slide that is not hidden, in the deck's order
  const inOrder = doc.pages.flatMap((page, k) => (page.hidden ? [] : [k]))
  const start = inOrder.indexOf(told[0]?.index ?? 0)
  const order = told.some((s, k) => s.spans.length > 1 || s.index !== inOrder[start + k])
  // what was done on a slide deleted since is no loss
  const played = (from: number, to = from) =>
    told.some(({ spans }) => spans.some((s) => from < s.to && (to > s.from || from === s.from)))
  const colours = new Set(talk.screens?.filter((s) => played(s.at, s.end)).map((s) => s.color))
  const clicks = talk.slides.flatMap((s) => [...(s.clicks ?? []), ...(s.on ?? []).map((o) => o.at)])
  const recordingLosses = [
    voiceLost && t('Voice recording'),
    cameraLost && t('Camera picture'),
    talk.ink?.some((s) => played(s.at)) && t('Ink'),
    colours.has('black') && t('Black screen'),
    colours.has('white') && t('White screen'),
    clicks.some((at) => played(at)) && t('Times of the clicks'),
    order && t('Order of the slides'),
  ].filter((loss) => typeof loss === 'string')
  if (!slides.length) return { ...written, recordingLosses: [t('Recording')] }
  const { writeNarration } = await pptx()
  return { ...written, bytes: await writeNarration(written.bytes, slides), recordingLosses }
}
