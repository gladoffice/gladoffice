// SPDX-License-Identifier: Apache-2.0
/**
 * A picture attachment as a model image (docs/spec/ai-local-attachments.md, Pictures):
 * decoded and drawn at most 1,568 px on its long side where the browser can, PNG or
 * JPEG within the tool-image budget; PNG, JPEG and WebP pass unchanged where it cannot.
 */
import { MAX_TOOL_IMAGE_BASE64, type AgentImage } from '@gladoffice/agent-core'

/** The default long side of a picture sent to the model (as the render tools). */
const LONG_SIDE = 1568
const BUDGET = (MAX_TOOL_IMAGE_BASE64 / 4) * 3

function sniff(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/bmp' | null {
  const at = (offset: number, text: string) =>
    [...text].every((char, i) => bytes[offset + i] === char.charCodeAt(0))
  if (bytes[0] === 0x89 && at(1, 'PNG')) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp'
  if (at(0, 'BM')) return 'image/bmp'
  return null
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** `bytes` drawn at most LONG_SIDE px on its long side, or null without a canvas. */
async function redrawn(bytes: Uint8Array, mime: string): Promise<AgentImage | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return null
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }))
  try {
    const ratio = Math.min(1, LONG_SIDE / Math.max(1, bitmap.width, bitmap.height))
    for (const [type, scale] of [
      ['image/png', 1],
      ['image/jpeg', 1],
      ['image/jpeg', 0.7],
      ['image/jpeg', 0.5],
    ] as const) {
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.round(bitmap.width * ratio * scale)),
        Math.max(1, Math.round(bitmap.height * ratio * scale)),
      )
      const context = canvas.getContext('2d')
      if (!context) return null
      // JPEG has no alpha: see-through parts become white paper
      context.fillStyle = '#ffffff'
      if (type === 'image/jpeg') context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await canvas.convertToBlob({ type, quality: 0.85 })
      if (blob.size <= BUDGET)
        return { base64: base64(new Uint8Array(await blob.arrayBuffer())), mime: type }
    }
    return null
  } finally {
    bitmap.close()
  }
}

/** The picture for the model, or null when its bytes are not a picture it can take. */
export async function attachmentPicture(bytes: Uint8Array): Promise<AgentImage | null> {
  const mime = sniff(bytes)
  if (!mime) return null
  try {
    const drawn = await redrawn(bytes, mime)
    if (drawn) return drawn
  } catch {
    return null
  }
  // no canvas here: providers take PNG, JPEG and WebP as they are
  return mime !== 'image/bmp' && bytes.length <= BUDGET ? { base64: base64(bytes), mime } : null
}
