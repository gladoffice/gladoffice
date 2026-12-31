// SPDX-License-Identifier: Apache-2.0
// Living pictures in a PowerPoint export (docs/spec/living-photo.md, 5, PowerPoint): one
// period of each as a looping MP4 that starts with its slide, its frame at rest as the poster.
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { setPlaysWithSlide } from '../animation/effects'
import { elementLivingPlan } from '../animation/living'
import { fnv1a } from '../animation/random'
import { createMedia } from '../media/media'
import { inFile, livingMark, withPictures, type InFile } from './living-mark'
import { forEachElement } from '../utils/pages'
import { picturePixels, within } from '../utils/picture-pixels'
import type {
  ArtboardDocument,
  CanvasElement,
  GroupElement,
  ImageElement,
  MediaElement,
} from '../types'

interface Clip {
  src: string
  poster: string
}

/** the clips of the last exports, by what is drawn in them */
const clips = new Map<string, Promise<Clip | null>>()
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

/** a group whose children a clip can stand among: it turns, fades and cuts none of them */
const plainGroup = (g: GroupElement) => !g.rotation && g.opacity === 1 && !(g.clipShape || g.blend)

/** a video has no alpha: is some of the photo see-through (or unreadable)? */
async function seeThrough(src: string): Promise<boolean> {
  if (/^data:image\/jpeg[;,]/.test(src)) return false
  try {
    const { data } = await picturePixels(src, (w, h) => within(512, w, h))
    return data.some((v, i) => i % 4 === 3 && v < 255)
  } catch {
    return true
  }
}

/** one period of the picture as an MP4, with its poster; null where no clip can be made */
async function clipOf(doc: ArtboardDocument, el: ImageElement): Promise<Clip | null> {
  if (await seeThrough(el.src)) return null
  const [{ exportVideo }, { livingPictureDocument }, encoders, { rasterizePage }] =
    await Promise.all([
      import('./video'),
      import('./video/living-picture'),
      import('./video/encoder'),
      import('./rasterize'),
    ])
  // asked first: the export would else encode a whole WebM, which PowerPoint does not play
  if (await encoders.noH264Encoder(await encoders.browserEncoders(1280, 720, 30))) return null
  const alone = livingPictureDocument(doc, el)
  const { width, height } = alone
  const long = Math.max(width, height)
  // 1080p, and no more than 1920 px on a panorama's long side
  const scale = Math.min(1080 / Math.min(width, height), 1920 / long)
  const { blob, ext, notes } = await exportVideo(
    alone,
    {
      format: 'mp4',
      resolution: scale * Math.min(width, height),
      fps: 30,
      perPage: 5000,
      pages: [0],
    },
    { onProgress: () => undefined },
  )
  if (ext !== 'mp4' || notes.includes('living-still')) return null
  const poster = await rasterizePage(alone.pages[0]!, width, height, { format: 'jpeg', scale })
  return { src: await blobToDataUrl(blob), poster: await blobToDataUrl(poster) }
}

/** the picture's clip, starting with its slide */
async function filmOf(doc: ArtboardDocument, el: ImageElement): Promise<MediaElement | null> {
  const { width, height, filters, flipH, flipV, borderColor, borderWidth } = el
  const look = { width, height, filters, flipH, flipV, borderColor, borderWidth }
  const drawn = JSON.stringify([elementLivingPlan(el), look])
  const key = `${drawn.length}:${fnv1a(drawn)}`
  let clip = clips.get(key)
  if (!clip) {
    clips.set(key, (clip = clipOf(doc, el).catch(() => null)))
    if (clips.size > KEEP) clips.delete(clips.keys().next().value!)
  }
  const made = await clip
  if (!made) return null
  const out = createMedia({ kind: 'video', mimeType: 'video/mp4', ...made })
  out.loop = true
  // before the slide's own effects, which do not wait for it
  setPlaysWithSlide(out, true, Number.MIN_SAFE_INTEGER)
  return out
}

/**
 * The document with its living pictures as a .pptx has them, as clips or photos with their
 * marks; the document itself is not changed. `file`: the opened deck a save goes onto, as its
 * file has it (`livingInFile`). A picture with the mark it has there stays as it is there, and
 * one no new clip can be made of keeps the clip it had while it shows the same photo.
 */
export async function withLivingVideos(
  doc: ArtboardDocument,
  file?: ArtboardDocument,
): Promise<ArtboardDocument> {
  if (!FEATURE_LIVING) return doc
  const had: InFile[] = []
  for (const page of file?.pages ?? [])
    forEachElement(page, (el) => void ((el as InFile).livingMark && had.push(el)))
  const by = new Map<ImageElement, InFile>()
  // one after the other: each encodes a video
  const each = async (els: CanvasElement[], plays: boolean): Promise<void> => {
    for (const el of els) {
      if (el.type === 'group') await each(el.children, plays && plainGroup(el))
      const mark = el.type === 'image' && livingMark(el)
      if (!mark) continue
      const same = JSON.stringify(mark)
      const clip =
        had.find((h) => JSON.stringify(h.livingMark) === same) ||
        (plays && plain(el) && (await filmOf(doc, el))) ||
        had.find((h) => h.id === el.id && h.livingMark!.photo === mark.photo)
      by.set(el, inFile(el, mark, clip))
    }
  }
  for (const page of doc.pages) await each(page.elements, true)
  return by.size ? withPictures(doc, (el) => by.get(el)) : doc
}
