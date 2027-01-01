// SPDX-License-Identifier: Apache-2.0
/**
 * A deck as a PowerPoint file, as the editor saves and exports it (docs/spec/pptx-mapping.md,
 * Export): the island's `toPptx` and the save of a deck opened from PowerPoint use these, and
 * so does the CLI's headless export (docs/spec/conversions.md, Headless exports). PowerPoint
 * itself comes through the host's capability (host/capabilities.ts).
 */
import { toBase64 } from '@gladoffice/platform/base64'
import { drawableDocument } from '../media/unknown-appearance'
import { t } from '../i18n'
import { pptx, pptxOpen } from '../host/capabilities'
import type { ArtboardDocument } from '../types'

export type Picture = { bytes: Uint8Array; ext: string } | null

/** Decoded pictures of the last export: a .pptx tab rebuilds its file on every save. */
let pictures = new Map<string, Promise<Picture>>()

/**
 * A deck as PowerPoint, its pictures from the document itself (nothing is fetched). A
 * shader background goes as its still frame, rendered here in the browser
 * (docs/spec/motion.md, 9.14), a living picture as a looping clip (living-pptx.ts). No
 * picture keeps its camera data (office-hidden-data.md).
 */
export async function toPptx(source: ArtboardDocument) {
  const [
    { exportPptx, exportLosses },
    { withShaderStills },
    { inlineBlobImages, upright },
    { withLivingVideos },
  ] = await Promise.all([
    pptx(),
    import('../animation/shader-still'),
    import('./picture-metadata'),
    import('./living-pptx'),
  ])
  const doc = await inlineBlobImages(source)
  const previous = pictures
  pictures = new Map()
  // a fly-through: each slide's still and the transition that maps, and what it loses
  // (fly-through.md, 5)
  const flyThrough = doc.flyThrough ? await import('../fly-through/pptx') : null
  const withFlyThrough = flyThrough ? await flyThrough.withFlyThroughPptx(doc) : doc
  const playing = await withLivingVideos(withFlyThrough)
  const flyThroughLosses = flyThrough
    ? flyThrough.flyThroughPptxLosses(doc.flyThrough!).map((key) => t(key))
    : []
  const { bytes, notice } = await exportPptx(await withStills(withShaderStills(playing)), {
    loadImage: (src) => {
      const picture = previous.get(src) ?? pictures.get(src) ?? loadPicture(src).then(upright)
      pictures.set(src, picture)
      picture.catch(() => pictures.delete(src))
      return picture
    },
  })
  const {
    lost,
    effects,
    smartArtAsShapes,
    workbooks,
    pictures: pictured,
    scaled,
    leftOut,
    settings,
  } = exportLosses(notice)
  return {
    bytes: await officeRepaired(bytes),
    skipped: lost.length,
    lost,
    effects,
    smartArtAsShapes,
    workbooks,
    pictures: pictured,
    scaled,
    flyThroughLosses,
    leftOut,
    settings,
  }
}

/**
 * What a save onto an opened .pptx writes of `deck`: its pictures and living pictures as an export
 * has them, but for those of the file. `own`: the file's pictures; `file`: its deck, as it is there.
 */
export async function deckToSave(
  deck: ArtboardDocument,
  own: ReadonlySet<string>,
  file: ArtboardDocument,
): Promise<ArtboardDocument> {
  const [{ inlineBlobImages }, { withLivingVideos }] = await Promise.all([
    import('./picture-metadata'),
    import('./living-pptx'),
  ])
  return withStills(await withLivingVideos(await inlineBlobImages(deck, own), file))
}

/** Animated SVG pictures' still PNGs of earlier saves, by their still SVG. */
const stillPngs = new Map<string, Promise<string | null>>()

/**
 * The deck with each animated SVG picture as its still PNG only, with no SVG beside it:
 * whether PowerPoint honours the file's own style rules is unknown (docs/spec/svg-editor.md,
 * Still media).
 */
export async function withStills(doc: ArtboardDocument): Promise<ArtboardDocument> {
  const [{ withArtworkStills }, bake] = await Promise.all([
    import('../media/artwork'),
    import('./filter-bake'),
  ])
  // PowerPoint smooths every picture: pixel art goes pre-scaled by a whole factor, before
  // its filters are drawn in (docs/spec/editors/design-styles.md, Pixel-art pictures)
  const sharp = await bake.withPixelScaled(
    drawableDocument(doc, t('Needs a newer GladOffice'), t('Code')),
    bake.pixelCodecInBrowser,
  )
  // PowerPoint has no picture filters: a filtered picture goes with them drawn in
  // (docs/spec/pptx-mapping.md, Export)
  const filtered = await bake.withBakedFilters(sharp, bake.bakeFilterInBrowser)
  return withArtworkStills(filtered, (still) => {
    let png = stillPngs.get(still)
    if (!png) {
      png = rasterizeSvg(still).then((picture) =>
        picture ? `data:image/png;base64,${toBase64(picture.bytes)}` : null,
      )
      stillPngs.set(still, png)
    }
    return png
  })
}

/** The last step of every PowerPoint save (docs/spec/architecture.md, Office compatibility on save). */
export async function officeRepaired(bytes: Uint8Array): Promise<Uint8Array> {
  return (await import('./glad-package')).repairOffPage(bytes)
}

/** PowerPoint before Microsoft 365 cannot show webp, nor before 2016 SVG: both become PNG
 * (pptx-artboard writes an SVG's own markup beside its PNG, as asvg:svgBlip). null for a picture
 * that cannot be drawn; code that does not load rejects (pptx-artboard's `LoadImage`). */
export async function loadPicture(src: string): Promise<Picture> {
  if (src.startsWith('data:image/svg+xml')) return rasterizeSvg(src)
  const { loadDataUrl } = await pptxOpen()
  const image = await loadDataUrl(src)
  if (image?.ext !== 'webp') return image
  try {
    const bitmap = await createImageBitmap(new Blob([image.bytes.slice()], { type: 'image/webp' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
    bitmap.close()
    const png = await canvas.convertToBlob({ type: 'image/png' })
    return { bytes: new Uint8Array(await png.arrayBuffer()), ext: 'png' }
  } catch {
    return null
  }
}

/** The pictures of one open deck's saves: each save asks for every picture added since the opening
 * (docs/spec/pptx-mapping.md, One base), so one that had to be drawn is kept. `isOwn`: the opened
 * file's own, which stays as it is. */
export function deckPictures(isOwn: (src: string) => boolean) {
  const drawn = new Map<string, Picture>()
  return async (src: string): Promise<Picture> => {
    const kept = drawn.get(src)
    if (kept) return kept
    const loaded = await loadPicture(src)
    const picture = isOwn(src) ? loaded : await (await import('./picture-metadata')).upright(loaded)
    if (picture && (picture !== loaded || /^data:image\/(?:webp|svg)/.test(src)))
      drawn.set(src, picture)
    return picture
  }
}

/** An SVG picture's PNG fallback for PowerPoint, at twice its size, its text in its fonts. */
async function rasterizeSvg(src: string) {
  const [{ canvasAtTwice }, { artworkFonts }] = await Promise.all([
    import('../utils/canvasAtTwice'),
    import('../media/artwork'),
  ])
  try {
    const canvas = await canvasAtTwice(await artworkFonts(src))
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    return png ? { bytes: new Uint8Array(await png.arrayBuffer()), ext: 'png' } : null
  } catch {
    return null
  }
}
