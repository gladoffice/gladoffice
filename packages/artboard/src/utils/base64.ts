// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.

/** base64 without FileReader, so it works in browsers, workers and Node tests */
export function toBase64(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK)
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  return btoa(bin)
}
