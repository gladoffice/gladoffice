// SPDX-License-Identifier: Apache-2.0
// SHA-256 as hex for a save (new picture names, drawing and paragraph ids), loaded with the
// first save that needs it, never at Docs' opening (docs/spec/editors/document.md, First open).

let hex: ((bytes: Uint8Array) => string) | undefined

export async function loadSha256Hex(): Promise<(bytes: Uint8Array) => string> {
  if (!hex) {
    const [{ sha256 }, { bytesToHex }] = await Promise.all([
      import('@noble/hashes/sha2.js'),
      import('@noble/hashes/utils.js'),
    ])
    hex = (bytes) => bytesToHex(sha256(bytes))
  }
  return hex
}
