// SPDX-License-Identifier: Apache-2.0
// Base64 and data URLs: the one copy the editors and packages share. The byte helpers use
// no FileReader or Buffer polyfill, so they work in pages, workers and Node alike.

// The engine's own `Uint8Array.fromBase64` and `toBase64` (Baseline 2025) where it has them:
// native, linear and with no binary string in between. Typed here, as the TS lib may not be.
const native = Uint8Array as unknown as { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> }
type WithToBase64 = Uint8Array & { toBase64?: () => string }

/** Bytes as base64, in chunks small enough for `String.fromCharCode`. */
export function toBase64(bytes: Uint8Array): string {
  if (typeof (bytes as WithToBase64).toBase64 === 'function')
    return (bytes as WithToBase64).toBase64!()
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 0x8000)
    parts.push(
      String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]),
    )
  return btoa(parts.join(''))
}

/** The bytes of a binary string (each char code 0–255), into one preallocated array. */
function binaryBytes(binary: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** The bytes behind base64 (throws on text that is not base64, as `atob` does). */
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  if (native.fromBase64) return native.fromBase64(text)
  return binaryBytes(atob(text))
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
  // parameters after the media type (`;codecs=avc1`, `;charset=utf-8`) are skipped; a quoted
  // value may hold a comma (`;codecs="avc1,mp4a.40.2"`)
  const data = /^data:([^;,]*)(?:;(?!base64[;,])(?:[^;,"]|"[^"]*")*)*(;base64)?,(.*)$/s.exec(src)
  if (!data) return (await fetch(src)).blob()
  // a percent-encoded URL holds UTF-8 text (an SVG, mostly), which the Blob encodes back
  const body = data[2] ? fromBase64(data[3]!) : decodeURIComponent(data[3]!)
  return new Blob([body], { type: data[1] || 'image/png' })
}
