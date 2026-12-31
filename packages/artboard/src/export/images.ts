// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import { pictureName } from '@gladoffice/platform/export-settings'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { blobToDataUrl, toBase64 } from '@gladoffice/platform/base64'
import { isLottie, isSvgFile, svgDataUrl } from '../media/artwork'
import { svgArtwork } from '../host/capabilities'

// for the image toolbar, which imports it from here
export { blobToDataUrl }

const MAX_DIMENSION = 2048

/**
 * Import an image file as a data URL (documents stay self-contained and
 * portable). Large images are downscaled to keep document size reasonable; an SVG
 * goes in as it is. Rejects a file that cannot be read.
 */
export async function importImageFile(
  file: File | Blob,
): Promise<{ src: string; aspect: number; width?: number; height?: number }> {
  if (isSvgFile(file)) return importSvgFile(file)
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  const aspect = width / height || 1

  const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height))
  if (scale === 1 && file.type !== 'image/heic') {
    bitmap.close()
    const src = await blobToDataUrl(file)
    // its pixel size, for pixel art placed at whole multiples of it
    return { src, aspect, width, height }
  }

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const type = ['image/jpeg', 'image/webp'].includes(file.type) ? file.type : 'image/png'
  let src = canvas.toDataURL(type, 0.9)
  // a browser that writes no WebP gives a PNG: many times larger for a photo, needed for a cut-out
  if (type === 'image/webp' && !src.startsWith('data:image/webp')) {
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    if (data.every((value, i) => i % 4 !== 3 || value === 255))
      src = canvas.toDataURL('image/jpeg', 0.9)
  }
  return { src, aspect, width: canvas.width, height: canvas.height }
}

/**
 * An SVG with its own bytes (no rasterising, no downscaling; its metadata stays) and its
 * aspect from the `viewBox`, else `width` and `height`, else 1 (docs/spec/svg-editor.md,
 * Placing). Browsers decode no SVG in `createImageBitmap`.
 */
async function importSvgFile(file: Blob): Promise<{ src: string; aspect: number }> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const text = new TextDecoder().decode(bytes)
  const root = new DOMParser().parseFromString(trustedHtml(text), 'image/svg+xml').documentElement
  if (root.localName !== 'svg' || root.getElementsByTagName('parsererror').length)
    throw new Error('The file is not an SVG drawing.')
  return { src: `data:image/svg+xml;base64,${toBase64(bytes)}`, aspect: svgAspect(root) }
}

function svgAspect(root: Element): number {
  const box = (root.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (box.length === 4 && box[2]! > 0 && box[3]! > 0) return box[2]! / box[3]!
  // plain numbers or px; a percentage says nothing of the drawing
  const size = (name: string) => {
    const m = /^\s*([\d.]+(?:e[+-]?\d+)?)\s*(px)?\s*$/i.exec(root.getAttribute(name) ?? '')
    return m ? Number(m[1]) : 0
  }
  const width = size('width')
  const height = size('height')
  return width > 0 && height > 0 ? width / height : 1
}

/**
 * A Lottie animation as an animated SVG picture of the SVG editor (docs/spec/svg-editor.md,
 * Lottie), with how many parts the import left out; null when the file is no Lottie
 * animation (it goes on as any other file). The converter loads only when one arrives.
 */
export async function importLottieFile(
  file: Blob,
): Promise<{ src: string; aspect: number; warnings: number } | null> {
  let json: unknown
  try {
    json = JSON.parse(await file.text())
  } catch {
    return null
  }
  if (!isLottie(json)) return null
  const { lottieToSvg } = await svgArtwork()
  const { svg, warnings } = lottieToSvg(json)
  return { src: svgDataUrl(svg), aspect: json.w / json.h || 1, warnings: warnings.length }
}

/**
 * Open the system file chooser for a single file (an image by default). Resolves null when
 * the user cancels. Must be called from a user gesture (click, double-click).
 */
export function pickFile(accept = 'image/*'): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true })
    input.addEventListener('cancel', () => resolve(null), { once: true })
    input.click()
  })
}

/**
 * Several pages' pictures as one ZIP (docs/spec/conversions.md, All pages as one ZIP).
 * Stored, not deflated: PNG and JPG are compressed already. fflate loads on the export.
 */
export async function zipPictures(
  name: string,
  ext: 'png' | 'jpg',
  pictures: Blob[],
): Promise<Blob> {
  const { zipSync } = await import('fflate')
  const files: Record<string, Uint8Array> = {}
  for (const [i, picture] of pictures.entries())
    files[pictureName(name, ext, i, pictures.length)] = new Uint8Array(await picture.arrayBuffer())
  return new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' })
}
