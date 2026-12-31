// SPDX-License-Identifier: Apache-2.0
// Living pictures in a PowerPoint export (docs/spec/living-photo.md, 5, PowerPoint): one
// period of each as a looping MP4 that starts with its slide, its still as the poster.
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { effectsOf, setEffects, setPlaysWithSlide } from '../animation/effects'
import { elementLivingPlan, livingStep } from '../animation/living'
import { fnv1a } from '../animation/random'
import { createMedia } from '../media/media'
import type { ArtboardDocument, CanvasElement, ImageElement } from '../types'

/** the clips of the last exports, by what is drawn in them */
const clips = new Map<string, Promise<string | null>>()
const KEEP = 4

/**
 * Whether a clip can stand for the picture: PowerPoint's clip here is an upright, opaque
 * rectangle with nothing drawn outside it. Any other living picture stays a photo.
 */
const plain = (el: ImageElement) =>
  !!el.src &&
  !el.rotation &&
  el.opacity === 1 &&
  !el.radius &&
  !(
    el.mask ||
    el.shadow ||
    el.glow ||
    el.softEdge ||
    el.reflection ||
    el.recolor ||
    el.grain ||
    el.clipShape ||
    el.blend
  )

/** one period of the picture as an MP4 data URL; null where this browser writes none */
async function clipOf(doc: ArtboardDocument, el: ImageElement): Promise<string | null> {
  const [{ exportVideo }, { livingPictureDocument }, encoders] = await Promise.all([
    import('./video'),
    import('./video/living-picture'),
    import('./video/encoder'),
  ])
  // asked first: the export would else encode a whole WebM, which PowerPoint does not play
  if (await encoders.noH264Encoder(await encoders.browserEncoders(1280, 720, 30))) return null
  const { blob, ext, notes } = await exportVideo(
    livingPictureDocument(doc, el),
    { format: 'mp4', resolution: 1080, fps: 30, perPage: 5000, pages: [0] },
    { onProgress: () => undefined },
  )
  return ext === 'mp4' && !notes.includes('living-still') ? blobToDataUrl(blob) : null
}

async function asClip(doc: ArtboardDocument, el: ImageElement): Promise<CanvasElement> {
  if (!livingStep(el) || !plain(el)) return el
  const { width, height, filters, flipH, flipV, borderColor, borderWidth } = el
  const look = { width, height, filters, flipH, flipV, borderColor, borderWidth }
  const drawn = JSON.stringify([elementLivingPlan(el), look])
  const key = `${drawn.length}:${fnv1a(drawn)}`
  let clip = clips.get(key)
  if (!clip) {
    clips.set(key, (clip = clipOf(doc, el).catch(() => null)))
    if (clips.size > KEEP) clips.delete(clips.keys().next().value!)
  }
  const src = await clip
  if (!src) return el
  const { livingStill } = await import('../animation/living-still')
  const out = createMedia({
    kind: 'video',
    src,
    mimeType: 'video/mp4',
    x: el.x,
    y: el.y,
    width: el.width,
    height: el.height,
    poster: (await livingStill(el)) ?? el.src,
    ...(el.name ? { name: el.name } : {}),
  })
  Object.assign(out, { id: el.id, loop: true })
  if (el.alt) Object.assign(out, { alt: el.alt })
  if (el.link) out.link = el.link
  if (el.hidden) out.hidden = true
  setEffects(
    out,
    effectsOf(el).filter((a) => a.effect !== 'living-photo'),
  )
  // before the slide's own effects, which do not wait for it
  setPlaysWithSlide(out, true, Number.MIN_SAFE_INTEGER)
  return out
}

/** the document with its living pictures as clips; the document itself is not changed */
export async function withLivingVideos(doc: ArtboardDocument): Promise<ArtboardDocument> {
  if (!FEATURE_LIVING) return doc
  let changed = false
  // one after the other: each encodes a video
  const each = async (els: CanvasElement[]): Promise<CanvasElement[]> => {
    const out: CanvasElement[] = []
    for (const el of els) {
      const made: CanvasElement =
        el.type === 'image'
          ? await asClip(doc, el)
          : el.type === 'group'
            ? { ...el, children: await each(el.children) }
            : el
      changed ||= el.type === 'image' && made !== el
      out.push(made)
    }
    return out
  }
  const pages = []
  for (const page of doc.pages) pages.push({ ...page, elements: await each(page.elements) })
  return changed ? { ...doc, pages } : doc
}
