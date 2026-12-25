// SPDX-License-Identifier: Apache-2.0
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'

/** The part of node:crypto the engine uses, for a browser as well */
export function createHash(_algorithm: 'sha256') {
  return {
    update: (bytes: Uint8Array) => ({ digest: (_encoding: 'hex') => bytesToHex(sha256(bytes)) }),
  }
}

export const randomUUID = () => globalThis.crypto.randomUUID()
