// SPDX-License-Identifier: Apache-2.0
// Base64 and data URLs: the one copy the editors and packages share. The byte helpers use
// no FileReader or Buffer polyfill, so they work in pages, workers and Node alike.

// The engine's own `Uint8Array.fromBase64` and `toBase64` (Baseline 2025) where it has them:
// native, linear and with no binary string in between. Typed here, as the TS lib may not be.
const native = Uint8Array as unknown as { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> }
type WithToBase64 = Uint8Array & { toBase64?: () => string }

/** Bytes as a string of one char per byte, in chunks small enough for `String.fromCharCode`. */
export function binaryString(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 0x8000)
    parts.push(
      String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000) as unknown as number[]),
    )
  return parts.join('')
}

/** Bytes as base64. */
export function toBase64(bytes: Uint8Array): string {
  if (typeof (bytes as WithToBase64).toBase64 === 'function')
    return (bytes as WithToBase64).toBase64!()
  return btoa(binaryString(bytes))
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
 * A `data:` URL's parts (RFC 2397), the one parser of the app: its media type without the
 * parameters, whether its data is base64, and the data as written; null for any other URL.
 * Parameters (`;codecs=avc1`, `;charset=utf-8`) are skipped, a quoted value may hold a comma
 * or an escaped quote (`;codecs="avc1,mp4a.40.2"`), and `base64` counts only as the flag.
 */
export function parseDataUrl(src: string): { type: string; base64: boolean; data: string } | null {
  const m =
    /^data:([^;,]*)(?:;(?!base64[;,])(?:[^;,"]|"(?:[^"\\]|\\.)*")*)*(;base64)?,(.*)$/is.exec(src)
  return m ? { type: m[1]!, base64: !!m[2], data: m[3]! } : null
}

/**
 * the bytes of a `data:` URL (an imported sound's `src`, a picture of an EPUB), whatever its
 * parameters; base64 with white space in it is read too; throws for any other URL
 */
export function dataUrlBytes(src: string): Uint8Array<ArrayBuffer> {
  const parsed = parseDataUrl(src)
  if (!parsed) throw new TypeError('Malformed data: URL')
  return parsed.base64
    ? fromBase64(parsed.data.replace(/\s+/g, ''))
    : new TextEncoder().encode(decodeURIComponent(parsed.data))
}

/**
 * A picture's bytes from its data, blob or same-origin URL: a `data:` URL is decoded here,
 * not fetched (the app's Content-Security-Policy does not let a page fetch one).
 */
export async function blobOf(src: string): Promise<Blob> {
  const data = parseDataUrl(src)
  if (!data) return (await fetch(src)).blob()
  // a percent-encoded URL holds UTF-8 text (an SVG, mostly), which the Blob encodes back
  const body = data.base64 ? fromBase64(data.data) : decodeURIComponent(data.data)
  return new Blob([body], { type: data.type || 'image/png' })
}
