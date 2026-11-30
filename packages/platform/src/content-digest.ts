// SPDX-License-Identifier: Apache-2.0
/**
 * A file's SHA-256 in hex: the same bytes, the same digest (opened files, versions, a Docs
 * save's capture, Sheets' workbook). Chromium's `crypto.subtle.digest` holds the calling
 * thread for its whole input (about 0.13 s for 20 MB), so an input of 1 MiB or more is
 * hashed in a worker; the page copies it there in 1 MiB slices and gives the thread back
 * between them, so no copy is one long task (docs/spec/quality.md, Saves and opens off the
 * page). That part loads on the first such digest. A smaller input, a page with no Worker and
 * a worker's own call are hashed here. The bytes must not change until the digest is back.
 */
/** inputs from this size on are hashed in the worker */
export const OFF_PAGE_DIGEST_BYTES = 1 << 20

export async function contentDigest(bytes: Uint8Array): Promise<string> {
  // a worker (Sheets' engine) hashes on its own thread
  if (bytes.byteLength >= OFF_PAGE_DIGEST_BYTES && typeof document !== 'undefined')
    return (await import('./content-digest-off-page')).digestOffPage(bytes)
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  // the same hex as the worker's job (content-digest-job.ts), which this module does not
  // import, so it stays one small chunk with no imports
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
