// SPDX-License-Identifier: Apache-2.0
/**
 * Export CSV's (and Export TSV's) bytes: UTF-8 with a byte-order mark, so Excel reads the
 * reopened file as UTF-8.
 */
export function csvBytes(content: string): Uint8Array {
  const text = new TextEncoder().encode(content)
  const bytes = new Uint8Array(text.length + 3)
  bytes.set([0xef, 0xbb, 0xbf])
  bytes.set(text, 3)
  return bytes
}
