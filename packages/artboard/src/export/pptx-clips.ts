// SPDX-License-Identifier: Apache-2.0
// Slides of a PowerPoint file as video clips, one for each part between two pause points
// (docs/spec/editors/design-animation.md, Animated presentations, PowerPoint).
import { toBase64 } from '@gladoffice/platform/base64'
import { effectsOf, setEffects } from '../animation/effects'
import { effectOf } from '../animation/effects/index'
import { joined, pausesOf, stopsOf } from '../animation/slide-timeline'
import { buildTimeline } from '../animation/timeline'
import { videoFrame } from '../media/import'
import { createMedia } from '../media/media'
import type {
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  MediaElement,
  Page,
} from '../types'
import { forEachElement, pageHeight } from '../utils/pages'
import { frameCount } from './video/plan'

const FPS = 30

/**
 * An effect runs over a pause point of the page's timeline, or PowerPoint has none like it. A motion
 * path is two there (`toClicks`).
 */
function beyondClicks(page: Page): boolean {
  if (!page.timeline) return false
  const pauses = pausesOf(page.timeline)
  let start = 0
  for (const step of buildTimeline(page).auto) {
    start += step.delay
    if (step.effect !== 'path' && pauses.some((at) => start < at && at < start + step.duration))
      return true
  }
  let unknown = false
  forEachElement(page, (el) => {
    unknown ||= effectsOf(el).some(
      (a) =>
        // a Living Photo loops in PowerPoint too, as a clip of its own (living-pptx.ts)
        (a.trigger === 'loop' && a.effect !== 'living-photo') ||
        (a.trigger === 'auto' && !a.pptxPreset && !effectOf(a.effect).pptx),
    )
  })
  return unknown
}

/** the indexes of the slides whose timeline PowerPoint's clicks cannot carry whole */
export function clipSlides(doc: ArtboardDocument): number[] {
  // a recorded talk and a fly-through time the slides in the file themselves
  if (doc.recording || doc.flyThrough) return []
  return doc.pages.flatMap((page, i) => (beyondClicks(page) ? [i] : []))
}

function textOf(page: Page): string {
  const said: string[] = []
  const walk = (els: readonly CanvasElement[]) => {
    for (const el of els) {
      if (el.hidden) continue
      if (el.type === 'text') said.push(el.text)
      if ('alt' in el && el.alt) said.push(el.alt)
      if (el.type === 'group') walk(el.children)
    }
  }
  walk(page.elements)
  return said.join('\n').slice(0, 2000)
}

interface ClipHooks {
  onProgress?(done: number, total: number): void
  signal?: AbortSignal
}

/**
 * The deck with each of `slides` as video clips over each other: the first plays with the
 * slide, a click shows and starts the next. Rejects where the browser writes no MP4, the
 * only video every PowerPoint plays.
 */
export async function withSlideClips(
  doc: ArtboardDocument,
  slides: readonly number[],
  { onProgress, signal }: ClipHooks = {},
): Promise<ArtboardDocument> {
  if (!slides.length) return doc
  const { exportVideo, VideoUnsupportedError } = await import('./video')
  const pages = [...doc.pages]
  const total = slides.reduce(
    (sum, i) => sum + frameCount({ duration: doc.pages[i]!.timeline!.length }, FPS),
    0,
  )
  let before = 0
  for (const i of slides) {
    // the slide in the file plays its own transition with its sound
    const { transitionSound: _, ...silent } = doc.pages[i]!
    const { timeline, ...page } = doc.pages[i]!
    const source = { ...doc, pages: doc.pages.map((p, n) => (n === i ? silent : p)) }
    const elements: MediaElement[] = []
    let from = 0
    for (const to of stopsOf(timeline!)) {
      const { blob, ext } = await exportVideo(
        source,
        {
          format: 'mp4',
          resolution: 1080,
          fps: FPS,
          perPage: 0,
          pages: [i],
          part: { from, to },
          sound: true,
        },
        {
          onProgress: (done) => onProgress?.(before + done, total),
          ...(signal ? { signal } : {}),
        },
      )
      if (ext !== 'mp4') throw new VideoUnsupportedError('This browser cannot write MP4')
      elements.push(await clip(blob, elements.length, doc.width, pageHeight(doc, doc.pages[i])))
      before += frameCount({ duration: to - from }, FPS)
      from = to
    }
    const alt = textOf(silent)
    if (alt) Object.assign(elements[0]!, { alt })
    const notes = timeline!.segments.reduce((all, s) => joined(all, s.notes), page.notes)
    pages[i] = { ...page, elements, ...(notes ? { notes } : {}) }
  }
  return { ...doc, pages }
}

async function clip(blob: Blob, k: number, width: number, height: number): Promise<MediaElement> {
  const src = `data:video/mp4;base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`
  const frame = await videoFrame(src, 0)
  const poster = frame && frame !== 'broken' ? frame.poster : undefined
  const el = createMedia({
    kind: 'video',
    src,
    mimeType: 'video/mp4',
    width,
    height,
    x: 0,
    y: 0,
    poster,
  })
  const step = (effect: ElementAnimation['effect'], duration: number): ElementAnimation => ({
    effect,
    duration,
    delay: 0,
    trigger: k ? 'click' : 'auto',
    order: k,
  })
  // under the click that starts it a clip is not there yet: it would cover the one before
  setEffects(el, [...(k ? [step('fade', 1)] : []), step('play', 0)])
  return el
}
