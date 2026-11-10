// SPDX-License-Identifier: Apache-2.0
// Opening and saving pictures with the browser's own codecs (docs/spec/picture-editor.md,
// Formats).
import { MAX_SIDE } from './doc'
import type { Pixels } from './pixels'

export type SaveType = 'image/png' | 'image/jpeg' | 'image/webp'

/** decodes a picture (URL or bytes) to pixels, at most MAX_SIDE on the longer side */
export async function decode(src: string | Blob): Promise<{ pixels: Pixels; type: string }> {
  let blob: Blob
  if (typeof src === 'string') {
    const response = await fetch(src)
    if (!response.ok) throw new Error(`cannot read the picture (${response.status})`)
    blob = await response.blob()
  } else blob = src
  let source: CanvasImageSource & { width: number; height: number }
  try {
    source = await createImageBitmap(blob)
  } catch {
    // SVG and a few others decode through an image element only
    const url = URL.createObjectURL(blob)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      source = Object.assign(img, { width: img.naturalWidth || 512, height: img.naturalHeight || 512 })
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  const k = Math.min(1, MAX_SIDE / Math.max(source.width, source.height, 1))
  const width = Math.max(1, Math.round(source.width * k))
  const height = Math.max(1, Math.round(source.height * k))
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, width, height)
  if ('close' in source && typeof source.close === 'function') source.close()
  return { pixels: { width, height, data: ctx.getImageData(0, 0, width, height).data }, type: blob.type }
}

/** encodes pixels; JPEG goes on white, as it has no transparency */
export async function encode(p: Pixels, type: SaveType = 'image/png', quality = 0.92): Promise<Blob> {
  const canvas = new OffscreenCanvas(p.width, p.height)
  const ctx = canvas.getContext('2d')!
  const image = new ImageData(new Uint8ClampedArray(p.data), p.width, p.height)
  if (type === 'image/jpeg') {
    const layer = new OffscreenCanvas(p.width, p.height)
    layer.getContext('2d')!.putImageData(image, 0, 0)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, p.width, p.height)
    ctx.drawImage(layer, 0, 0)
  } else ctx.putImageData(image, 0, 0)
  return canvas.convertToBlob({ type, quality })
}

/** the save type for a file name's extension */
export function typeFor(name: string): SaveType {
  const ext = name.toLowerCase().split('.').pop()
  return ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png'
}
