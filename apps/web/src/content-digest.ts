// SPDX-License-Identifier: Apache-2.0
/** A file's SHA-256 in hex: the same bytes, the same digest (opened files, versions). */
export async function contentDigest(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
