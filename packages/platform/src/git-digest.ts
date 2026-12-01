// SPDX-License-Identifier: Apache-2.0
/**
 * What a document holds, as one id (docs/spec/git-folder.md, Code), computed as the desktop
 * app's git layer computes it, so a destructive write can check that the disk still holds
 * exactly the bytes the app has seen: a file's git blob id; a folder's, the blob id of its
 * lines `<name>\t<blob id>\n` in name order (UTF-8 byte order).
 */

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')

/** The git blob id (SHA-1) of `bytes`. */
export async function gitBlobId(bytes: Uint8Array): Promise<string> {
  const head = new TextEncoder().encode(`blob ${bytes.byteLength}\0`)
  const data = new Uint8Array(head.byteLength + bytes.byteLength)
  data.set(head)
  data.set(bytes, head.byteLength)
  return hex(await crypto.subtle.digest('SHA-1', data))
}

/** Names in UTF-8 byte order, as the native side sorts them. */
function byBytes(a: string, b: string): number {
  const [x, y] = [new TextEncoder().encode(a), new TextEncoder().encode(b)]
  for (let at = 0; at < Math.min(x.length, y.length); at++)
    if (x[at] !== y[at]) return x[at]! - y[at]!
  return x.length - y.length
}

/**
 * The digest of a document's entries by name: one entry named `''` is a single file; any
 * other set is a folder.
 */
export async function documentDigest(entries: ReadonlyMap<string, Uint8Array>): Promise<string> {
  const single = entries.size === 1 ? entries.get('') : undefined
  if (single) return gitBlobId(single)
  const names = [...entries.keys()].sort(byBytes)
  const lines: string[] = []
  for (const name of names) lines.push(`${name}\t${await gitBlobId(entries.get(name)!)}\n`)
  return gitBlobId(new TextEncoder().encode(lines.join('')))
}
