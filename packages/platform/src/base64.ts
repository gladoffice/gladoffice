// SPDX-License-Identifier: Apache-2.0
// Base64 without FileReader or the Buffer polyfill, so it works in pages, workers and
// Node alike: the one copy the editors and packages share.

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
