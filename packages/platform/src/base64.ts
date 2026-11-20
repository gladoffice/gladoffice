// SPDX-License-Identifier: Apache-2.0
// Base64 and data URLs: the one copy the editors and packages share. The byte helpers use
// no FileReader or Buffer polyfill, so they work in pages, workers and Node alike.

/** Bytes as base64, in chunks small enough for `String.fromCharCode`. */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** The bytes behind base64 (throws on text that is not base64, as `atob` does). */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
}

/** Bytes as a `data:` URL of `type`. */
export const bytesToDataUrl = (bytes: Uint8Array, type: string): string =>
  `data:${type};base64,${toBase64(bytes)}`

/**
 * A blob or file as a `data:` URL, read by the browser's `FileReader` (pages and workers);
 * rejects with the reader's error.
 */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/**
 * A picture's bytes from its data, blob or same-origin URL: a `data:` URL is decoded here,
 * not fetched (the app's Content-Security-Policy does not let a page fetch one).
 */
export async function blobOf(src: string): Promise<Blob> {
  const data = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(src)
  if (!data) return (await fetch(src)).blob()
  const text = data[2] ? atob(data[3]!) : decodeURIComponent(data[3]!)
  return new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))], { type: data[1] || 'image/png' })
}
