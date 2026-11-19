// SPDX-License-Identifier: Apache-2.0
// Captions in a video export (docs/spec/video.md, 10), the page's side: where each cue
// shows on the export's clock, and a cue's picture, drawn by the canvas renderer and
// captured as the exports capture pages (the page-picture fonts), so the burned-in caption
// looks as the preview stage shows it. The worker draws the pictures (caption-frames.ts).
import type { LineMeasurer } from '../../keep/fit'
import type { PictureFont } from '@gladoffice/fonts/picture'
import type { ArtboardDocument, CaptionCue, Page } from '../../types'
import { readTime } from '../../video/caption-words'
import { captionLayout } from '../../video/captions'
import { isVideo, sceneLength } from '../../video/model'
import { createPage } from '../../utils/factory'
import type { CaptionSpan } from './caption-frames'
import type { Picture } from './draw'
import type { VideoPlan } from './plan'

/** where each scene starts on the video's clock (null: a hidden scene, not on it) */
function sceneStarts(doc: Pick<ArtboardDocument, 'pages'>): (number | null)[] {
  let at = 0
  return doc.pages.map((p) => {
    if (p.hidden) return null
    const start = at
    at += sceneLength(p)
    return start
  })
}

/**
 * The spans of the export's clock each cue shows in: a video's cues (on the video's clock)
 * placed on the scenes the plan plays, cut at their ends. None for other kinds.
 */
export function captionSpans(
  doc: Pick<ArtboardDocument, 'pages' | 'captions' | 'kind'>,
  plan: Pick<VideoPlan, 'pages'>,
): CaptionSpan[] {
  const cues = doc.captions?.cues ?? []
  if (!isVideo(doc) || !cues.length) return []
  const karaoke = !!(doc.captions?.style?.readColor || doc.captions?.style?.unreadColor)
  const starts = sceneStarts(doc)
  const out: CaptionSpan[] = []
  for (const p of plan.pages) {
    const from = starts[p.index]
    if (from == null) continue
    const to = from + p.duration
    cues.forEach((c, cue) => {
      if (!c.text.trim() || c.end <= from || c.start >= to) return
      // a word-timed cue in karaoke colours: one span per word state (video.md, 10)
      const steps = karaoke ? wordSteps(c) : [{ at: c.start, read: undefined }]
      steps.forEach(({ at, read }, k) => {
        const a = Math.max(at, from)
        const b = Math.min(steps[k + 1]?.at ?? c.end, to)
        if (b <= a) return
        out.push({
          start: p.start + a - from,
          end: p.start + b - from,
          cue,
          ...(read !== undefined ? { read } : {}),
        })
      })
    })
  }
  return out.sort((a, b) => a.start - b.start)
}

/**
 * Where a word-timed cue's word states begin (its start, then each word's `t0`) and how many
 * words each has spoken; one state for a cue without words.
 */
function wordSteps(c: CaptionCue): { at: number; read: number | undefined }[] {
  const words = c.words ?? []
  if (!words.length) return [{ at: c.start, read: undefined }]
  const steps = [{ at: c.start, read: 0 }]
  words.forEach((w, i) => {
    const last = steps[steps.length - 1]!
    if (w.t0 <= last.at) last.read = i + 1
    else steps.push({ at: w.t0, read: i + 1 })
  })
  return steps
}

/**
 * a page of the document's size holding `doc`'s caption at `t`, or null when none shows; a
 * word-timed cue lit to `t` unless `words` is false (exports that draw each cue whole)
 */
export function captionPage(
  doc: ArtboardDocument,
  t: number,
  measurer?: LineMeasurer,
  words = true,
): Page | null {
  const layout = captionLayout(doc, t, { width: doc.width, height: doc.height }, measurer, words)
  if (!layout) return null
  return { ...createPage('transparent'), id: 'caption', elements: [layout.element] }
}

/**
 * The measurer captions are laid out with: Pretext with the caption's face loaded (the
 * estimate where there is no canvas).
 */
export async function captionMeasurer(doc: ArtboardDocument): Promise<LineMeasurer | undefined> {
  const { loadTextFonts, pretextMeasurer } = await import('../../keep/measure')
  const pages = (doc.captions?.cues ?? [])
    .slice(0, 50)
    .map((c) => captionPage(doc, c.start))
    .filter((p): p is Page => !!p)
  await loadTextFonts(pages).catch(() => undefined)
  return pretextMeasurer().catch(() => undefined)
}

/**
 * The picture of cue `cue` with `read` of its words spoken (a word-timed cue) over the whole
 * frame (`size`, output px), captured as the exports capture pages; null when it shows no
 * text.
 */
export async function captionPicture(
  doc: ArtboardDocument,
  cue: number,
  size: { width: number; height: number },
  measurer: LineMeasurer | undefined,
  fonts: (node: Element) => Promise<PictureFont>,
  read?: number,
): Promise<Picture | null> {
  const c = doc.captions?.cues[cue]
  const page = c ? captionPage(doc, readTime(c, read ?? 0), measurer) : null
  if (!page) return null
  const { rasterizePageToCanvas } = await import('../rasterize')
  const canvas = await rasterizePageToCanvas(page, doc.width, doc.height, {
    scale: size.width / doc.width,
    fonts,
  })
  return {
    image: await createImageBitmap(canvas),
    rect: { x: 0, y: 0, w: size.width, h: size.height },
  }
}
