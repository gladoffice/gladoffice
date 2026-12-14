// SPDX-License-Identifier: Apache-2.0
// The brush's bitmap tips and the papers (docs/spec/image-editor.md, Brush engine › Tip masks,
// Paper grain): lossless WebP files drawn by scripts/brush-media.ts, fetched on the first use
// of a brush or paper that names them and kept for the session.
import type { GrayMap } from './grain'

export const TIP_IDS = [
  'bristle-round',
  'bristle-split',
  'bristle-flat',
  'knife',
  'chalk',
  'charcoal',
  'pencil',
  'splash',
  'wash',
] as const
export type TipId = (typeof TIP_IDS)[number]

/** the picture's paper (`texture.paper`); smooth is the default */
export const PAPER_IDS = ['smooth', 'xuan', 'watercolour', 'pastel', 'canvas'] as const
export type PaperId = (typeof PAPER_IDS)[number]

/**
 * Dab distance as a share of the size for each bitmap tip: a hair's streak stays unbroken only
 * with dabs close together, while a blob or a wash needs fewer.
 */
export const TIP_SPACING: Record<TipId, number> = {
  'bristle-round': 0.05,
  'bristle-split': 0.04,
  'bristle-flat': 0.05,
  knife: 0.04,
  chalk: 0.08,
  charcoal: 0.08,
  pencil: 0.15,
  splash: 1,
  wash: 0.12,
}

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
    // a failed fetch (offline before the files were cached) is tried again next time
    maps.catch(() => loaded.delete(id))
    loaded.set(id, maps)
  }
  return maps
}
