// SPDX-License-Identifier: Apache-2.0
// The digest job of content-digest.ts, on the page and in its worker.

export const hex = (digest: ArrayBuffer) =>
  Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')

/** The SHA-256 of the slices, in order, as hex. */
export async function digestSlices({ slices }: { slices: ArrayBuffer[] }): Promise<string> {
  const bytes = new Uint8Array(slices.reduce((size, slice) => size + slice.byteLength, 0))
  let at = 0
  for (const slice of slices) {
    bytes.set(new Uint8Array(slice), at)
    at += slice.byteLength
  }
  return hex(await crypto.subtle.digest('SHA-256', bytes))
}
