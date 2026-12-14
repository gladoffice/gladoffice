// SPDX-License-Identifier: Apache-2.0
// The brush's bitmap tips and the papers (docs/spec/image-editor.md, Brush engine › Tip masks,
// Paper grain): lossless WebP files drawn by ./draw-media.ts, fetched on the first use of a
// brush or paper that names them and kept for the session. A loaded set is also in
// `readyMedia` (./ids.ts), where a stroke, which starts synchronously, takes it from.
import type { GrayMap } from './grain'
import { readyMedia, type PaperId, type TipId } from './ids'

export { PAPER_IDS, TIP_IDS, TIP_SPACING, type PaperId, type TipId } from './ids'

// Literal paths, one per file, so the bundler emits each file and fetches none until asked.
const URLS: Record<TipId | PaperId, URL[]> = {
  'bristle-round': [new URL('./media/bristle-round.webp', import.meta.url)],
  'bristle-split': [new URL('./media/bristle-split.webp', import.meta.url)],
  'bristle-flat': [new URL('./media/bristle-flat.webp', import.meta.url)],
  knife: [new URL('./media/knife.webp', import.meta.url)],
  chalk: [new URL('./media/chalk.webp', import.meta.url)],
  charcoal: [new URL('./media/charcoal.webp', import.meta.url)],
  pencil: [new URL('./media/pencil.webp', import.meta.url)],
  splash: [
    new URL('./media/splash-1.webp', import.meta.url),
    new URL('./media/splash-2.webp', import.meta.url),
    new URL('./media/splash-3.webp', import.meta.url),
  ],
  wash: [new URL('./media/wash.webp', import.meta.url)],
  smooth: [new URL('./media/paper-smooth.webp', import.meta.url)],
  xuan: [new URL('./media/paper-xuan.webp', import.meta.url)],
  watercolour: [new URL('./media/paper-watercolour.webp', import.meta.url)],
  pastel: [new URL('./media/paper-pastel.webp', import.meta.url)],
  canvas: [new URL('./media/paper-canvas.webp', import.meta.url)],
}

/** the file names of a tip's variants or of a paper, in variant order */
export function mediaFiles(id: TipId | PaperId): string[] {
  return URLS[id].map((url) => url.pathname.split('/').pop()!)
}

/** a media file as a grayscale map: its red channel (any grayscale picture, drawn or scanned) */
async function decode(url: URL): Promise<GrayMap> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`brush media ${url.pathname}: ${response.status}`)
  const bitmap = await createImageBitmap(await response.blob())
  const { width, height } = bitmap
  const ctx = new OffscreenCanvas(width, height).getContext('2d')!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const rgba = ctx.getImageData(0, 0, width, height).data
  const data = new Uint8Array(width * height)
  for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4]!
  return { width, height, data }
}

const loaded = new Map<string, Promise<GrayMap[]>>()

/** a tip's variants (one, or the splashes' three) or a paper, decoded once a session */
export function loadBrushMedia(id: TipId | PaperId): Promise<GrayMap[]> {
  let maps = loaded.get(id)
  if (!maps) {
    maps = Promise.all(URLS[id].map(decode))
    maps.then(
      (m) => readyMedia.set(id, m),
      // a failed fetch (offline before the files were cached) is tried again next time
      () => loaded.delete(id),
    )
    loaded.set(id, maps)
  }
  return maps
}
