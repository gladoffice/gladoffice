// SPDX-License-Identifier: Apache-2.0
/** Local image bytes shared by document exports and image actions. */
import { fromBase64 } from '@gladoffice/platform/base64'

const MAX_IMAGE_BYTES = 50 * 1024 * 1024
function imageMime(type: string) {
  const mime = type.split(';', 1)[0].trim().toLowerCase()
  if (!/^image\/[a-z0-9][a-z0-9.+_-]*$/.test(mime))
    throw new Error('The URL did not return an image')
  return mime
}
function checkImageSize(size: number) {
  if (size > MAX_IMAGE_BYTES) throw new Error('Image exceeds the 50 MB limit')
}

/** Percent escapes represent bytes, including binary values that are not valid UTF-8. */
function percentBytes(value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value)
  let length = 0
  for (let i = 0; i < bytes.length; i++) {
    const hex = String.fromCharCode(bytes[i + 1], bytes[i + 2])
    if (bytes[i] === 37 && /^[\da-f]{2}$/i.test(hex)) {
      bytes[length++] = Number.parseInt(hex, 16)
      i += 2
    } else bytes[length++] = bytes[i]
  }
  return bytes.subarray(0, length)
}

/** Embedded images need no connection; other image reads stay on our own origin. */
/** `picture` as a PNG: browsers take no other bitmap on the clipboard. */
export async function clipboardPng(picture: Blob): Promise<Blob> {
  if (picture.type === 'image/png') return picture
  const bitmap = await createImageBitmap(picture)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('No PNG'))), 'image/png'),
  )
}

export async function readImageBytes(
  src: string,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; mime: string }> {
  const url = new URL(src, location.href)
  if (url.protocol === 'data:') {
    const data = url.href.slice(5).split('#', 1)[0]
    const comma = data.indexOf(',')
    if (comma < 0) throw new Error('Invalid image data URL')
    const header = data.slice(0, comma)
    const mime = imageMime(header)
    const payload = data.slice(comma + 1)
    const bytes = /;base64$/i.test(header)
      ? fromBase64(decodeURIComponent(payload))
      : percentBytes(payload)
    checkImageSize(bytes.length)
    return { bytes, mime }
  }
  if (!['https:', 'http:', 'blob:'].includes(url.protocol))
    throw new Error('Unsupported image URL scheme')
  if (url.origin !== location.origin) throw new Error('Only same-origin image URLs are allowed')
  const response = await fetch(url.href, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    mode: 'same-origin',
    redirect: 'error',
    ...(signal ? { signal } : {}),
  })
  if (!response.ok) throw new Error(`Image download failed (${response.status})`)
  const blob = await response.blob()
  const mime = imageMime(blob.type)
  checkImageSize(blob.size)
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime }
}
