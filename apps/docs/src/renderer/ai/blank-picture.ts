// SPDX-License-Identifier: Apache-2.0
/**
 * Whether a rendered page picture has no ink (docs/spec/docs-shared-agent.md, Render):
 * every pixel of a small copy is within a few levels of the first one, the page's own
 * colour. Without picture decoding (no `createImageBitmap`) a picture counts as inked.
 */
/** Wide enough that a thin stroke survives the scaling (smoothing averages it in). */
const WIDTH = 400
/** JPEG noise on a flat page stays below this; a line of text darkens pixels far more. */
const TOLERANCE = 12

export async function isBlankPicture(bytes: Uint8Array, mime = 'image/jpeg'): Promise<boolean> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return false
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }))
  } catch {
    return false
  }
  try {
    const width = Math.min(WIDTH, bitmap.width)
    const height = Math.max(1, Math.round((bitmap.height * width) / bitmap.width))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return false
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, width, height)
    const data = context.getImageData(0, 0, width, height).data
    const [r, g, b] = [data[0]!, data[1]!, data[2]!]
    for (let i = 4; i < data.length; i += 4)
      if (
        Math.abs(data[i]! - r) > TOLERANCE ||
        Math.abs(data[i + 1]! - g) > TOLERANCE ||
        Math.abs(data[i + 2]! - b) > TOLERANCE
      )
        return false
    return true
  } finally {
    bitmap.close()
  }
}
