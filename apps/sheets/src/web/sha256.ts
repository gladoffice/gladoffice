// SPDX-License-Identifier: Apache-2.0

/** Hex SHA-256 of the bytes, the workbook's identity in the controller. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>),
  )
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
